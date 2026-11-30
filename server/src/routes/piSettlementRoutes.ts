import { Router } from 'express';
import { requireWallet, type WalletRequest } from '../middleware/walletAuth.js';
import { writeLimiter } from '../middleware/rateLimiter.js';
import { ApiError } from '../http/errors.js';
import {
  confirmPiOrderReceipt,
  disputePiOrder,
  getPiOrders,
  getSellerPayoutProfile,
  markPiOrderDelivered,
  saveSellerPayoutProfile,
} from '../services/piSettlementService.js';

const router = Router();

router.get('/pi/orders', requireWallet, async (req: WalletRequest, res, next) => {
  try {
    if (!req.walletAddress) throw new ApiError(401, 'Unauthorized', 'Missing session');
    res.status(200).json(await getPiOrders(req.walletAddress));
  } catch (error) { next(error); }
});

router.get('/pi/seller-payout-profile', requireWallet, async (req: WalletRequest, res, next) => {
  try {
    if (!req.walletAddress) throw new ApiError(401, 'Unauthorized', 'Missing session');
    res.status(200).json(await getSellerPayoutProfile(req.walletAddress));
  } catch (error) { next(error); }
});

router.put('/pi/seller-payout-profile', requireWallet, writeLimiter, async (req: WalletRequest, res, next) => {
  try {
    if (!req.walletAddress) throw new ApiError(401, 'Unauthorized', 'Missing session');
    res.status(200).json(await saveSellerPayoutProfile(req.walletAddress, req.body?.destinationWallet));
  } catch (error) { next(error); }
});

router.post('/pi/orders/:id/delivered', requireWallet, writeLimiter, async (req: WalletRequest, res, next) => {
  try {
    if (!req.walletAddress) throw new ApiError(401, 'Unauthorized', 'Missing session');
    res.status(200).json(await markPiOrderDelivered(String(req.params.id), req.walletAddress));
  } catch (error) { next(error); }
});

router.post('/pi/orders/:id/confirm-receipt', requireWallet, writeLimiter, async (req: WalletRequest, res, next) => {
  try {
    if (!req.walletAddress) throw new ApiError(401, 'Unauthorized', 'Missing session');
    res.status(200).json(await confirmPiOrderReceipt(String(req.params.id), req.walletAddress));
  } catch (error) { next(error); }
});

router.post('/pi/orders/:id/dispute', requireWallet, writeLimiter, async (req: WalletRequest, res, next) => {
  try {
    if (!req.walletAddress) throw new ApiError(401, 'Unauthorized', 'Missing session');
    res.status(200).json(await disputePiOrder(String(req.params.id), req.walletAddress, req.body?.reason));
  } catch (error) { next(error); }
});

export default router;
