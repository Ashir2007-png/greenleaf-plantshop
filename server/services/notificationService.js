import mongoose from "mongoose";
import Notification from "../models/Notification.js";

export async function getMyNotifications({ userId, limit }) {
  try {
    const safeLimit = Math.max(1, Math.min(40, parseInt(limit, 10) || 20));
    const [notifications, unreadCount] = await Promise.all([
      Notification.find({ user: userId })
        .sort({ createdAt: -1, _id: -1 })
        .limit(safeLimit)
        .lean(),
      Notification.countDocuments({ user: userId, isRead: false }),
    ]);

    return { status: 200, body: { notifications, unreadCount } };
  } catch {
    return { status: 500, body: { message: "Could not load notifications" } };
  }
}

export async function markNotificationRead({ userId, id }) {
  try {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return { status: 400, body: { message: "Invalid notification ID" } };
    }

    const updated = await Notification.findOneAndUpdate(
      { _id: id, user: userId },
      { $set: { isRead: true, readAt: new Date() } },
      { returnDocument: "after" }
    ).lean();

    if (!updated) {
      return { status: 404, body: { message: "Notification not found" } };
    }

    const unreadCount = await Notification.countDocuments({ user: userId, isRead: false });
    return { status: 200, body: { notification: updated, unreadCount } };
  } catch {
    return { status: 500, body: { message: "Could not mark notification as read" } };
  }
}

export async function markAllNotificationsRead({ userId }) {
  try {
    await Notification.updateMany(
      { user: userId, isRead: false },
      { $set: { isRead: true, readAt: new Date() } }
    );
    return { status: 200, body: { unreadCount: 0 } };
  } catch {
    return { status: 500, body: { message: "Could not mark notifications as read" } };
  }
}
