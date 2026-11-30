import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { requireAdmin } from '../middleware/adminAuth.js';
import { AdminDisputeController } from '../controllers/adminDisputeController.js';
import { ApiError, sendProblem } from '../http/errors.js';
import logger from '../config/logger.js';
import { writeLimiter } from '../middleware/rateLimiter.js';
import type { AdminRequest } from '../middleware/adminAuth.js';
import { listAdminPiSettlements, resolvePiDispute, settlePiSellerPayout, verifyUserPayoutDestination } from '../services/piSettlementService.js';

const router = Router();

router.use(requireAdmin);

router.get('/disputes', AdminDisputeController.getDisputes);
router.post('/resolve', AdminDisputeController.resolveDispute);
router.get('/pi/settlements', async (_req, res, next) => {
  try { res.status(200).json(await listAdminPiSettlements()); } catch (error) { next(error); }
});
router.post('/pi/settlements/profiles/:userWallet/verify', writeLimiter, async (req: AdminRequest, res, next) => {
  try {
    if (!req.adminWallet) throw new ApiError(401, 'Unauthorized', 'Missing admin session');
    res.status(200).json(await verifyUserPayoutDestination(String(req.params.userWallet), req.adminWallet));
  } catch (error) { next(error); }
});
router.post('/pi/settlements/:orderId/settle', writeLimiter, async (req: AdminRequest, res, next) => {
  try {
    if (!req.adminWallet) throw new ApiError(401, 'Unauthorized', 'Missing admin session');
    res.status(200).json(await settlePiSellerPayout(String(req.params.orderId), req.body?.transactionId, req.adminWallet));
  } catch (error) { next(error); }
});
router.post('/pi/settlements/:orderId/resolve-dispute', writeLimiter, async (req: AdminRequest, res, next) => {
  try {
    if (!req.adminWallet) throw new ApiError(401, 'Unauthorized', 'Missing admin session');
    res.status(200).json(await resolvePiDispute(
      String(req.params.orderId), req.body?.decision, req.body?.transactionId, req.adminWallet,
    ));
  } catch (error) { next(error); }
});

export function adminErrorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof ApiError) {
    sendProblem(res, req, err);
    return;
  }
  logger.error('[adminRoutes] Unhandled error', err);
  res.status(500).json({ message: 'Internal server error' });
}

export default router;
