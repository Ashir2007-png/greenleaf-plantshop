import mongoose from "mongoose";
import AdminOrderNotification from "../models/AdminOrderNotification.js";
import { serializeAdminOrderNotification } from "../utils/orderEvents.js";

export async function getAdminOrderNotifications(req, res) {
  try {
    const notifications = await AdminOrderNotification.find()
      .sort({ createdAt: -1, _id: -1 })
      .limit(25)
      .lean();
    return res.json({
      notifications: notifications.map((notification) =>
        serializeAdminOrderNotification(notification, req.user._id)
      ),
    });
  } catch {
    return res.status(500).json({ message: "Could not load order notifications" });
  }
}

export async function markAdminOrderNotificationsRead(req, res) {
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 25 ||
      !ids.every((id) => typeof id === "string" && mongoose.isObjectIdOrHexString(id))) {
    return res.status(400).json({ message: "Provide valid notification IDs" });
  }

  try {
    await AdminOrderNotification.updateMany(
      { _id: { $in: ids } },
      { $addToSet: { readBy: req.user._id } }
    );
    return res.json({ ids });
  } catch {
    return res.status(500).json({ message: "Could not mark order notifications as read" });
  }
}
