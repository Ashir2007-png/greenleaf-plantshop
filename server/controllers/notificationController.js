import * as notificationService from "../services/notificationService.js";

export async function getMyNotifications(req, res) {
  const result = await notificationService.getMyNotifications({
    userId: req.user._id,
    limit: req.query?.limit,
  });
  return res.status(result.status).json(result.body);
}

export async function markNotificationRead(req, res) {
  const result = await notificationService.markNotificationRead({
    userId: req.user._id,
    id: req.params.id,
  });
  return res.status(result.status).json(result.body);
}

export async function markAllNotificationsRead(req, res) {
  const result = await notificationService.markAllNotificationsRead({
    userId: req.user._id,
  });
  return res.status(result.status).json(result.body);
}
