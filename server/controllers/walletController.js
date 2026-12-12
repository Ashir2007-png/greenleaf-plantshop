import * as walletService from "../services/walletService.js";

export async function getMyWallet(req, res) {
  const result = await walletService.getMyWallet({ user: req.user, query: req.query });
  return res.status(result.status).json(result.body);
}

export async function createTopupOrder(req, res) {
  const result = await walletService.createTopupOrder({
    user: req.user,
    amount: req.body?.amount,
  });
  return res.status(result.status).json(result.body);
}

export async function verifyTopupPayment(req, res) {
  const result = await walletService.verifyTopupPayment({
    user: req.user,
    orderId: req.body?.orderId,
    paymentId: req.body?.paymentId,
    signature: req.body?.signature,
    amount: req.body?.amount,
  });
  return res.status(result.status).json(result.body);
}

export async function topupWallet(req, res) {
  const result = await walletService.topupWallet({
    user: req.user,
    amount: req.body?.amount,
  });
  return res.status(result.status).json(result.body);
}
