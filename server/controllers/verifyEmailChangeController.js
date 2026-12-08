import * as profileService from "../services/profileService.js";

export async function verifyEmailChange(req, res) {
  const result = await profileService.verifyEmailChange({
    userId: req.body?.userId,
    token: req.body?.token,
  });
  return res.status(result.status).json(result.body);
}
