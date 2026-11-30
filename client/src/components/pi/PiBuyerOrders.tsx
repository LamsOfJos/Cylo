"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, CheckCircle2, ShoppingBag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { usePiAuth } from "@/context/PiAuthContext";
import { confirmPiOrderReceipt, disputePiOrder, fetchPiOrders, fetchSellerPayoutProfile, saveSellerPayoutProfile, type PiMarketplaceOrder, type PiUserPayoutProfile } from "@/services/piSettlementService";

export function PiBuyerOrders() {
  const piAuth = usePiAuth();
  const [orders, setOrders] = useState<PiMarketplaceOrder[]>([]);
  const [payoutProfile, setPayoutProfile] = useState<PiUserPayoutProfile | null>(null);
  const [refundDestination, setRefundDestination] = useState("");
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [disputeId, setDisputeId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!piAuth.pioneer) return;
    setLoading(true);
    setError(null);
    try {
      const [result, profile] = await Promise.all([fetchPiOrders(), fetchSellerPayoutProfile()]);
      setOrders(result.filter((order) => order.buyerWallet === `pi:${piAuth.pioneer!.uid.toLowerCase()}`));
      setPayoutProfile(profile);
      setRefundDestination(profile?.destinationWallet ?? "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load Pi orders.");
    } finally {
      setLoading(false);
    }
  }, [piAuth.pioneer]);

  useEffect(() => { void load(); }, [load]);

  async function confirmReceipt(orderId: string) {
    setBusyId(orderId);
    setError(null);
    setNotice(null);
    try {
      const result = await confirmPiOrderReceipt(orderId);
      setNotice(result.status === "settlement_eligible" ? "Receipt confirmed. This order is eligible for manual seller settlement." : "Receipt confirmed. Seller payout details are awaiting admin verification.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not confirm receipt.");
    } finally {
      setBusyId(null);
    }
  }

  async function raiseDispute(orderId: string) {
    setBusyId(orderId);
    setError(null);
    setNotice(null);
    try {
      await disputePiOrder(orderId, reason);
      setDisputeId(null);
      setReason("");
      setNotice("Dispute submitted. Seller settlement is paused while it is reviewed.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not submit dispute.");
    } finally {
      setBusyId(null);
    }
  }

  async function saveRefundDestination(event: FormEvent) {
    event.preventDefault();
    setBusyId("refund-destination");
    setError(null);
    setNotice(null);
    try {
      const profile = await saveSellerPayoutProfile(refundDestination);
      setPayoutProfile(profile);
      setNotice("Refund destination submitted for admin review. It is used only if a disputed order is manually refunded.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save refund destination.");
    } finally {
      setBusyId(null);
    }
  }

  if (!piAuth.pioneer) return null;

  return (
    <section className="mt-12 space-y-4">
      <div className="flex items-center gap-2"><ShoppingBag className="size-5" /><h2 className="text-xl font-semibold">Pi orders</h2></div>
      <p className="text-sm text-muted-foreground">Pi payments go to Agrocylo. Confirm delivery only after receiving your items. Seller settlement is handled separately.</p>
      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
      {orders.some((order) => order.status === "disputed") && <Card><CardContent className="space-y-3 pt-6"><p className="text-sm">If you and Agrocylo agree to a manual refund, provide a public Pi wallet address for admin verification. No private key or seed is needed.</p><form className="flex flex-col gap-2 sm:flex-row" onSubmit={(event) => void saveRefundDestination(event)}><Textarea className="min-h-11" value={refundDestination} onChange={(event) => setRefundDestination(event.target.value.trim().toUpperCase())} placeholder="G… public Pi wallet address" aria-label="Pi refund destination" required /><Button type="submit" isLoading={busyId === "refund-destination"} disabled={busyId !== null || !refundDestination}>Submit refund destination</Button></form>{payoutProfile && <p className="text-xs text-muted-foreground">Refund destination review: {payoutProfile.status.replaceAll("_", " ")}</p>}</CardContent></Card>}
      {loading ? <p className="text-sm text-muted-foreground">Loading Pi orders…</p> : orders.length === 0 ? <p className="rounded-xl border p-6 text-sm text-muted-foreground">No Pi orders yet.</p> : orders.map((order) => (
        <Card key={order.id}>
          <CardContent className="space-y-3 pt-6">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
              <div><p className="font-medium">{Number(order.amount).toFixed(7)} Pi · Order {order.id.slice(0, 8)}</p><p className="text-sm text-muted-foreground">{order.items.map((item) => `${item.name ?? "Item"} × ${item.quantity ?? "1"}`).join(", ")}</p></div>
              <span className="text-xs capitalize text-muted-foreground">{order.status.replaceAll("_", " ")}</span>
            </div>
            {["paid_awaiting_fulfillment", "delivered_awaiting_buyer_confirmation"].includes(order.status) && (
              <div className="flex flex-wrap gap-2">
                {order.status === "delivered_awaiting_buyer_confirmation" && <Button onClick={() => void confirmReceipt(order.id)} isLoading={busyId === order.id} disabled={busyId !== null}><CheckCircle2 className="size-4" />Confirm receipt</Button>}
                <Button variant="outline" onClick={() => { setDisputeId(disputeId === order.id ? null : order.id); setError(null); }} disabled={busyId !== null}><AlertTriangle className="size-4" />Report a problem</Button>
              </div>
            )}
            {disputeId === order.id && <div className="space-y-2"><Textarea value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Describe the issue with this delivery" maxLength={2000} /><Button variant="destructive" onClick={() => void raiseDispute(order.id)} isLoading={busyId === order.id} disabled={reason.trim().length < 5}>Submit dispute</Button></div>}
          </CardContent>
        </Card>
      ))}
    </section>
  );
}
