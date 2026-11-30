import { apiRequest } from '@/lib/apiHelper';

export interface PiUserPayoutProfile {
  userWallet: string;
  destinationWallet: string;
  status: 'pending_review' | 'verified';
  verifiedByAdmin?: string | null;
  verifiedAt: string | null;
  updatedAt: string;
}

export interface PiSellerPayout {
  id: string;
  amount: string;
  destinationWallet: string;
  status: string;
  transactionId: string | null;
  paidAt: string | null;
  paidByAdmin?: string | null;
}

export interface PiMarketplaceOrder {
  id: string;
  buyerWallet: string;
  sellerWallet: string;
  amount: string;
  items: Array<{ name?: string; quantity?: string; unit?: string }>;
  status: string;
  deliveredAt: string | null;
  buyerConfirmedAt: string | null;
  disputeReason: string | null;
  refundTransactionId: string | null;
  refundedByAdmin: string | null;
  refundedAt: string | null;
  paymentId: string | null;
  createdAt: string;
  payout: PiSellerPayout | null;
  sellerPayoutProfile?: PiUserPayoutProfile | null;
  buyerPayoutProfile?: PiUserPayoutProfile | null;
}

export function fetchPiOrders() {
  return apiRequest<PiMarketplaceOrder[]>('/pi/orders');
}

export function fetchSellerPayoutProfile() {
  return apiRequest<PiUserPayoutProfile | null>('/pi/seller-payout-profile');
}

export function saveSellerPayoutProfile(destinationWallet: string) {
  return apiRequest<PiUserPayoutProfile>('/pi/seller-payout-profile', {
    method: 'PUT',
    body: { destinationWallet },
  });
}

export function markPiOrderDelivered(orderId: string) {
  return apiRequest<{ id: string; status: string }>(`/pi/orders/${orderId}/delivered`, { method: 'POST' });
}

export function confirmPiOrderReceipt(orderId: string) {
  return apiRequest<{ id: string; status: string }>(`/pi/orders/${orderId}/confirm-receipt`, { method: 'POST' });
}

export function disputePiOrder(orderId: string, reason: string) {
  return apiRequest<{ id: string; status: string }>(`/pi/orders/${orderId}/dispute`, {
    method: 'POST',
    body: { reason },
  });
}

export function fetchAdminPiSettlements() {
  return apiRequest<PiMarketplaceOrder[]>('/admin/pi/settlements');
}

export function verifyPayoutDestination(userWallet: string) {
  return apiRequest<{ status: string; releasedOrders: number }>(`/admin/pi/settlements/profiles/${encodeURIComponent(userWallet)}/verify`, {
    method: 'POST',
  });
}

export function recordManualPiPayout(orderId: string, transactionId: string) {
  return apiRequest<{ orderId: string; status: string; transactionId: string }>(`/admin/pi/settlements/${orderId}/settle`, {
    method: 'POST',
    body: { transactionId },
  });
}

export function resolvePiDispute(orderId: string, decision: 'release_to_seller' | 'refund_buyer', transactionId?: string) {
  return apiRequest<{ orderId: string; status: string }>(`/admin/pi/settlements/${orderId}/resolve-dispute`, {
    method: 'POST',
    body: { decision, ...(transactionId ? { transactionId } : {}) },
  });
}
