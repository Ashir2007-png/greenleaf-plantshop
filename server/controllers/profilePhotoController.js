import User from "../models/User.js";
import cloudinary from "../config/cloudinary.js";
import { saveBase64ImageLocally } from "../utils/localUpload.js";

export async function updateProfilePhoto(req, res) {
  const profileImage = req.body?.profileImage;

  const hasCloudinaryConfig =
    Boolean(process.env.CLOUDINARY_CLOUD_NAME) &&
    Boolean(process.env.CLOUDINARY_API_KEY) &&
    Boolean(process.env.CLOUDINARY_API_SECRET);

  if (profileImage === "" || profileImage === null) {
    if (hasCloudinaryConfig) {
      try {
        await cloudinary.uploader.destroy(`greenleaf_profiles/user_${req.user._id}`);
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
    !/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(profileImage)
  ) {
    return res.status(400).json({ message: "Please select a valid profile photo." });
  }

  try {
    let finalImageUrl = profileImage;

    if (hasCloudinaryConfig) {
      try {
        const uploadResult = await cloudinary.uploader.upload(profileImage, {
          folder: "greenleaf_profiles",
          public_id: `user_${req.user._id}`,
          overwrite: true,
          resource_type: "image",
          transformation: [
            { width: 400, height: 400, crop: "fill", gravity: "face" },
            { quality: "auto", fetch_format: "auto" },
          ],
        });
        if (uploadResult?.secure_url) {
          finalImageUrl = uploadResult.secure_url;
        }
      } catch {
        finalImageUrl = null;
      }
    }

    if (!finalImageUrl || finalImageUrl === profileImage) {
      const localUrl = await saveBase64ImageLocally(profileImage, "profiles");
      finalImageUrl = localUrl || profileImage;
    }

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $set: { profileImage: finalImageUrl } },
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
    return res.status(500).json({ message: "Could not save your profile photo." });
  }
}

export async function deleteProfilePhoto(req, res) {
  try {
    const hasCloudinaryConfig =
      Boolean(process.env.CLOUDINARY_CLOUD_NAME) &&
      Boolean(process.env.CLOUDINARY_API_KEY) &&
      Boolean(process.env.CLOUDINARY_API_SECRET);

    if (hasCloudinaryConfig) {
      try {
        await cloudinary.uploader.destroy(`greenleaf_profiles/user_${req.user._id}`);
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
