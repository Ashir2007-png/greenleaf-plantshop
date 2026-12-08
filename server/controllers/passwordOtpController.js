import * as authService from "../services/authService.js";

export function requestPasswordOtp(req, res) {
  const result = authService.requestPasswordOtp({
    email: req.body?.email,
  });
  return res.status(result.status).json(result.body);
}

export async function verifyPasswordOtp(req, res) {
  const result = await authService.verifyPasswordOtp({
    email: req.body?.email,
    otp: req.body?.otp,
  });
  return res.status(result.status).json(result.body);
}

export async function resetPasswordWithOtp(req, res) {
  const result = await authService.resetPasswordWithOtp({
    email: req.body?.email,
    resetToken: req.body?.resetToken,
    newPassword: req.body?.newPassword,
  });
  return res.status(result.status).json(result.body);
}
