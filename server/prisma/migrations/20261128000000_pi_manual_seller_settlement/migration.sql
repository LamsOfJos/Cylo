ALTER TABLE "pi_marketplace_orders"
  ALTER COLUMN "status" SET DEFAULT 'paid_awaiting_fulfillment',
  ADD COLUMN "delivered_at" TIMESTAMPTZ(6),
  ADD COLUMN "buyer_confirmed_at" TIMESTAMPTZ(6),
  ADD COLUMN "dispute_reason" TEXT,
  ADD COLUMN "refund_transaction_id" TEXT,
  ADD COLUMN "refunded_by_admin" TEXT,
  ADD COLUMN "refunded_at" TIMESTAMPTZ(6);
CREATE UNIQUE INDEX "pi_marketplace_orders_refund_transaction_id_key"
  ON "pi_marketplace_orders"("refund_transaction_id");

CREATE TABLE "pi_user_payout_profiles" (
  "user_wallet" TEXT NOT NULL,
  "destination_wallet" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending_review',
  "verified_by_admin" TEXT,
  "verified_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "pi_user_payout_profiles_pkey" PRIMARY KEY ("user_wallet")
);
CREATE INDEX "pi_user_payout_profiles_status_updated_at_idx"
  ON "pi_user_payout_profiles"("status", "updated_at" DESC);

CREATE TABLE "pi_seller_payouts" (
  "id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "seller_wallet" TEXT NOT NULL,
  "destination_wallet" TEXT NOT NULL,
  "amount" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending_manual_transfer',
  "transaction_id" TEXT,
  "paid_by_admin" TEXT,
  "paid_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "pi_seller_payouts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "pi_seller_payouts_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "pi_marketplace_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "pi_seller_payouts_order_id_key" ON "pi_seller_payouts"("order_id");
CREATE UNIQUE INDEX "pi_seller_payouts_transaction_id_key" ON "pi_seller_payouts"("transaction_id");
CREATE INDEX "pi_seller_payouts_seller_wallet_status_created_at_idx"
  ON "pi_seller_payouts"("seller_wallet", "status", "created_at" DESC);
CREATE INDEX "pi_seller_payouts_status_created_at_idx"
  ON "pi_seller_payouts"("status", "created_at" DESC);

UPDATE "pi_marketplace_orders"
SET "status" = 'paid_awaiting_fulfillment'
WHERE "status" = 'paid_awaiting_seller_settlement';
