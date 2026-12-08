import * as adminOrderNotificationService from "../services/adminOrderNotificationService.js";

export async function getAdminOrderNotifications(req, res) {
  const result = await adminOrderNotificationService.getAdminOrderNotifications({
    userId: req.user._id,
  });
  return res.status(result.status).json(result.body);
}

export async function markAdminOrderNotificationsRead(req, res) {
  const result = await adminOrderNotificationService.markAdminOrderNotificationsRead({
    userId: req.user._id,
    ids: req.body?.ids,
  });
  return res.status(result.status).json(result.body);
}
