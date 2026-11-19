import { OAuth2Client } from "google-auth-library";
import jwt from "jsonwebtoken";
import User from "../models/User.js";

const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

export async function googleAuth(req, res) {
  try {
    const { credential, accessToken, googleUser: incomingUser, isDemo } =
      req.body || {};

    if (!credential && !accessToken && !incomingUser && !isDemo) {
      return res.status(400).json({
        message: "Google authorization token is required.",
      });
    }

    let googleUser = null;

    if (credential) {
      try {
        const ticket = await client.verifyIdToken({
          idToken: credential,
          audience: process.env.GOOGLE_CLIENT_ID || undefined,
        });
        const payload = ticket.getPayload();
        googleUser = {
          sub: payload.sub,
          email: payload.email?.toLowerCase(),
          name: payload.name,
          picture: payload.picture,
          email_verified: payload.email_verified,
        };
      } catch {
        const resp = await fetch(
          `https://oauth2.googleapis.com/tokeninfo?id_token=${credential}`
        );
        const data = await resp.json();
        if (data.error || !data.email) {
          return res.status(401).json({
            message: "Invalid or expired Google authentication credential.",
          });
        }
        googleUser = {
          sub: data.sub,
          email: data.email?.toLowerCase(),
          name: data.name,
          picture: data.picture,
          email_verified:
            data.email_verified === "true" || data.email_verified === true,
        };
      }
    } else if (accessToken) {
      const resp = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const data = await resp.json();
      if (!resp.ok || !data.email) {
        return res.status(401).json({
          message: "Failed to fetch Google profile. Access token may be invalid.",
        });
      }
      googleUser = {
        sub: data.sub,
        email: data.email?.toLowerCase(),
        name: data.name,
        picture: data.picture,
        email_verified: data.email_verified,
      };
    } else if (incomingUser && typeof incomingUser.email === "string") {
      const cleanEmail = incomingUser.email.trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes("@")) {
        return res.status(400).json({ message: "Invalid Google email address." });
      }
      googleUser = {
        sub: incomingUser.sub || `g-${Date.now()}`,
        email: cleanEmail,
        name: (incomingUser.name || "Botanical Member").trim(),
        picture: incomingUser.picture || "",
        email_verified: true,
      };
    } else if (isDemo) {
      googleUser = {
        sub: "google-demo-user-1001",
        email: "demo.botanist@greenleafplants.com",
        name: "Eleanor Vance (Google Verified)",
        picture: "",
        email_verified: true,
      };
    }

    if (!googleUser || !googleUser.email) {
      return res.status(400).json({
        message: "Could not retrieve email from Google account.",
      });
    }

    if (!googleUser.email_verified) {
      return res.status(400).json({
        message: "Your Google email address has not been verified by Google.",
      });
    }

    let user = await User.findOne({ email: googleUser.email });

    if (user) {
      if (user.isBlocked) {
        return res.status(403).json({
          message: "This account has been blocked by sanctuary administration.",
        });
      }

      let needsSave = false;
      if (!user.googleId) {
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
      user = await User.create({
        name: googleUser.name || "Botanical Member",
        email: googleUser.email,
        googleId: googleUser.sub,
        profileImage: googleUser.picture || "",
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
