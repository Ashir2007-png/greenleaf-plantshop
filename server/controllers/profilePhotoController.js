import * as profileService from "../services/profileService.js";

export async function updateProfilePhoto(req, res) {
  const result = await profileService.updateProfilePhoto({
    userId: req.user._id,
    profileImage: req.body?.profileImage,
  });
  return res.status(result.status).json(result.body);
}

export async function deleteProfilePhoto(req, res) {
  const result = await profileService.deleteProfilePhoto({
    userId: req.user._id,
  });
  return res.status(result.status).json(result.body);
}
