import * as authService from "../services/authService.js";

export async function verifyRegistrationOtp(req, res) {
  const result = await authService.verifyRegistrationOtp({
    registrationId: req.body?.registrationId,
    otp: req.body?.otp,
  });
  return res.status(result.status).json(result.body);
}
