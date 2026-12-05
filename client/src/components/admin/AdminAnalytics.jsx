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
  { id: "custom", label: "Custom" },
];

const STATUS_DOT_COLORS = {
  Delivered: "#16a34a",
  Shipped: "#2563eb",
  "Out for Delivery": "#0891b2",
  Confirmed: "#47764d",
  Pending: "#d97706",
  Cancelled: "#dc2626",
  Returned: "#7c3aed",
};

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
      setNotice("Monthly sales target saved.");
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
  const totalCatRevenue = Math.max(
    1,
    ...(data?.topCategories || []).map((c) => c.netRevenue || 0)
  );

  return (
    <div className="gl-an-wrap">
      <div className="gl-an-topbar">
        <div className="gl-an-segmented" role="tablist" aria-label="Date range">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={range === opt.id}
              className={`gl-an-seg-btn ${range === opt.id ? "active" : ""}`}
              onClick={() => setRange(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="gl-an-topbar-right">
          {range === "custom" && (
            <div className="gl-an-date-range">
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

          <div className="gl-an-export-group">
            <button
              type="button"
              className="gl-an-btn"
              disabled={loading || Boolean(exporting)}
              onClick={() => handleExport("csv")}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              <span>{exporting === "csv" ? "Exporting..." : "Excel (CSV)"}</span>
            </button>
            <button
              type="button"
              className="gl-an-btn primary"
              disabled={loading || Boolean(exporting)}
              onClick={() => handleExport("pdf")}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="16" y1="13" x2="8" y2="13" />
                <line x1="16" y1="17" x2="8" y2="17" />
              </svg>
              <span>{exporting === "pdf" ? "Exporting..." : "PDF Report"}</span>
            </button>
          </div>
        </div>
      </div>

      {data?.meta && (
        <div className="gl-an-meta-bar">
          <span className="gl-an-period-chip">
            {data.meta.startDate} &rarr; {data.meta.endDate}
          </span>
          <span className="gl-an-meta-text">
            Order Date (IST) &middot; Excludes Pending, Failed &amp; Cancelled &middot; Deducts Discounts &amp; Returns
          </span>
        </div>
      )}

      {error && (
        <div className="gl-an-banner error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError("")}>&times;</button>
        </div>
      )}

      {notice && (
        <div className="gl-an-banner success" role="status">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")}>&times;</button>
        </div>
      )}

      {loading && !data ? (
        <div className="gl-an-skeleton-grid">
          <div className="gl-an-skeleton" />
          <div className="gl-an-skeleton" />
          <div className="gl-an-skeleton" />
          <div className="gl-an-skeleton" />
        </div>
      ) : data ? (
        <>
          <div className="gl-an-hero-kpis">
            <article className="gl-an-kpi-card">
              <div className="gl-an-kpi-top">
                <span>Gross Sales</span>
                <span className="gl-an-kpi-tag">Pre-discount</span>
              </div>
              <div className="gl-an-kpi-value">{formatINR(ov.grossSales || 0)}</div>
              <div className="gl-an-kpi-sub">Total item value before deductions</div>
            </article>

            <article className="gl-an-kpi-card primary">
              <div className="gl-an-kpi-top">
                <span>Net Sales (Excl. Tax)</span>
                <span className="gl-an-kpi-tag green">Recognized</span>
              </div>
              <div className="gl-an-kpi-value">{formatINR(ov.netSales || 0)}</div>
              <div className="gl-an-kpi-sub">
                -{formatINR(ov.totalDiscount || 0)} discount &middot; -{formatINR(ov.totalRefunded || 0)} refund
              </div>
            </article>

            <article className="gl-an-kpi-card">
              <div className="gl-an-kpi-top">
                <span>Net Profit</span>
                <span className="gl-an-kpi-tag">{ov.profitMarginPct || 0}% margin</span>
              </div>
              <div className="gl-an-kpi-value">{formatINR(ov.netProfit || 0)}</div>
              <div className="gl-an-kpi-sub">After estimated product COGS</div>
            </article>

            <article className="gl-an-kpi-card">
              <div className="gl-an-kpi-top">
                <span>Orders &amp; AOV</span>
                <span className="gl-an-kpi-tag">{ov.productsSold || 0} qty</span>
              </div>
              <div className="gl-an-kpi-value">{ov.totalOrders || 0} orders</div>
              <div className="gl-an-kpi-sub">Avg {formatINR(ov.avgOrderValue || 0)} / order</div>
            </article>
          </div>

          <div className="gl-an-mini-strip">
            <div className="gl-an-mini-item">
              <span>GST Liability</span>
              <strong>{formatINR(ov.taxLiability || 0)}</strong>
            </div>
            <div className="gl-an-mini-item">
              <span>Shipping Collected</span>
              <strong>{formatINR(ov.shippingCollected || 0)}</strong>
            </div>
            <div className="gl-an-mini-item">
              <span>Returned Orders</span>
              <strong>{ov.returnedOrdersCount || 0}</strong>
            </div>
            <div className="gl-an-mini-item">
              <span>Repeat Customers</span>
              <strong>{cust.repeatCustomers || 0} / {cust.uniqueCustomers || 0}</strong>
            </div>
            <div className="gl-an-mini-item">
              <span>Peak Hour (IST)</span>
              <strong>{hi.peakSalesTime || "—"}</strong>
            </div>
          </div>

          <div className="gl-an-grid-2">
            <section className="gl-an-panel">
              <div className="gl-an-panel-head">
                <div>
                  <h3>Monthly Target &amp; Comparison</h3>
                  <p>Current month vs previous month performance</p>
                </div>
                <span className={`gl-an-growth ${(mc.revenueGrowthPct || 0) >= 0 ? "up" : "down"}`}>
                  {(mc.revenueGrowthPct || 0) >= 0 ? "▲ +" : "▼ "}
                  {mc.revenueGrowthPct || 0}%
                </span>
              </div>

              <div className="gl-an-compare-pair">
                <div className="gl-an-compare-box">
                  <span>This Month</span>
                  <strong>{formatINR(mc.thisMonthNetSales || 0)}</strong>
                </div>
                <div className="gl-an-compare-box">
                  <span>Last Month</span>
                  <strong>{formatINR(mc.lastMonthNetSales || 0)}</strong>
                </div>
              </div>

              <div className="gl-an-progress-block">
                <div className="gl-an-progress-labels">
                  <span>Goal Achievement</span>
                  <strong>{mc.targetAchievementPct || 0}% of {formatINR(mc.monthlySalesTarget || 0)}</strong>
                </div>
                <div className="gl-an-progress-track">
                  <div
                    className="gl-an-progress-fill"
                    style={{ width: `${Math.min(100, mc.targetAchievementPct || 0)}%` }}
                  />
                </div>
              </div>

              <form className="gl-an-target-form" onSubmit={handleSaveTarget}>
                <input
                  type="number"
                  min="0"
                  step="100"
                  value={targetInput}
                  onChange={(e) => setTargetInput(e.target.value)}
                  aria-label="Monthly sales target"
                />
                <button type="submit" disabled={savingTarget}>
                  {savingTarget ? "Saving..." : "Update Target"}
                </button>
              </form>
            </section>

            <section className="gl-an-panel">
              <div className="gl-an-panel-head">
                <div>
                  <h3>Daily Sales Trend</h3>
                  <p>{data.meta.label} net sales by day</p>
                </div>
              </div>
              {data.dailySales?.length ? (
                <div className="gl-an-chart">
                  {data.dailySales.slice(-12).map((d) => (
                    <div
                      key={d.date}
                      className="gl-an-bar-col"
                      title={`${d.date}: ${formatINR(d.netSales)} (${d.orders} orders)`}
                    >
                      <span className="gl-an-bar-val">
                        {d.netSales >= 1000 ? `${(d.netSales / 1000).toFixed(1)}k` : Math.round(d.netSales)}
                      </span>
                      <div className="gl-an-bar-track">
                        <div
                          className="gl-an-bar-fill"
                          style={{ height: `${Math.max(8, (d.netSales / dailyMax) * 100)}%` }}
                        />
                      </div>
                      <span className="gl-an-bar-lbl">{d.date.slice(5)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="gl-an-empty-chart">No recognized sales in this period yet.</div>
              )}
            </section>
          </div>

          <div className="gl-an-grid-2">
            <section className="gl-an-panel">
              <div className="gl-an-panel-head">
                <div>
                  <h3>Top Selling Products</h3>
                  <p>Net quantity &amp; revenue after returns</p>
                </div>
              </div>
              {data.topProducts?.length ? (
                <div className="gl-an-table-wrap">
                  <table className="gl-an-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Product</th>
                        <th>Sold</th>
                        <th>Net Revenue</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.topProducts.map((p, idx) => (
                        <tr key={p.productId}>
                          <td><span className="gl-an-rank">{idx + 1}</span></td>
                          <td className="gl-an-td-name">{p.name}</td>
                          <td>{p.quantitySold}</td>
                          <td><strong>{formatINR(p.netRevenue)}</strong></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="gl-an-empty-chart">No product sales recorded in this range.</div>
              )}
            </section>

            <section className="gl-an-panel">
              <div className="gl-an-panel-head">
                <div>
                  <h3>Category Share &amp; Monthly Trend</h3>
                  <p>Revenue contribution by botanical category</p>
                </div>
              </div>
              {data.topCategories?.length ? (
                <div className="gl-an-cat-bars">
                  {data.topCategories.map((c) => (
                    <div key={c.categoryId} className="gl-an-cat-row">
                      <div className="gl-an-cat-info">
                        <span>{c.name}</span>
                        <strong>{formatINR(c.netRevenue)} ({c.quantitySold} sold)</strong>
                      </div>
                      <div className="gl-an-cat-track">
                        <div
                          className="gl-an-cat-fill"
                          style={{ width: `${Math.max(5, (c.netRevenue / totalCatRevenue) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="gl-an-empty-chart">No category sales in selected range.</div>
              )}

              {data.monthlySeries?.length > 0 && (
                <div className="gl-an-monthly-mini">
                  <div className="gl-an-mini-title">Year-to-Date Monthly Sales</div>
                  <div className="gl-an-chart compact">
                    {data.monthlySeries.map((m) => (
                      <div
                        key={m.month}
                        className="gl-an-bar-col"
                        title={`${m.month}: ${formatINR(m.netSales)} (${m.orders} orders)`}
                      >
                        <span className="gl-an-bar-val">
                          {m.netSales >= 1000 ? `${(m.netSales / 1000).toFixed(1)}k` : Math.round(m.netSales)}
                        </span>
                        <div className="gl-an-bar-track">
                          <div
                            className="gl-an-bar-fill alt"
                            style={{ height: `${Math.max(8, (m.netSales / monthlyMax) * 100)}%` }}
                          />
                        </div>
                        <span className="gl-an-bar-lbl">{m.month.slice(5)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>

          <div className="gl-an-grid-3">
            <section className="gl-an-panel">
              <div className="gl-an-panel-head">
                <h3>Order Statuses</h3>
              </div>
              <div className="gl-an-list">
                {Object.entries(data.statusBreakdown || {}).map(([st, info]) => (
                  <div key={st} className="gl-an-list-row">
                    <span className="gl-an-status-label">
                      <i style={{ background: STATUS_DOT_COLORS[st] || "#64748b" }} />
                      {st}
                    </span>
                    <strong>{info.count} &middot; {formatINR(info.amount)}</strong>
                  </div>
                ))}
              </div>
            </section>

            <section className="gl-an-panel">
              <div className="gl-an-panel-head">
                <h3>Payment &amp; Customers</h3>
              </div>
              <div className="gl-an-list">
                {Object.entries(data.paymentBreakdown || {}).map(([method, info]) => (
                  <div key={method} className="gl-an-list-row">
                    <span>{method.toUpperCase()}</span>
                    <strong>{info.count} &middot; {formatINR(info.netSales)}</strong>
                  </div>
                ))}
                <div className="gl-an-list-row">
                  <span>New Customers</span>
                  <strong>{cust.newCustomers || 0}</strong>
                </div>
                <div className="gl-an-list-row">
                  <span>Avg Customer LTV</span>
                  <strong>{formatINR(cust.avgCustomerLtv || 0)}</strong>
                </div>
              </div>
            </section>

            <section className="gl-an-panel">
              <div className="gl-an-panel-head">
                <h3>Inventory &amp; Coupons</h3>
              </div>
              <div className="gl-an-list">
                <div className="gl-an-list-row">
                  <span>Stock Retail Value</span>
                  <strong>{formatINR(inv.retailValue || 0)}</strong>
                </div>
                <div className="gl-an-list-row">
                  <span>Est. Inventory Cost</span>
                  <strong>{formatINR(inv.costValue || 0)}</strong>
                </div>
                <div className="gl-an-list-row">
                  <span>Low Stock (&le; 5)</span>
                  <strong className={inv.lowStockCount > 0 ? "gl-an-warn-text" : ""}>
                    {inv.lowStockCount || 0} items
                  </strong>
                </div>
              </div>
              {data.couponReport?.length > 0 && (
                <div className="gl-an-coupon-pills">
                  {data.couponReport.map((c) => (
                    <div key={c.code} className="gl-an-coupon-pill">
                      <strong>{c.code}</strong>
                      <span>{c.orders} uses &middot; {formatINR(c.netRevenue)}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}
