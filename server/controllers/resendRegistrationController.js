import * as authService from "../services/authService.js";

export async function resendRegistrationOtp(req, res) {
  const result = await authService.resendRegistrationOtp({
    registrationId: req.body?.registrationId,
  });
  return res.status(result.status).json(result.body);
}
