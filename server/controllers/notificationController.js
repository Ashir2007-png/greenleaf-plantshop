import mongoose from "mongoose";
import Notification from "../models/Notification.js";

export async function getMyNotifications(req, res) {
  try {
    const limit = Math.max(1, Math.min(40, parseInt(req.query.limit, 10) || 20));
    const [notifications, unreadCount] = await Promise.all([
      Notification.find({ user: req.user._id })
        .sort({ createdAt: -1, _id: -1 })
        .limit(limit)
        .lean(),
      Notification.countDocuments({ user: req.user._id, isRead: false }),
    ]);

    return res.json({
      notifications,
      unreadCount,
    });
  } catch {
    return res.status(500).json({ message: "Could not load notifications" });
  }
}

export async function markNotificationRead(req, res) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid notification ID" });
    }

    const updated = await Notification.findOneAndUpdate(
      { _id: id, user: req.user._id },
      { $set: { isRead: true, readAt: new Date() } },
      { returnDocument: "after" }
    ).lean();

    if (!updated) {
      return res.status(404).json({ message: "Notification not found" });
    }

    const unreadCount = await Notification.countDocuments({ user: req.user._id, isRead: false });
    return res.json({ notification: updated, unreadCount });
  } catch {
    return res.status(500).json({ message: "Could not mark notification as read" });
  }
}

export async function markAllNotificationsRead(req, res) {
  try {
    await Notification.updateMany(
      { user: req.user._id, isRead: false },
      { $set: { isRead: true, readAt: new Date() } }
    );
    return res.json({ unreadCount: 0 });
  } catch {
    return res.status(500).json({ message: "Could not mark notifications as read" });
  }
}
