import * as authService from "../services/authService.js";

export async function requestRegistrationOtp(req, res) {
  const result = await authService.requestRegistrationOtp({
    name: req.body?.name,
    email: req.body?.email,
    password: req.body?.password,
  });
  return res.status(result.status).json(result.body);
}
