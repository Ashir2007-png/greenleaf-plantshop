import { OAuth2Client } from "google-auth-library";
import jwt from "jsonwebtoken";
import User from "../models/User.js";

const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

export async function googleAuth(req, res) {
  try {
    const { credential, accessToken } = req.body || {};

    const cleanCredential = typeof credential === "string" ? credential.trim() : "";
    const cleanAccessToken = typeof accessToken === "string" ? accessToken.trim() : "";

    if (!cleanCredential && !cleanAccessToken) {
      return res.status(400).json({
        message: "Google identity token (credential) is strictly required.",
      });
    }

    const googleClientId = process.env.GOOGLE_CLIENT_ID;
    if (!googleClientId) {
      return res.status(500).json({
        message: "Google Client ID is not configured on the server.",
      });
    }

    let payload = null;

    if (cleanAccessToken) {
      try {
        const resp = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
          headers: {
            Authorization: `Bearer ${cleanAccessToken}`,
          },
        });
        const data = await resp.json();
        if (data.error || !data.email) {
          return res.status(401).json({
            message: "Invalid or expired Google authentication credential.",
          });
        }
        payload = data;
      } catch {
        return res.status(401).json({
          message: "Failed to verify Google identity credential with authentication provider.",
        });
      }
    } else {
      const client = new OAuth2Client(googleClientId);

      try {
        const ticket = await client.verifyIdToken({
          idToken: cleanCredential,
          audience: googleClientId,
        });
        payload = ticket.getPayload();
      } catch {
        try {
          const resp = await fetch(
            `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(cleanCredential)}`
          );
          const data = await resp.json();
          if (data.error || !data.email || data.aud !== googleClientId) {
            return res.status(401).json({
              message: "Invalid or expired Google authentication credential.",
            });
          }
          payload = data;
        } catch {
          return res.status(401).json({
            message: "Failed to verify Google identity credential with authentication provider.",
          });
        }
      }
    }

    if (!payload?.email) {
      return res.status(400).json({
        message: "Could not retrieve email from Google account.",
      });
    }

    const isEmailVerified = payload.email_verified === true || payload.email_verified === "true";
    if (!isEmailVerified) {
      return res.status(400).json({
        message: "Your Google email address has not been verified by Google.",
      });
    }

    const googleUser = {
      sub: payload.sub,
      email: payload.email.toLowerCase().trim(),
      name: payload.name || "Botanical Member",
      picture: payload.picture || "",
    };

    let user = await User.findOne({ email: googleUser.email });

    if (user) {
      if (user.isBlocked) {
        return res.status(403).json({
          message: "This account has been blocked by sanctuary administration.",
        });
      }

      if (googleUser.sub) {
        const otherUser = await User.findOne({
          googleId: googleUser.sub,
          _id: { $ne: user._id },
        });
        if (otherUser) {
          return res.status(403).json({
            message: "This Google account is already linked to another profile.",
          });
        }
      }

      let needsSave = false;
      if (user.googleId !== googleUser.sub) {
        user.googleId = googleUser.sub;
        needsSave = true;
      }
      if (!user.profileImage && googleUser.picture) {
        user.profileImage = googleUser.picture;
        needsSave = true;
      }
      if (needsSave) {
        await user.save();
      }
    } else {
      if (googleUser.sub) {
        const otherUser = await User.findOne({ googleId: googleUser.sub });
        if (otherUser) {
          return res.status(403).json({
            message: "This Google account is already linked to another profile.",
          });
        }
      }

      user = await User.create({
        name: googleUser.name,
        email: googleUser.email,
        googleId: googleUser.sub,
        profileImage: googleUser.picture,
        role: "customer",
      });
    }

    const token = jwt.sign(
      { userId: user._id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );

    return res.json({
      message: "Signed in successfully with Google.",
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        profileImage: user.profileImage,
      },
    });
  } catch (error) {
    console.error("Google Auth error:", error);
    return res.status(500).json({
      message: "Server error during Google authentication.",
    });
  }
}
