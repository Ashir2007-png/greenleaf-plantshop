import mongoose from "mongoose";
import AdminOrderNotification from "../models/AdminOrderNotification.js";
import { serializeAdminOrderNotification } from "../utils/orderEvents.js";

export async function getAdminOrderNotifications({ userId }) {
  try {
    const notifications = await AdminOrderNotification.find()
      .sort({ createdAt: -1, _id: -1 })
      .limit(25)
      .lean();
    return {
      status: 200,
      body: {
        notifications: notifications.map((notification) =>
          serializeAdminOrderNotification(notification, userId)
        ),
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not load order notifications" } };
  }
}

export async function markAdminOrderNotificationsRead({ userId, ids }) {
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 25 ||
    !ids.every((id) => typeof id === "string" && mongoose.isObjectIdOrHexString(id))
  ) {
    return { status: 400, body: { message: "Provide valid notification IDs" } };
  }

  try {
    await AdminOrderNotification.updateMany(
      { _id: { $in: ids } },
      { $addToSet: { readBy: userId } }
    );
    return { status: 200, body: { ids } };
  } catch {
    return { status: 500, body: { message: "Could not mark order notifications as read" } };
  }
}
