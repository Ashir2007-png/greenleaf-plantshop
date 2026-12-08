import * as profileService from "../services/profileService.js";

export async function updateProfile(req, res) {
  const result = await profileService.updateProfile({
    userId: req.user._id,
    name: req.body?.name,
  });
  return res.status(result.status).json(result.body);
}
