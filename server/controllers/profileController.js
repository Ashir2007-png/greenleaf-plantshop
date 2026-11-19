
export async function updateProfile(req, res) {
  try {
    const name = req.body.name;

    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.trim().length < 2 ||
      name.trim().length > 100 ||
      !/^[a-zA-Z\s.-]{2,100}$/.test(name.trim())
    ) {
      return res.status(400).json({
        message: "Enter a valid name (letters only, min 2 characters)",
      });
    }

    
    req.user.name = name.trim();
    await req.user.save();

    return res.json({
      message: "Profile updated successfully",
      user: {
        id: req.user._id,
        name: req.user.name,
        email: req.user.email,
        profileImage: req.user.profileImage,
      },
    });
  } catch (error) {
    return res.status(500).json({
      message: "Could not update profile",
    });
  }
}