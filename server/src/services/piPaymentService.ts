import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/database.js';
import { config } from '../config/index.js';
import { ApiError } from '../http/errors.js';
import { getPiCheckoutCart } from './cartService.js';

const PI_API = 'https://api.minepi.com/v2';
const SCALE = 10_000_000n;

type PiOrderGroup = {
  farmer_wallet: string;
  farmer_name: string;
  currency: string;
  subtotal: string;
  items: Array<Record<string, string>>;
};

type PiPayment = {
  identifier?: string;
  amount?: number;
  user_uid?: string;
  memo?: string;
  metadata?: { intentId?: string };
  status?: string;
  transaction?: { txid?: string } | null;
};

function piAmount(baseUnits: bigint): string {
  const whole = baseUnits / SCALE;
  const fraction = (baseUnits % SCALE).toString().padStart(7, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

function amountInBaseUnits(value: unknown): bigint | null {
  const raw = String(value ?? '').trim();
  if (!/^\d+(?:\.\d{1,7})?$/.test(raw)) return null;
  const [whole = '0', fraction = ''] = raw.split('.');
  return BigInt(whole) * SCALE + BigInt(fraction.padEnd(7, '0'));
}

async function platformRequest(path: string, method = 'GET', body?: unknown): Promise<PiPayment> {
  const apiKey = config.piNetworkApiKey.trim();
  if (!apiKey) throw new ApiError(503, 'Service Unavailable', 'Pi payments are not configured on the server');
  let response: Response;
  try {
    response = await fetch(`${PI_API}${path}`, {
      method,
      headers: {
        Authorization: `Key ${apiKey}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw new ApiError(502, 'Bad Gateway', 'Could not reach the Pi Platform API');
  }
  if (!response.ok) {
    // Do not forward Platform API response bodies; they can contain sensitive diagnostics.
    throw new ApiError(response.status === 401 ? 503 : 502, 'Bad Gateway', 'Pi payment verification failed');
  }
  return (await response.json()) as PiPayment;
}

export async function createPiPaymentIntent(buyerWallet: string) {
  if (!buyerWallet.startsWith('pi:')) {
    throw new ApiError(403, 'Forbidden', 'Pi sign-in is required for Pi checkout');
  }
  const { cartId, groups } = await getPiCheckoutCart(buyerWallet);
  const baseTotal = groups.reduce((sum, group) => sum + BigInt(group.subtotal), 0n);
  if (baseTotal <= 0n) throw new ApiError(400, 'Bad Request', 'Payment amount must be positive');

  const existing = await prisma.piPaymentIntent.findFirst({
    where: { buyerWallet, cartId, status: 'pending', paymentId: null },
    orderBy: { createdAt: 'desc' },
  });
  if (
    existing && existing.amount === piAmount(baseTotal) &&
    JSON.stringify(existing.orderSnapshot) === JSON.stringify(groups)
  ) {
    return {
      intentId: existing.id,
      amount: existing.amount,
      memo: existing.memo,
      metadata: { intentId: existing.id },
    };
  }
  if (existing) {
    await prisma.piPaymentIntent.update({ where: { id: existing.id }, data: { status: 'superseded' } });
  }
  const id = randomUUID();
  const intent = await prisma.piPaymentIntent.create({
    data: {
      id,
      buyerWallet,
      cartId,
      amount: piAmount(baseTotal),
      memo: 'Agrocylo marketplace order',
      metadata: { intentId: id },
      orderSnapshot: groups as unknown as Prisma.InputJsonValue,
    },
  });
  return {
    intentId: intent.id,
    amount: intent.amount,
    memo: intent.memo,
    metadata: { intentId: intent.id },
  };
}

async function verifiedPayment(intentId: string, paymentId: string, buyerWallet: string) {
  if (!paymentId || paymentId.length > 200) throw new ApiError(400, 'Bad Request', 'paymentId is required');
  const intent = await prisma.piPaymentIntent.findUnique({ where: { id: intentId } });
  if (!intent || intent.buyerWallet !== buyerWallet) throw new ApiError(404, 'Not Found', 'Payment intent not found');
  if (intent.status !== 'pending' && intent.status !== 'completed') {
    throw new ApiError(409, 'Conflict', 'Payment intent is no longer active');
  }
  if (intent.paymentId && intent.paymentId !== paymentId) {
    throw new ApiError(409, 'Conflict', 'A different Pi payment is already attached to this order');
  }

  const payment = await platformRequest(`/payments/${encodeURIComponent(paymentId)}`);
  const expectedUid = buyerWallet.slice('pi:'.length);
  if (
    payment.identifier !== paymentId ||
    amountInBaseUnits(payment.amount) !== amountInBaseUnits(intent.amount) ||
    payment.user_uid !== expectedUid ||
    payment.memo !== intent.memo ||
    payment.metadata?.intentId !== intent.id
  ) {
    throw new ApiError(409, 'Conflict', 'Pi payment does not match this buyer and order');
  }

  await prisma.piPaymentIntent.updateMany({
    where: { id: intent.id, OR: [{ paymentId: null }, { paymentId }] },
    data: { paymentId },
  });
  return { intent, payment };
}

export async function approvePiPayment(intentId: string, paymentId: string, buyerWallet: string) {
  const { payment } = await verifiedPayment(intentId, paymentId, buyerWallet);
  if (payment.status === 'created') {
    await platformRequest(`/payments/${encodeURIComponent(paymentId)}/approve`, 'POST');
  } else if (payment.status !== 'approved' && payment.status !== 'completed') {
    throw new ApiError(409, 'Conflict', 'Pi payment is not awaiting approval');
  }
  return { approved: true };
}

export async function completePiPayment(
  intentId: string,
  paymentId: string,
  txid: string,
  buyerWallet: string
) {
  if (!txid || txid.length > 256) throw new ApiError(400, 'Bad Request', 'transaction id is required');
  const { intent, payment } = await verifiedPayment(intentId, paymentId, buyerWallet);
  let completedPayment = payment;
  if (payment.status === 'approved') {
    completedPayment = await platformRequest(`/payments/${encodeURIComponent(paymentId)}/complete`, 'POST', { txid });
  } else if (payment.status !== 'completed') {
    throw new ApiError(409, 'Conflict', 'Pi payment is not approved for completion');
  }
  if (completedPayment.status !== 'completed') {
    throw new ApiError(502, 'Bad Gateway', 'Pi did not confirm payment completion');
  }
  if (completedPayment.identifier && completedPayment.identifier !== paymentId) {
    throw new ApiError(409, 'Conflict', 'Pi completed a different payment');
  }
  if (completedPayment.transaction?.txid && completedPayment.transaction.txid !== txid) {
    throw new ApiError(409, 'Conflict', 'Pi transaction id does not match');
  }

  await prisma.$transaction(async (tx) => {
    const current = await tx.piPaymentIntent.findUnique({ where: { id: intent.id } });
    if (!current) throw new ApiError(404, 'Not Found', 'Payment intent not found');
    if (current.status === 'completed') return;
    if (current.paymentId !== paymentId) throw new ApiError(409, 'Conflict', 'Payment intent is linked to another payment');
    const groups = current.orderSnapshot as unknown as PiOrderGroup[];
    await tx.piMarketplaceOrder.createMany({
      data: groups.map((group) => ({
        intentId: current.id,
        buyerWallet,
        sellerWallet: group.farmer_wallet,
        amount: piAmount(BigInt(group.subtotal)),
        items: group.items as unknown as Prisma.InputJsonValue,
      })),
      skipDuplicates: true,
    });
    await tx.piPaymentIntent.update({ where: { id: current.id }, data: { status: 'completed' } });
    await tx.cart.updateMany({ where: { id: current.cartId, buyerWallet, status: 'active' }, data: { status: 'checked_out' } });
  });
  return { completed: true, orderStatus: 'paid_awaiting_fulfillment' };
}

export async function resumePiPayment(
  intentId: string,
  paymentId: string,
  txid: string | undefined,
  buyerWallet: string
) {
  await approvePiPayment(intentId, paymentId, buyerWallet);
  if (!txid) return { approved: true, completed: false };
  return completePiPayment(intentId, paymentId, txid, buyerWallet);
}
