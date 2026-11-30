import { Router } from 'express';
import { requireWallet, type WalletRequest } from '../middleware/walletAuth.js';
import { writeLimiter } from '../middleware/rateLimiter.js';
import { ApiError } from '../http/errors.js';
import {
  approvePiPayment,
  completePiPayment,
  createPiPaymentIntent,
  resumePiPayment,
} from '../services/piPaymentService.js';

const router = Router();

router.post('/pi/payments/intent', requireWallet, writeLimiter, async (req: WalletRequest, res, next) => {
  try {
    if (!req.walletAddress) throw new ApiError(401, 'Unauthorized', 'Missing session');
    res.status(201).json(await createPiPaymentIntent(req.walletAddress));
  } catch (error) {
    next(error);
  }
});

router.post('/pi/payments/:intentId/approve', requireWallet, writeLimiter, async (req: WalletRequest, res, next) => {
  try {
    if (!req.walletAddress) throw new ApiError(401, 'Unauthorized', 'Missing session');
    const paymentId = req.body?.paymentId;
    res.status(200).json(await approvePiPayment(String(req.params.intentId), String(paymentId ?? ''), req.walletAddress));
  } catch (error) {
    next(error);
  }
});

router.post('/pi/payments/:intentId/complete', requireWallet, writeLimiter, async (req: WalletRequest, res, next) => {
  try {
    if (!req.walletAddress) throw new ApiError(401, 'Unauthorized', 'Missing session');
    res.status(200).json(await completePiPayment(
      String(req.params.intentId),
      String(req.body?.paymentId ?? ''),
      String(req.body?.txid ?? ''),
      req.walletAddress,
    ));
  } catch (error) {
    next(error);
  }
});

router.post('/pi/payments/resume', requireWallet, writeLimiter, async (req: WalletRequest, res, next) => {
  try {
    if (!req.walletAddress) throw new ApiError(401, 'Unauthorized', 'Missing session');
    res.status(200).json(await resumePiPayment(
      String(req.body?.intentId ?? ''),
      String(req.body?.paymentId ?? ''),
      typeof req.body?.txid === 'string' ? req.body.txid : undefined,
      req.walletAddress,
    ));
  } catch (error) {
    next(error);
  }
});

export default router;
