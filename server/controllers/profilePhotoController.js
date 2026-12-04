import User from "../models/User.js";
import {
  destroyCloudinaryImage,
  isCloudinaryConfigured,
  uploadImageToCloudinary,
} from "../config/cloudinary.js";

export async function updateProfilePhoto(req, res) {
  const profileImage = req.body?.profileImage;

  if (profileImage === "" || profileImage === null) {
    if (isCloudinaryConfigured()) {
      try {
        await destroyCloudinaryImage(`greenleaf_profiles/user_${req.user._id}`);
      } catch {}
    }
    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $set: { profileImage: "" } },
      { returnDocument: "after" }
    ).select("profileImage");

    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    return res.json({
      message: "Profile photo removed successfully.",
      profileImage: "",
    });
  }

  if (
    typeof profileImage !== "string" ||
    profileImage.length > 5_000_000 ||
    !/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(profileImage)
  ) {
    return res.status(400).json({ message: "Please select a valid profile photo." });
  }

  try {
    if (!isCloudinaryConfigured()) {
      return res.status(500).json({ message: "Cloudinary is not configured for profile uploads." });
    }

    const uploadResult = await uploadImageToCloudinary(profileImage, {
      folder: "greenleaf_profiles",
      public_id: `user_${req.user._id}`,
      overwrite: true,
      invalidate: true,
      transformation: [
        { width: 400, height: 400, crop: "fill", gravity: "face" },
        { quality: "auto", fetch_format: "auto" },
      ],
    });

    if (!uploadResult?.secure_url) {
      return res.status(500).json({ message: "Could not upload profile photo to Cloudinary." });
    }

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $set: { profileImage: uploadResult.secure_url } },
      { returnDocument: "after", runValidators: true }
    ).select("profileImage");

    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    return res.json({
      message: "Profile photo updated successfully.",
      profileImage: user.profileImage,
    });
  } catch {
    return res.status(500).json({ message: "Could not save your profile photo to Cloudinary." });
  }
}

export async function deleteProfilePhoto(req, res) {
  try {
    if (isCloudinaryConfigured()) {
      try {
        await destroyCloudinaryImage(`greenleaf_profiles/user_${req.user._id}`);
      } catch {}
    }

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $set: { profileImage: "" } },
      { returnDocument: "after" }
    ).select("profileImage");

    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    return res.json({
      message: "Profile photo removed successfully.",
      profileImage: "",
    });
  } catch {
    return res.status(500).json({ message: "Could not remove your profile photo." });
  }
}
