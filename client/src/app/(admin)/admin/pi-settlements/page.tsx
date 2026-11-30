"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { fetchAdminPiSettlements, recordManualPiPayout, resolvePiDispute, verifyPayoutDestination, type PiMarketplaceOrder } from "@/services/piSettlementService";

export default function AdminPiSettlementsPage() {
  const [orders, setOrders] = useState<PiMarketplaceOrder[]>([]);
  const [txids, setTxids] = useState<Record<string, string>>({});
  const [refundTxids, setRefundTxids] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try { setOrders(await fetchAdminPiSettlements()); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load Pi settlements."); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function verify(userWallet: string) {
    setBusyKey(`verify:${userWallet}`);
    setNotice(null);
    setError(null);
    try {
      const result = await verifyPayoutDestination(userWallet);
      setNotice(`Payout destination verified. ${result.releasedOrders} confirmed seller order(s) are now payout-eligible.`);
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not verify payout details."); }
    finally { setBusyKey(null); }
  }

  async function recordPayout(order: PiMarketplaceOrder) {
    const transactionId = txids[order.id]?.trim();
    if (!transactionId) return;
    setBusyKey(order.id);
    setNotice(null);
    setError(null);
    try {
      await recordManualPiPayout(order.id, transactionId);
      setNotice(`Manual payout recorded for order ${order.id.slice(0, 8)}.`);
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not record manual payout."); }
    finally { setBusyKey(null); }
  }

  async function resolveDispute(order: PiMarketplaceOrder, decision: 'release_to_seller' | 'refund_buyer') {
    setBusyKey(`resolve:${order.id}`);
    setNotice(null);
    setError(null);
    try {
      const transactionId = decision === 'refund_buyer' ? refundTxids[order.id]?.trim() : undefined;
      await resolvePiDispute(order.id, decision, transactionId);
      setNotice(decision === 'refund_buyer' ? "Manual buyer refund recorded." : "Dispute resolved for seller settlement.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not resolve dispute."); }
    finally { setBusyKey(null); }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Pi seller settlements" description="Review seller destinations and record Mainnet transfers made manually outside Agrocylo." />
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
        <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="size-4" />This screen does not send Pi.</p>
        <p className="mt-1">Verify seller identity and payout address first. After completing a transfer through the approved treasury process, record its Pi transaction ID here. Never paste wallet seeds or private keys.</p>
      </div>
      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
      {loading ? <p className="text-sm text-muted-foreground">Loading settlements…</p> : orders.length === 0 ? <Card><CardContent className="p-8 text-sm text-muted-foreground">No Pi orders yet.</CardContent></Card> : (
        <div className="space-y-4">
          {orders.map((order) => {
            const payoutProfile = order.sellerPayoutProfile;
            const payout = order.payout;
            return <Card key={order.id}>
              <CardHeader className="flex flex-row items-start justify-between gap-3">
                <div><CardTitle className="text-base">Order {order.id.slice(0, 8)} · {Number(order.amount).toFixed(7)} Pi</CardTitle><p className="mt-1 text-xs text-muted-foreground">Order status: {order.status.replaceAll("_", " ")} · Payment {order.paymentId?.slice(0, 10) ?? "—"}</p></div>
                <Button variant="ghost" size="sm" onClick={() => void load()} aria-label="Refresh settlements"><RefreshCw className="size-4" /></Button>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-2 text-sm sm:grid-cols-2"><p><span className="text-muted-foreground">Seller Pi UID:</span> <code>{order.sellerWallet}</code></p><p><span className="text-muted-foreground">Buyer Pi UID:</span> <code>{order.buyerWallet}</code></p></div>
                <div className="rounded-lg bg-muted/50 p-3 text-sm">
                  <p className="font-medium">Seller payout destination</p>
                  {payoutProfile ? <><p className="break-all font-mono text-xs">{payoutProfile.destinationWallet}</p><p className="mt-1">Review state: {payoutProfile.status.replaceAll("_", " ")}</p>{payoutProfile.status !== "verified" && <Button className="mt-2" size="sm" onClick={() => void verify(order.sellerWallet)} isLoading={busyKey === `verify:${order.sellerWallet}`} disabled={busyKey !== null}>Verify seller destination</Button>}</> : <p className="text-muted-foreground">Seller has not submitted payout details.</p>}
                </div>
                {order.status === "disputed" && <div className="space-y-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">
                  <p><strong>Disputed:</strong> {order.disputeReason}</p>
                  <div className="space-y-2 rounded-md bg-background p-3"><p className="font-medium">Buyer refund destination</p>{order.buyerPayoutProfile ? <><p className="break-all font-mono text-xs">{order.buyerPayoutProfile.destinationWallet}</p><p>Review state: {order.buyerPayoutProfile.status.replaceAll("_", " ")}</p>{order.buyerPayoutProfile.status !== "verified" && <Button size="sm" variant="outline" onClick={() => void verify(order.buyerWallet)} isLoading={busyKey === `verify:${order.buyerWallet}`} disabled={busyKey !== null}>Verify buyer destination</Button>}</> : <p className="text-muted-foreground">Buyer has not submitted a refund destination.</p>}</div>
                  <div className="flex flex-col gap-2 sm:flex-row"><Button size="sm" variant="outline" onClick={() => void resolveDispute(order, "release_to_seller")} isLoading={busyKey === `resolve:${order.id}`} disabled={busyKey !== null || order.sellerPayoutProfile?.status !== "verified"}>Resolve: release to seller</Button><Input aria-label="Manual buyer refund transaction ID" value={refundTxids[order.id] ?? ""} onChange={(event) => setRefundTxids((current) => ({ ...current, [order.id]: event.target.value }))} placeholder="Buyer refund transaction ID" /><Button size="sm" variant="destructive" onClick={() => void resolveDispute(order, "refund_buyer")} isLoading={busyKey === `resolve:${order.id}`} disabled={busyKey !== null || order.buyerPayoutProfile?.status !== "verified" || !refundTxids[order.id]?.trim()}>Resolve: record refund</Button></div>
                  <p className="text-xs text-muted-foreground">Refund requires the manual transfer to the verified buyer destination to be completed before recording its transaction ID.</p>
                </div>}
                {order.status === "settlement_eligible" && payout?.status === "pending_manual_transfer" && <div className="space-y-2 rounded-lg border p-3">
                  <p className="text-sm font-medium">Manual payout pending · {payout.amount} Pi</p>
                  <p className="break-all font-mono text-xs">Destination: {payout.destinationWallet}</p>
                  <label className="block text-xs font-medium" htmlFor={`txid-${order.id}`}>Transaction ID after transfer</label>
                  <div className="flex flex-col gap-2 sm:flex-row"><Input id={`txid-${order.id}`} value={txids[order.id] ?? ""} onChange={(event) => setTxids((current) => ({ ...current, [order.id]: event.target.value }))} placeholder="Paste completed Pi transaction ID" /><Button onClick={() => void recordPayout(order)} isLoading={busyKey === order.id} disabled={busyKey !== null || !txids[order.id]?.trim()}>Record transfer</Button></div>
                </div>}
                {order.status === "settled" && payout && <p className="flex items-center gap-2 text-sm text-emerald-700"><CheckCircle2 className="size-4" />Manual payout recorded · {payout.transactionId} · admin {payout.paidByAdmin ?? "—"} · {payout.paidAt ? new Date(payout.paidAt).toLocaleString() : "—"}</p>}
                {order.status === "refunded" && <p className="flex items-center gap-2 text-sm text-emerald-700"><CheckCircle2 className="size-4" />Manual refund recorded · {order.refundTransactionId} · admin {order.refundedByAdmin ?? "—"} · {order.refundedAt ? new Date(order.refundedAt).toLocaleString() : "—"}</p>}
                {order.status === "settlement_blocked_profile" && <p className="text-sm text-amber-700">Buyer confirmed receipt; settlement is blocked until the seller destination is verified.</p>}
              </CardContent>
            </Card>;
          })}
        </div>
      )}
    </div>
  );
}
