import { prisma } from '../config/database.js';
import { ApiError } from '../http/errors.js';

const PI_WALLET_RE = /^G[A-Z2-7]{55}$/;
const TX_ID_RE = /^[A-Za-z0-9:_-]{8,256}$/;

function requirePiPrincipal(wallet: string) {
  if (!wallet.startsWith('pi:')) throw new ApiError(403, 'Forbidden', 'Pi sign-in is required');
}

type PiOrderForResponse = {
  id: string;
  buyerWallet: string;
  sellerWallet: string;
  amount: string;
  items: unknown;
  status: string;
  deliveredAt: Date | null;
  buyerConfirmedAt: Date | null;
  disputeReason: string | null;
  refundTransactionId: string | null;
  refundedByAdmin: string | null;
  refundedAt: Date | null;
  createdAt: Date;
  intent?: { paymentId: string | null } | null;
  payout?: unknown;
};

function serializeOrder(order: PiOrderForResponse) {
  return {
    id: order.id,
    buyerWallet: order.buyerWallet,
    sellerWallet: order.sellerWallet,
    amount: order.amount,
    items: order.items,
    status: order.status,
    deliveredAt: order.deliveredAt,
    buyerConfirmedAt: order.buyerConfirmedAt,
    disputeReason: order.disputeReason,
    refundTransactionId: order.refundTransactionId,
    refundedByAdmin: order.refundedByAdmin,
    refundedAt: order.refundedAt,
    paymentId: order.intent?.paymentId ?? null,
    createdAt: order.createdAt,
    payout: order.payout ?? null,
  };
}

export async function getPiOrders(wallet: string) {
  requirePiPrincipal(wallet);
  const orders = await prisma.piMarketplaceOrder.findMany({
    where: { OR: [{ buyerWallet: wallet }, { sellerWallet: wallet }] },
    include: { intent: { select: { paymentId: true } }, payout: true },
    orderBy: { createdAt: 'desc' },
  });
  return orders.map(serializeOrder);
}

export async function getSellerPayoutProfile(userWallet: string) {
  requirePiPrincipal(userWallet);
  const profile = await prisma.piUserPayoutProfile.findUnique({ where: { userWallet } });
  if (!profile) return null;
  return {
    userWallet: profile.userWallet,
    destinationWallet: profile.destinationWallet,
    status: profile.status,
    verifiedAt: profile.verifiedAt,
    updatedAt: profile.updatedAt,
  };
}

export async function saveSellerPayoutProfile(userWallet: string, destinationWallet: unknown) {
  requirePiPrincipal(userWallet);
  if (typeof destinationWallet !== 'string' || !PI_WALLET_RE.test(destinationWallet.trim())) {
    throw new ApiError(400, 'Bad Request', 'Enter a valid Pi wallet public address');
  }
  const address = destinationWallet.trim();
  const existingProfile = await prisma.piUserPayoutProfile.findUnique({ where: { userWallet } });
  if (existingProfile?.destinationWallet === address && existingProfile.status === 'verified') {
    return {
      userWallet: existingProfile.userWallet,
      destinationWallet: existingProfile.destinationWallet,
      status: existingProfile.status,
      verifiedAt: existingProfile.verifiedAt,
      updatedAt: existingProfile.updatedAt,
    };
  }
  const openPayouts = await prisma.piSellerPayout.count({ where: { sellerWallet: userWallet, status: 'pending_manual_transfer' } });
  if (openPayouts > 0) throw new ApiError(409, 'Conflict', 'A payout is pending to your current address; ask support before changing it');
  const saved = await prisma.piUserPayoutProfile.upsert({
    where: { userWallet },
    create: { userWallet, destinationWallet: address, status: 'pending_review' },
    update: { destinationWallet: address, status: 'pending_review', verifiedAt: null, verifiedByAdmin: null },
  });
  return {
    userWallet: saved.userWallet,
    destinationWallet: saved.destinationWallet,
    status: saved.status,
    verifiedAt: saved.verifiedAt,
    updatedAt: saved.updatedAt,
  };
}

export async function markPiOrderDelivered(orderId: string, sellerWallet: string) {
  requirePiPrincipal(sellerWallet);
  const changed = await prisma.piMarketplaceOrder.updateMany({
    where: { id: orderId, sellerWallet, status: 'paid_awaiting_fulfillment' },
    data: { status: 'delivered_awaiting_buyer_confirmation', deliveredAt: new Date() },
  });
  if (changed.count === 0) throw new ApiError(409, 'Conflict', 'Order cannot be marked delivered in its current state');
  return { id: orderId, status: 'delivered_awaiting_buyer_confirmation' };
}

export async function confirmPiOrderReceipt(orderId: string, buyerWallet: string) {
  requirePiPrincipal(buyerWallet);
  return prisma.$transaction(async (tx) => {
    const order = await tx.piMarketplaceOrder.findFirst({ where: { id: orderId, buyerWallet } });
    if (!order || order.status !== 'delivered_awaiting_buyer_confirmation') {
      throw new ApiError(409, 'Conflict', 'Order is not awaiting your delivery confirmation');
    }
    const payoutProfile = await tx.piUserPayoutProfile.findUnique({ where: { userWallet: order.sellerWallet } });
    const status = payoutProfile?.status === 'verified' ? 'settlement_eligible' : 'settlement_blocked_profile';
    const changed = await tx.piMarketplaceOrder.updateMany({
      where: { id: order.id, buyerWallet, status: 'delivered_awaiting_buyer_confirmation' },
      data: { status, buyerConfirmedAt: new Date() },
    });
    if (changed.count === 0) throw new ApiError(409, 'Conflict', 'Order state changed; refresh and try again');
    if (status === 'settlement_eligible' && payoutProfile) {
      await tx.piSellerPayout.upsert({
        where: { orderId: order.id },
        create: {
          orderId: order.id,
          sellerWallet: order.sellerWallet,
          destinationWallet: payoutProfile.destinationWallet,
          amount: order.amount,
        },
        update: {},
      });
    }
    return { id: order.id, status };
  });
}

export async function disputePiOrder(orderId: string, wallet: string, reason: unknown) {
  requirePiPrincipal(wallet);
  if (typeof reason !== 'string' || reason.trim().length < 5 || reason.trim().length > 2000) {
    throw new ApiError(400, 'Bad Request', 'Provide a dispute reason (5 to 2000 characters)');
  }
  const changed = await prisma.piMarketplaceOrder.updateMany({
    where: {
      id: orderId,
      OR: [{ buyerWallet: wallet }, { sellerWallet: wallet }],
      status: { in: ['paid_awaiting_fulfillment', 'delivered_awaiting_buyer_confirmation', 'settlement_blocked_profile', 'settlement_eligible'] },
    },
    data: { status: 'disputed', disputeReason: reason.trim() },
  });
  if (changed.count === 0) throw new ApiError(409, 'Conflict', 'Order can no longer be disputed');
  return { id: orderId, status: 'disputed' };
}

export async function listAdminPiSettlements() {
  const [orders, payoutProfiles] = await Promise.all([
    prisma.piMarketplaceOrder.findMany({
      include: {
        intent: { select: { paymentId: true, createdAt: true } },
        payout: true,
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.piUserPayoutProfile.findMany(),
  ]);
  const profileMap = new Map(payoutProfiles.map((profile) => [profile.userWallet, profile]));
  return orders.map((order) => ({
    ...serializeOrder(order),
    sellerPayoutProfile: profileMap.get(order.sellerWallet) ?? null,
    buyerPayoutProfile: profileMap.get(order.buyerWallet) ?? null,
  }));
}

export async function verifyUserPayoutDestination(userWallet: string, adminWallet: string) {
  return prisma.$transaction(async (tx) => {
    const profile = await tx.piUserPayoutProfile.findUnique({ where: { userWallet } });
    if (!profile) throw new ApiError(404, 'Not Found', 'Seller payout profile not found');
    if (!PI_WALLET_RE.test(profile.destinationWallet)) throw new ApiError(409, 'Conflict', 'Saved destination is not a valid Pi wallet address');
    const verified = await tx.piUserPayoutProfile.update({
      where: { userWallet },
      data: { status: 'verified', verifiedByAdmin: adminWallet, verifiedAt: new Date() },
    });
    const blockedOrders = await tx.piMarketplaceOrder.findMany({
      where: { sellerWallet: userWallet, status: 'settlement_blocked_profile' },
    });
    for (const order of blockedOrders) {
      await tx.piMarketplaceOrder.update({ where: { id: order.id }, data: { status: 'settlement_eligible' } });
      await tx.piSellerPayout.upsert({
        where: { orderId: order.id },
        create: {
          orderId: order.id,
          sellerWallet: userWallet,
          destinationWallet: verified.destinationWallet,
          amount: order.amount,
        },
        update: {},
      });
    }
    return { userWallet, destinationWallet: verified.destinationWallet, status: verified.status, releasedOrders: blockedOrders.length };
  });
}

export async function settlePiSellerPayout(orderId: string, transactionId: unknown, adminWallet: string) {
  if (typeof transactionId !== 'string' || !TX_ID_RE.test(transactionId.trim())) {
    throw new ApiError(400, 'Bad Request', 'Enter the manual Pi transfer transaction ID');
  }
  const txid = transactionId.trim();
  return prisma.$transaction(async (tx) => {
    const payout = await tx.piSellerPayout.findUnique({ where: { orderId } });
    if (!payout) throw new ApiError(404, 'Not Found', 'Eligible seller payout not found');
    if (payout.status === 'settled') {
      if (payout.transactionId === txid) return { orderId, status: 'settled', transactionId: txid };
      throw new ApiError(409, 'Conflict', 'Payout was already recorded with a different transaction ID');
    }
    const order = await tx.piMarketplaceOrder.findUnique({ where: { id: orderId } });
    if (!order || order.status !== 'settlement_eligible' || payout.status !== 'pending_manual_transfer') {
      throw new ApiError(409, 'Conflict', 'Payout is not eligible for settlement');
    }
    const payoutChanged = await tx.piSellerPayout.updateMany({
      where: { id: payout.id, status: 'pending_manual_transfer', transactionId: null },
      data: { status: 'settled', transactionId: txid, paidByAdmin: adminWallet, paidAt: new Date() },
    });
    if (payoutChanged.count === 0) throw new ApiError(409, 'Conflict', 'Payout state changed; refresh and try again');
    const changed = await tx.piMarketplaceOrder.updateMany({ where: { id: orderId, status: 'settlement_eligible' }, data: { status: 'settled' } });
    if (changed.count === 0) throw new ApiError(409, 'Conflict', 'Order state changed; refresh and try again');
    return { orderId, status: 'settled', transactionId: txid };
  });
}

export async function resolvePiDispute(
  orderId: string,
  decision: unknown,
  transactionId: unknown,
  adminWallet: string
) {
  if (decision !== 'release_to_seller' && decision !== 'refund_buyer') {
    throw new ApiError(400, 'Bad Request', 'Choose release_to_seller or refund_buyer');
  }
  if (decision === 'refund_buyer' && (typeof transactionId !== 'string' || !TX_ID_RE.test(transactionId.trim()))) {
    throw new ApiError(400, 'Bad Request', 'A completed manual Pi refund transaction ID is required');
  }
  return prisma.$transaction(async (tx) => {
    const order = await tx.piMarketplaceOrder.findUnique({ where: { id: orderId } });
    if (!order || order.status !== 'disputed') throw new ApiError(409, 'Conflict', 'Pi order is not disputed');
    if (decision === 'refund_buyer') {
      const buyerProfile = await tx.piUserPayoutProfile.findUnique({ where: { userWallet: order.buyerWallet } });
      if (!buyerProfile || buyerProfile.status !== 'verified') {
        throw new ApiError(409, 'Conflict', 'Verify the buyer refund destination before recording a refund');
      }
      const txid = (transactionId as string).trim();
      const changed = await tx.piMarketplaceOrder.updateMany({
        where: { id: order.id, status: 'disputed', refundTransactionId: null },
        data: { status: 'refunded', refundTransactionId: txid, refundedByAdmin: adminWallet, refundedAt: new Date() },
      });
      if (changed.count === 0) throw new ApiError(409, 'Conflict', 'Dispute state changed; refresh and try again');
      await tx.piSellerPayout.updateMany({
        where: { orderId: order.id, status: 'pending_manual_transfer' },
        data: { status: 'cancelled' },
      });
      return { orderId, status: 'refunded', transactionId: txid };
    }
    const payoutProfile = await tx.piUserPayoutProfile.findUnique({ where: { userWallet: order.sellerWallet } });
    if (!payoutProfile || payoutProfile.status !== 'verified') {
      throw new ApiError(409, 'Conflict', 'Verify the seller payout destination before releasing this dispute');
    }
    const changed = await tx.piMarketplaceOrder.updateMany({ where: { id: order.id, status: 'disputed' }, data: { status: 'settlement_eligible' } });
    if (changed.count === 0) throw new ApiError(409, 'Conflict', 'Order state changed; refresh and try again');
    await tx.piSellerPayout.upsert({
      where: { orderId: order.id },
      create: {
        orderId: order.id,
        sellerWallet: order.sellerWallet,
        destinationWallet: payoutProfile.destinationWallet,
        amount: order.amount,
      },
      update: {},
    });
    return { orderId, status: 'settlement_eligible' };
  });
}
