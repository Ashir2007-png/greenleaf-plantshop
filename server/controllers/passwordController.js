import * as authService from "../services/authService.js";

export async function forgotPassword(req, res) {
  const result = await authService.forgotPassword({
    email: req.body?.email,
    origin: req.get?.("origin") || "",
  });
  return res.status(result.status).json(result.body);
}
