import { OAuth2Client } from "google-auth-library";
import bcrypt from "bcryptjs";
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
        const [tokenInfoResp, userInfoResp] = await Promise.all([
          fetch(
            `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(cleanAccessToken)}`
          ),
          fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
            headers: {
              Authorization: `Bearer ${cleanAccessToken}`,
            },
          }),
        ]);
        const tokenInfo = await tokenInfoResp.json();
        const userInfo = await userInfoResp.json();

        const tokenAudienceValid =
          tokenInfo.aud === googleClientId || tokenInfo.azp === googleClientId;
        if (
          !tokenInfoResp.ok ||
          tokenInfo.error ||
          !tokenAudienceValid ||
          !(Number(tokenInfo.expires_in) > 0)
        ) {
          return res.status(401).json({
            message: "Google access token is not bound to this application or has expired.",
          });
        }

        if (!userInfoResp.ok || userInfo.error || !userInfo.email || !userInfo.sub) {
          return res.status(401).json({
            message: "Invalid or expired Google authentication credential.",
          });
        }

        if (tokenInfo.sub && tokenInfo.sub !== userInfo.sub) {
          return res.status(401).json({
            message: "Google token identity mismatch.",
          });
        }
        if (
          tokenInfo.email &&
          tokenInfo.email.toLowerCase().trim() !== userInfo.email.toLowerCase().trim()
        ) {
          return res.status(401).json({
            message: "Google token email mismatch.",
          });
        }

        payload = { ...tokenInfo, ...userInfo };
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
          if (
            !resp.ok ||
            data.error ||
            !data.email ||
            data.aud !== googleClientId ||
            !["accounts.google.com", "https://accounts.google.com"].includes(data.iss) ||
            (data.exp !== undefined && !(Number(data.exp) * 1000 > Date.now()))
          ) {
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

    if (!payload?.email || typeof payload.sub !== "string" || !payload.sub.trim()) {
      return res.status(400).json({
        message: "Could not retrieve verified Google identity from account.",
      });
    }

    const isEmailVerified = payload.email_verified === true || payload.email_verified === "true";
    if (!isEmailVerified) {
      return res.status(400).json({
        message: "Your Google email address has not been verified by Google.",
      });
    }

    const googleUser = {
      sub: payload.sub.trim(),
      email: payload.email.toLowerCase().trim(),
      name: payload.name || "Botanical Member",
      picture: payload.picture || "",
    };

    let user = await User.findOne({ googleId: googleUser.sub });

    if (user) {
      if (user.isBlocked) {
        return res.status(403).json({
          message: "This account has been blocked by sanctuary administration.",
        });
      }

      if (!user.profileImage && googleUser.picture) {
        user.profileImage = googleUser.picture;
        await user.save();
      }
    } else {
      const existingByEmail = await User.findOne({ email: googleUser.email });

      if (existingByEmail) {
        if (existingByEmail.isBlocked) {
          return res.status(403).json({
            message: "This account has been blocked by sanctuary administration.",
          });
        }

        if (existingByEmail.googleId && existingByEmail.googleId !== googleUser.sub) {
          return res.status(403).json({
            message: "This email is already linked to a different Google account.",
          });
        }

        if (existingByEmail.googleId === googleUser.sub) {
          if (!existingByEmail.profileImage && googleUser.picture) {
            existingByEmail.profileImage = googleUser.picture;
            await existingByEmail.save();
          }
          user = existingByEmail;
        } else {
          if (existingByEmail.role === "admin") {
            return res.status(403).json({
              message: "Administrator accounts cannot be linked via Google Sign-In.",
            });
          }

          const linkPassword =
            typeof req.body?.linkPassword === "string"
              ? req.body.linkPassword
              : typeof req.body?.password === "string"
              ? req.body.password
              : "";

          if (
            !existingByEmail.password ||
            !linkPassword ||
            !(await bcrypt.compare(linkPassword, existingByEmail.password))
          ) {
            return res.status(409).json({
              message:
                "An account with this email already exists. Please sign in with your email and password.",
              requiresPasswordLink: true,
            });
          }

          existingByEmail.googleId = googleUser.sub;
          if (!existingByEmail.profileImage && googleUser.picture) {
            existingByEmail.profileImage = googleUser.picture;
          }
          await existingByEmail.save();
          user = existingByEmail;
        }
      } else {
        try {
          user = await User.create({
            name: googleUser.name,
            email: googleUser.email,
            googleId: googleUser.sub,
            profileImage: googleUser.picture,
            role: "customer",
          });
        } catch (createErr) {
          if (createErr?.code === 11000) {
            user = await User.findOne({ googleId: googleUser.sub });
            if (!user) {
              return res.status(409).json({
                message:
                  "An account with this email already exists. Please sign in with your email and password.",
              });
            }
          } else {
            throw createErr;
          }
        }
      }
    }

    const token = jwt.sign(
      { userId: user._id, role: user.role, tokenVersion: user.tokenVersion || 0 },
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
