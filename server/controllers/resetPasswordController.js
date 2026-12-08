import * as authService from "../services/authService.js";

export async function resetPassword(req, res) {
  const result = await authService.resetPassword({
    userId: req.body?.userId,
    token: req.body?.token,
    newPassword: req.body?.newPassword,
  });
  return res.status(result.status).json(result.body);
}
