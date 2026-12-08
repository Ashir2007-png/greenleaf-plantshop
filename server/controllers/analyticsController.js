import * as analyticsService from "../services/analyticsService.js";

export async function getSalesAnalytics(req, res) {
  const result = await analyticsService.getSalesAnalytics({
    range: req.query?.range,
    startDate: req.query?.startDate,
    endDate: req.query?.endDate,
  });
  return res.status(result.status).json(result.body);
}

export async function updateSalesTarget(req, res) {
  const result = await analyticsService.updateSalesTarget({
    monthlySalesTarget: req.body?.monthlySalesTarget,
  });
  return res.status(result.status).json(result.body);
}

export async function exportSalesReport(req, res) {
  try {
    const range = String(req.query?.range || "this_month");
    const startDate = String(req.query?.startDate || "");
    const endDate = String(req.query?.endDate || "");
    const format = String(req.query?.format || "csv").toLowerCase();

    if (format === "pdf") {
      const { filename, buffer } = await analyticsService.generateSalesPdfBuffer({
        range,
        startDate,
        endDate,
      });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      return res.send(buffer);
    }

    const { filename, csvPayload } = await analyticsService.generateSalesCsvExport({
      range,
      startDate,
      endDate,
    });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    return res.send(csvPayload);
  } catch {
    return res.status(500).json({ message: "Could not export sales report" });
  }
}
