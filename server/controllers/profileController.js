
import User from "../models/User.js";

export async function updateProfile(req, res) {
  try {
    const name = req.body.name;

    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.trim().length < 2 ||
      name.trim().length > 100 ||
      !/^[\p{L}\p{M}\s.-]{2,100}$/u.test(name.trim())
    ) {
      return res.status(400).json({
        message: "Enter a valid name (letters only, min 2 characters)",
      });
    }

    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      { $set: { name: name.trim() } },
      { returnDocument: "after", runValidators: true }
    )
      .select("name email profileImage")
      .lean();

    if (!updatedUser) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    return res.json({
      message: "Profile updated successfully",
      user: {
        id: updatedUser._id,
        name: updatedUser.name,
        email: updatedUser.email,
        profileImage: updatedUser.profileImage,
      },
    });
  } catch {
    return res.status(500).json({
      message: "Could not update profile",
    });
  }
}