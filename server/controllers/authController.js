import * as authService from "../services/authService.js";

export async function loginUser(req, res) {
  const result = await authService.loginUser({
    email: req.body?.email,
    password: req.body?.password,
  });
  return res.status(result.status).json(result.body);
}

export function getMe(req, res) {
  const result = authService.getCurrentUser(req.user);
  return res.status(result.status).json(result.body);
}
