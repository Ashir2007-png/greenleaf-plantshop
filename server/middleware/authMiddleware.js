import jwt from "jsonwebtoken";
import User from "../models/User.js";

export function loadAuthUser(userId) {
  return User.findById(userId)
    .select("name email role isBlocked profileImage googleId tokenVersion passwordChangedAt")
    .lean();
}

export async function protect(req, res, next) {
  const authorization = req.headers.authorization;

  if (!authorization || !authorization.startsWith("Bearer ")) {
    return res.status(401).json({
      message: "Please log in first",
    });
  }

  const token = authorization.split(" ")[1];
  let decoded;

  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({
      message: "Session expired or invalid. Please log in again",
    });
  }

  try {
    const user = await loadAuthUser(decoded.userId);

    if (!user) {
      return res.status(401).json({
        message: "Account not found. Please log in again",
      });
    }

    if (user.isBlocked) {
      return res.status(403).json({
        message: "This account is blocked",
      });
    }

    if (decoded.tokenVersion !== undefined) {
      if (decoded.tokenVersion !== (user.tokenVersion || 0)) {
        return res.status(401).json({
          message: "Session expired after password change. Please log in again",
        });
      }
    } else if (user.passwordChangedAt) {
      if (!decoded.iat || decoded.iat * 1000 < user.passwordChangedAt.getTime()) {
        return res.status(401).json({
          message: "Session expired after password change. Please log in again",
        });
      }
    }

    req.user = user;
    next();
  } catch {
    return res.status(500).json({
      message: "Could not check your account",
    });
  }
}

export function adminOnly(req, res, next) {
  if (req.user.role !== "admin") {
    return res.status(403).json({
      message: "Only admins can access this page",
    });
  }

  next();
}

export const authenticate = protect;
