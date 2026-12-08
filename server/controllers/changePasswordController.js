import * as profileService from "../services/profileService.js";

export async function changePassword(req, res) {
  const result = await profileService.changePassword({
    userId: req.user._id,
    currentPassword: req.body?.currentPassword,
    newPassword: req.body?.newPassword,
  });
  return res.status(result.status).json(result.body);
}
