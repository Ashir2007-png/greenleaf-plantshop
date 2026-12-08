import * as adminUserService from "../services/adminUserService.js";
import * as adminDashboardService from "../services/adminDashboardService.js";

export async function getDashboardSummary(_req, res) {
  const result = await adminDashboardService.getDashboardSummary();
  return res.status(result.status).json(result.body);
}

export async function listUsers(req, res) {
  const result = await adminUserService.listUsers({
    page: req.query?.page,
    limit: req.query?.limit,
    search: req.query?.search,
    status: req.query?.status,
  });
  return res.status(result.status).json(result.body);
}

export async function changeBlockStatus(req, res) {
  const result = await adminUserService.changeBlockStatus({
    userId: req.params.userId,
    requestedIsBlocked: req.body?.isBlocked,
    actionPath: req.path || "",
  });
  return res.status(result.status).json(result.body);
}

export async function deleteUser(req, res) {
  const result = await adminUserService.deleteUser({
    userId: req.params.userId,
    actorId: req.user?._id,
  });
  return res.status(result.status).json(result.body);
}

export async function getUserFullDetails(req, res) {
  const result = await adminUserService.getUserFullDetails({
    userId: req.params.userId,
  });
  return res.status(result.status).json(result.body);
}
