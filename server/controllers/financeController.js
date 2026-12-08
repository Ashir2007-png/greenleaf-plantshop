import * as financeService from "../services/financeService.js";

export async function listFinanceRecords(req, res) {
  const { status, body } = await financeService.listFinanceRecords({
    month: req.query.month,
    page: req.query.page,
  });
  return res.status(status).json(body);
}

export async function addExpense(req, res) {
  const { category, occurredOn, amount, reference, description } = req.body ?? {};
  const { status, body } = await financeService.addExpense({
    category, occurredOn, amount, reference, description, adminId: req.user._id,
  });
  return res.status(status).json(body);
}

export async function voidExpense(req, res) {
  const { status, body } = await financeService.voidExpense({
    id: req.params.id, reason: req.body?.reason, adminId: req.user._id,
  });
  return res.status(status).json(body);
}

export async function reconcileFinanceCoverage(req, res) {
  const { startDate, endDate, reviewed } = req.body ?? {};
  const { status, body } = await financeService.reconcileFinanceCoverage({
    startDate, endDate, reviewed, adminId: req.user._id,
  });
  return res.status(status).json(body);
}

export async function findHistoricalOrder(req, res) {
  const { status, body } = await financeService.findHistoricalOrder({ number: req.query.number });
  return res.status(status).json(body);
}

export async function saveHistoricalCost(req, res) {
  const { amount, reference } = req.body ?? {};
  const { status, body } = await financeService.saveHistoricalCost({
    id: req.params.id, itemIndex: req.params.itemIndex, amount, reference, adminId: req.user._id,
  });
  return res.status(status).json(body);
}
