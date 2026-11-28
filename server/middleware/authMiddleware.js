import jwt from "jsonwebtoken";
import User from "../models/User.js";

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
    const user = await User.findById(decoded.userId).select("-password");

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
