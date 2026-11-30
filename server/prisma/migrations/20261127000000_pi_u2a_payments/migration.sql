CREATE TABLE "pi_payment_intents" (
  "id" UUID NOT NULL,
  "buyer_wallet" TEXT NOT NULL,
  "cart_id" TEXT NOT NULL,
  "amount" TEXT NOT NULL,
  "memo" TEXT NOT NULL,
  "metadata" JSONB NOT NULL,
  "order_snapshot" JSONB NOT NULL,
  "payment_id" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "pi_payment_intents_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "pi_payment_intents_payment_id_key" ON "pi_payment_intents"("payment_id");
CREATE INDEX "pi_payment_intents_buyer_wallet_created_at_idx" ON "pi_payment_intents"("buyer_wallet", "created_at" DESC);
CREATE INDEX "pi_payment_intents_status_idx" ON "pi_payment_intents"("status");

CREATE TABLE "pi_marketplace_orders" (
  "id" UUID NOT NULL,
  "intent_id" UUID NOT NULL,
  "buyer_wallet" TEXT NOT NULL,
  "seller_wallet" TEXT NOT NULL,
  "amount" TEXT NOT NULL,
  "items" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'paid_awaiting_seller_settlement',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "pi_marketplace_orders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "pi_marketplace_orders_intent_id_fkey" FOREIGN KEY ("intent_id") REFERENCES "pi_payment_intents"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "pi_marketplace_orders_intent_id_seller_wallet_key" ON "pi_marketplace_orders"("intent_id", "seller_wallet");
CREATE INDEX "pi_marketplace_orders_buyer_wallet_created_at_idx" ON "pi_marketplace_orders"("buyer_wallet", "created_at" DESC);
CREATE INDEX "pi_marketplace_orders_seller_wallet_status_idx" ON "pi_marketplace_orders"("seller_wallet", "status");
