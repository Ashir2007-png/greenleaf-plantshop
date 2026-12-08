import * as profileService from "../services/profileService.js";

export async function requestEmailChange(req, res) {
  const result = await profileService.requestEmailChange({
    userId: req.user._id,
    currentEmail: req.user.email,
    newEmail: req.body?.newEmail,
    currentPassword: req.body?.currentPassword,
    origin: req.get?.("origin") || "",
  });
  return res.status(result.status).json(result.body);
}
