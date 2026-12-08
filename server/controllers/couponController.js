import * as couponService from "../services/couponService.js";

export async function getAdminCoupons(req, res) {
  const result = await couponService.getAdminCoupons({
    page: req.query?.page,
    limit: req.query?.limit,
    search: req.query?.search,
    status: req.query?.status,
  });
  return res.status(result.status).json(result.body);
}

export async function createCoupon(req, res) {
  const result = await couponService.createCoupon(req.body ?? {});
  return res.status(result.status).json(result.body);
}

export async function updateCoupon(req, res) {
  const result = await couponService.updateCoupon({
    ...req.body,
    id: req.params.id,
  });
  return res.status(result.status).json(result.body);
}

export async function toggleCouponStatus(req, res) {
  const result = await couponService.toggleCouponStatus({ id: req.params.id });
  return res.status(result.status).json(result.body);
}

export async function deleteCoupon(req, res) {
  const result = await couponService.deleteCoupon({ id: req.params.id });
  return res.status(result.status).json(result.body);
}

export async function getActiveCoupons(_req, res) {
  const result = await couponService.getActiveCoupons();
  return res.status(result.status).json(result.body);
}

export async function validateCoupon(req, res) {
  const result = await couponService.validateCoupon({
    userId: req.user?._id || req.user?.id,
    code: req.body?.code,
    subtotal: req.body?.subtotal,
  });
  return res.status(result.status).json(result.body);
}
