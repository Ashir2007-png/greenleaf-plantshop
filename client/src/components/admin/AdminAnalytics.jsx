import { useCallback, useEffect, useState } from "react";
import { ADMIN_ANALYTICS_API } from "../../config/api.js";
import { formatINR } from "../../utils/orders.js";
import "./AdminAnalytics.css";

const RANGE_OPTIONS = [
  { id: "today", label: "Today" },
  { id: "last_7_days", label: "Last 7 Days" },
  { id: "this_month", label: "This Month" },
  { id: "last_month", label: "Last Month" },
  { id: "this_year", label: "This Year" },
  { id: "custom", label: "Custom Range" },
];

export default function AdminAnalytics({ token, refreshKey = 0 }) {
  const [range, setRange] = useState("this_month");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [targetInput, setTargetInput] = useState("");
  const [savingTarget, setSavingTarget] = useState(false);
  const [exporting, setExporting] = useState("");
  const [notice, setNotice] = useState("");

  const fetchAnalytics = useCallback(async () => {
    if (!token) return;
    if (range === "custom" && (!startDate || !endDate)) return;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ range });
      if (range === "custom") {
        params.set("startDate", startDate);
        params.set("endDate", endDate);
      }
      const res = await fetch(`${ADMIN_ANALYTICS_API}?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload.message || "Could not load sales analytics");
      }
      setData(payload);
      setTargetInput(String(payload.monthlyComparison?.monthlySalesTarget ?? 100000));
    } catch (err) {
      setError(err.message || "Failed to load sales analytics");
    } finally {
      setLoading(false);
    }
  }, [token, range, startDate, endDate, refreshKey]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  const handleSaveTarget = async (e) => {
    e.preventDefault();
    if (!token) return;
    const num = Number(targetInput);
    if (!Number.isFinite(num) || num < 0) {
      setError("Please enter a valid monthly target amount.");
      return;
    }
    setSavingTarget(true);
    setNotice("");
    try {
      const res = await fetch(`${ADMIN_ANALYTICS_API}/target`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ monthlySalesTarget: num }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.message || "Could not save target");
      setNotice("Monthly sales target updated.");
      await fetchAnalytics();
    } catch (err) {
      setError(err.message || "Failed to save target");
    } finally {
      setSavingTarget(false);
    }
  };

  const handleExport = async (format) => {
    if (!token) return;
    setExporting(format);
    setError("");
    try {
      const params = new URLSearchParams({ range, format });
      if (range === "custom" && startDate && endDate) {
        params.set("startDate", startDate);
        params.set("endDate", endDate);
      }
      const res = await fetch(`${ADMIN_ANALYTICS_API}/export?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `greenleaf-sales-${data?.meta?.startDate || range}.${format === "pdf" ? "pdf" : "csv"}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || "Could not export report");
    } finally {
      setExporting("");
    }
  };

  const ov = data?.overview || {};
  const mc = data?.monthlyComparison || {};
  const hi = data?.highlights || {};
  const cust = data?.customers || {};
  const inv = data?.inventory || {};
  const dailyMax = Math.max(1, ...(data?.dailySales || []).map((d) => d.netSales || 0));
  const monthlyMax = Math.max(1, ...(data?.monthlySeries || []).map((m) => m.netSales || 0));

  return (
    <div className="gl-analytics-page">
      <div className="gl-analytics-toolbar">
        <div className="gl-analytics-range-pills">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`gl-analytics-pill ${range === opt.id ? "active" : ""}`}
              onClick={() => setRange(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {range === "custom" && (
          <div className="gl-analytics-custom-dates">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              aria-label="Start date"
            />
            <span>to</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              aria-label="End date"
            />
          </div>
        )}

        <div className="gl-analytics-exports">
          <button
            type="button"
            className="gl-analytics-export-btn"
            disabled={loading || Boolean(exporting)}
            onClick={() => handleExport("csv")}
          >
            {exporting === "csv" ? "Exporting..." : "Export Excel (CSV)"}
          </button>
          <button
            type="button"
            className="gl-analytics-export-btn primary"
            disabled={loading || Boolean(exporting)}
            onClick={() => handleExport("pdf")}
          >
            {exporting === "pdf" ? "Exporting..." : "Export PDF"}
          </button>
        </div>
      </div>

      {data?.meta?.basisNote && (
        <div className="gl-analytics-basis-note">
          <strong>Accounting Rule ({data.meta.startDate} to {data.meta.endDate}):</strong>{" "}
          {data.meta.basisNote} {data.meta.costNote}
        </div>
      )}

      {error && (
        <div className="gl-analytics-alert error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError("")}>&times;</button>
        </div>
      )}

      {notice && (
        <div className="gl-analytics-alert success" role="status">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")}>&times;</button>
        </div>
      )}

      {loading && !data ? (
        <div className="gl-analytics-loading">Computing sales analytics...</div>
      ) : data ? (
        <>
          <div className="gl-analytics-kpi-grid">
            <div className="gl-analytics-kpi">
              <span>Gross Sales</span>
              <strong>{formatINR(ov.grossSales || 0)}</strong>
              <small>Before discounts &amp; refunds</small>
            </div>
            <div className="gl-analytics-kpi highlight">
              <span>Net Sales (Excl. Tax)</span>
              <strong>{formatINR(ov.netSales || 0)}</strong>
              <small>Discounts: -{formatINR(ov.totalDiscount || 0)} | Refunds: -{formatINR(ov.totalRefunded || 0)}</small>
            </div>
            <div className="gl-analytics-kpi profit">
              <span>Net Profit</span>
              <strong>{formatINR(ov.netProfit || 0)}</strong>
              <small>Margin: {ov.profitMarginPct || 0}%</small>
            </div>
            <div className="gl-analytics-kpi">
              <span>Recognized Orders</span>
              <strong>{ov.totalOrders || 0}</strong>
              <small>AOV: {formatINR(ov.avgOrderValue || 0)}</small>
            </div>
            <div className="gl-analytics-kpi">
              <span>Products Sold</span>
              <strong>{ov.productsSold || 0}</strong>
              <small>Returned Orders: {ov.returnedOrdersCount || 0}</small>
            </div>
            <div className="gl-analytics-kpi">
              <span>Tax Liability (GST)</span>
              <strong>{formatINR(ov.taxLiability || 0)}</strong>
              <small>Shipping Collected: {formatINR(ov.shippingCollected || 0)}</small>
            </div>
          </div>

          <div className="gl-analytics-two-col">
            <section className="gl-analytics-card">
              <div className="gl-analytics-card-head">
                <h3>Monthly Comparison &amp; Target</h3>
                <span className={`gl-growth-badge ${(mc.revenueGrowthPct || 0) >= 0 ? "up" : "down"}`}>
                  {(mc.revenueGrowthPct || 0) >= 0 ? "+" : ""}
                  {mc.revenueGrowthPct || 0}% vs Last Month
                </span>
              </div>
              <div className="gl-target-stats">
                <div>
                  <span>This Month Net Sales</span>
                  <strong>{formatINR(mc.thisMonthNetSales || 0)}</strong>
                </div>
                <div>
                  <span>Last Month Net Sales</span>
                  <strong>{formatINR(mc.lastMonthNetSales || 0)}</strong>
                </div>
              </div>
              <div className="gl-target-bar-wrap">
                <div className="gl-target-bar-track">
                  <div
                    className="gl-target-bar-fill"
                    style={{ width: `${Math.min(100, mc.targetAchievementPct || 0)}%` }}
                  />
                </div>
                <span>{mc.targetAchievementPct || 0}% of {formatINR(mc.monthlySalesTarget || 0)} target</span>
              </div>
              <form className="gl-target-form" onSubmit={handleSaveTarget}>
                <input
                  type="number"
                  min="0"
                  step="100"
                  value={targetInput}
                  onChange={(e) => setTargetInput(e.target.value)}
                  aria-label="Monthly sales target"
                />
                <button type="submit" disabled={savingTarget}>
                  {savingTarget ? "Saving..." : "Save Target"}
                </button>
              </form>
            </section>

            <section className="gl-analytics-card">
              <h3>Customer &amp; Peak Time Insights</h3>
              <div className="gl-insights-grid">
                <div>
                  <span>Unique Customers</span>
                  <strong>{cust.uniqueCustomers || 0}</strong>
                </div>
                <div>
                  <span>New Customers</span>
                  <strong>{cust.newCustomers || 0}</strong>
                </div>
                <div>
                  <span>Repeat Customers</span>
                  <strong>{cust.repeatCustomers || 0}</strong>
                </div>
                <div>
                  <span>Avg Customer LTV</span>
                  <strong>{formatINR(cust.avgCustomerLtv || 0)}</strong>
                </div>
              </div>
              <div className="gl-highlights-strip">
                <div><strong>Peak Sales Time:</strong> {hi.peakSalesTime}</div>
                <div><strong>Best Product:</strong> {hi.bestSellingProduct ? `${hi.bestSellingProduct.name} (${hi.bestSellingProduct.quantitySold} sold)` : "—"}</div>
                <div><strong>Lowest Product:</strong> {hi.lowestSellingProduct ? `${hi.lowestSellingProduct.name} (${hi.lowestSellingProduct.quantitySold} sold)` : "—"}</div>
                <div><strong>Best Category:</strong> {hi.bestSellingCategory ? `${hi.bestSellingCategory.name} (${formatINR(hi.bestSellingCategory.netRevenue)})` : "—"}</div>
              </div>
            </section>
          </div>

          <div className="gl-analytics-two-col">
            <section className="gl-analytics-card">
              <h3>Daily Sales ({data.meta.label})</h3>
              {data.dailySales?.length ? (
                <div className="gl-bar-chart">
                  {data.dailySales.slice(-14).map((d) => (
                    <div key={d.date} className="gl-bar-col" title={`${d.date}: ${formatINR(d.netSales)} (${d.orders} orders)`}>
                      <span className="gl-bar-val">{d.netSales >= 1000 ? `${(d.netSales / 1000).toFixed(1)}k` : d.netSales}</span>
                      <div className="gl-bar-track">
                        <div className="gl-bar-fill" style={{ height: `${Math.max(6, (d.netSales / dailyMax) * 100)}%` }} />
                      </div>
                      <span className="gl-bar-label">{d.date.slice(5)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="gl-analytics-empty">No recognized sales in this period.</p>
              )}
            </section>

            <section className="gl-analytics-card">
              <h3>Monthly Sales Trend</h3>
              {data.monthlySeries?.length ? (
                <div className="gl-bar-chart">
                  {data.monthlySeries.map((m) => (
                    <div key={m.month} className="gl-bar-col" title={`${m.month}: ${formatINR(m.netSales)} (${m.orders} orders)`}>
                      <span className="gl-bar-val">{m.netSales >= 1000 ? `${(m.netSales / 1000).toFixed(1)}k` : m.netSales}</span>
                      <div className="gl-bar-track">
                        <div className="gl-bar-fill monthly" style={{ height: `${Math.max(6, (m.netSales / monthlyMax) * 100)}%` }} />
                      </div>
                      <span className="gl-bar-label">{m.month.slice(5)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="gl-analytics-empty">No monthly sales recorded yet.</p>
              )}
            </section>
          </div>

          <div className="gl-analytics-two-col">
            <section className="gl-analytics-card">
              <h3>Order Status Breakdown</h3>
              <div className="gl-kv-list">
                {Object.entries(data.statusBreakdown || {}).map(([st, info]) => (
                  <div key={st} className="gl-kv-row">
                    <span>{st}</span>
                    <strong>{info.count} orders ({formatINR(info.amount)})</strong>
                  </div>
                ))}
              </div>
            </section>

            <section className="gl-analytics-card">
              <h3>Payment Method Report</h3>
              <div className="gl-kv-list">
                {Object.entries(data.paymentBreakdown || {}).map(([method, info]) => (
                  <div key={method} className="gl-kv-row">
                    <span>{method.toUpperCase()}</span>
                    <strong>{info.count} orders — {formatINR(info.netSales)}</strong>
                  </div>
                ))}
              </div>
              <h4 className="gl-subhead">Inventory Valuation &amp; Low Stock</h4>
              <div className="gl-kv-list">
                <div className="gl-kv-row">
                  <span>Stock Units / Retail Value</span>
                  <strong>{inv.totalUnits || 0} units — {formatINR(inv.retailValue || 0)}</strong>
                </div>
                <div className="gl-kv-row">
                  <span>Estimated Inventory Cost</span>
                  <strong>{formatINR(inv.costValue || 0)}</strong>
                </div>
                <div className="gl-kv-row">
                  <span>Low Stock Items (&le; 5)</span>
                  <strong style={{ color: inv.lowStockCount > 0 ? "#b91c1c" : "#166534" }}>
                    {inv.lowStockCount || 0} products
                  </strong>
                </div>
              </div>
            </section>
          </div>

          <div className="gl-analytics-two-col">
            <section className="gl-analytics-card">
              <h3>Top Selling Products</h3>
              {data.topProducts?.length ? (
                <table className="gl-analytics-table">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Qty Sold</th>
                      <th>Returned</th>
                      <th>Net Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.topProducts.map((p) => (
                      <tr key={p.productId}>
                        <td>{p.name}</td>
                        <td>{p.quantitySold}</td>
                        <td>{p.returnedQty}</td>
                        <td>{formatINR(p.netRevenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="gl-analytics-empty">No product sales in selected range.</p>
              )}
            </section>

            <section className="gl-analytics-card">
              <h3>Top Categories &amp; Coupons</h3>
              {data.topCategories?.length ? (
                <table className="gl-analytics-table">
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th>Qty Sold</th>
                      <th>Net Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.topCategories.map((c) => (
                      <tr key={c.categoryId}>
                        <td>{c.name}</td>
                        <td>{c.quantitySold}</td>
                        <td>{formatINR(c.netRevenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="gl-analytics-empty">No category sales in selected range.</p>
              )}

              {data.couponReport?.length > 0 && (
                <>
                  <h4 className="gl-subhead">Coupon Performance</h4>
                  <table className="gl-analytics-table">
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Orders</th>
                        <th>Discount</th>
                        <th>Net Revenue</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.couponReport.map((c) => (
                        <tr key={c.code}>
                          <td><strong>{c.code}</strong></td>
                          <td>{c.orders}</td>
                          <td>{formatINR(c.discountGiven)}</td>
                          <td>{formatINR(c.netRevenue)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </section>
          </div>

          {inv.lowStockProducts?.length > 0 && (
            <section className="gl-analytics-card">
              <h3>Low Stock Alerts (&le; 5 units)</h3>
              <div className="gl-low-stock-grid">
                {inv.lowStockProducts.map((p) => (
                  <div key={p._id} className="gl-low-stock-item">
                    <strong>{p.name}</strong>
                    <span>{p.category}</span>
                    <span className="gl-stock-warn">{p.stock === 0 ? "Out of stock" : `${p.stock} left`}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      ) : null}
    </div>
  );
}
