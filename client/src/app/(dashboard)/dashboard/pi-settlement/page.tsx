"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, CheckCircle2, WalletCards } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { usePiAuth } from "@/context/PiAuthContext";
import { fetchPiOrders, fetchSellerPayoutProfile, markPiOrderDelivered, saveSellerPayoutProfile, type PiMarketplaceOrder, type PiUserPayoutProfile } from "@/services/piSettlementService";

export default function PiSettlementPage() {
  const piAuth = usePiAuth();
  const [profile, setProfile] = useState<PiUserPayoutProfile | null>(null);
  const [destination, setDestination] = useState("");
  const [orders, setOrders] = useState<PiMarketplaceOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyOrder, setBusyOrder] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!piAuth.pioneer) return;
    setLoading(true);
    setError(null);
    try {
      const [nextProfile, nextOrders] = await Promise.all([fetchSellerPayoutProfile(), fetchPiOrders()]);
      setProfile(nextProfile);
      setDestination(nextProfile?.destinationWallet ?? "");
      setOrders(nextOrders.filter((order) => order.sellerWallet === `pi:${piAuth.pioneer!.uid.toLowerCase()}`));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load Pi settlement details.");
    } finally {
      setLoading(false);
    }
  }, [piAuth.pioneer]);

  useEffect(() => { void load(); }, [load]);

  async function saveDestination(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const saved = await saveSellerPayoutProfile(destination);
      setProfile(saved);
      setDestination(saved.destinationWallet);
      setNotice("Payout destination submitted for admin review. Changing it requires verification again.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save payout destination.");
    } finally {
      setSaving(false);
    }
  }

  async function markDelivered(orderId: string) {
    setBusyOrder(orderId);
    setError(null);
    try {
      await markPiOrderDelivered(orderId);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update order.");
    } finally {
      setBusyOrder(null);
    }
  }

  return (
    <div className="space-y-7">
      <PageHeader title="Pi seller settlement" description="Manage your payout destination and track Pi orders. Mainnet payouts are recorded after a manual transfer; this page does not send Pi." />
      {!piAuth.pioneer ? (
        <Card><CardContent className="space-y-3 pt-6"><p>Sign in with Pi to manage your Pi seller orders and payout destination.</p><Button onClick={() => void piAuth.signIn()} isLoading={piAuth.loading}>Sign in with Pi</Button>{piAuth.error && <p className="text-sm text-destructive">{piAuth.error}</p>}</CardContent></Card>
      ) : (
        <>
          {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
          {notice && <p role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><WalletCards className="size-5" />Payout destination</CardTitle><CardDescription>Enter a public Pi wallet address. Never enter a passphrase, private key, or wallet seed. An administrator must verify the address before an order becomes payout-eligible.</CardDescription></CardHeader>
            <CardContent>
              <form className="flex flex-col gap-3 sm:flex-row" onSubmit={(event) => void saveDestination(event)}>
                <Input value={destination} onChange={(event) => setDestination(event.target.value.trim().toUpperCase())} placeholder="G… public Pi wallet address" aria-label="Pi wallet public address" required />
                <Button type="submit" isLoading={saving} disabled={saving || !destination}>Save for review</Button>
              </form>
              {profile && <p className="mt-3 flex items-center gap-2 text-sm">{profile.status === "verified" ? <CheckCircle2 className="size-4 text-emerald-600" /> : <AlertTriangle className="size-4 text-amber-600" />}Destination status: <strong>{profile.status === "verified" ? "Verified" : "Pending admin review"}</strong></p>}
            </CardContent>
          </Card>
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Your Pi orders</h2>
            {loading ? <p className="text-sm text-muted-foreground">Loading…</p> : orders.length === 0 ? <p className="rounded-xl border p-6 text-sm text-muted-foreground">No Pi seller orders yet.</p> : orders.map((order) => (
              <Card key={order.id}>
                <CardContent className="flex flex-col gap-3 pt-6 sm:flex-row sm:items-center sm:justify-between">
                  <div><p className="font-medium">{Number(order.amount).toFixed(7)} Pi · Order {order.id.slice(0, 8)}</p><p className="text-sm text-muted-foreground">{order.items.map((item) => `${item.name ?? "Item"} × ${item.quantity ?? "1"}`).join(", ")}</p><p className="mt-1 text-xs">Status: {order.status.replaceAll("_", " ")}</p></div>
                  {order.status === "paid_awaiting_fulfillment" && <Button onClick={() => void markDelivered(order.id)} isLoading={busyOrder === order.id} disabled={busyOrder !== null}>Mark delivered</Button>}
                </CardContent>
              </Card>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
