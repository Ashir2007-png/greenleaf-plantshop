import { useEffect, useState } from "react";
import { ADMIN_ANALYTICS_API } from "../../config/api.js";
import { formatINR, formatOrderDate } from "../../utils/orders.js";
import "./AdminAnalytics.css";

const RANGE_OPTIONS = [
  { id: "today", label: "Today" },
  { id: "last_7_days", label: "Last 7 Days" },
  { id: "this_month", label: "This Month" },
  { id: "last_month", label: "Last Month" },
  { id: "this_year", label: "This Year" },
  { id: "custom", label: "Custom Range" },
];

const STATUS_BAR_COLORS = {
  Pending: "#cbd5e1",
  Confirmed: "#bbf7d0",
  Shipped: "#86efac",
  "Out for Delivery": "#4ade80",
  Delivered: "#1b5e35",
  Cancelled: "#fca5a5",
  Returned: "#fda4af",
};

const DONUT_COLORS = ["#1b4d34", "#52b788", "#95d5b2", "#b7e4c7", "#d8f3dc"];

function DonutRing({ valuePct, size = 86, stroke = 9, color = "#1b5e35" }) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, Number(valuePct || 0)));
  const offset = circumference - (clamped / 100) * circumference;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="gl-an2-ring">
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="#e6efe8"
        strokeWidth={stroke}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        strokeLinecap="round"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  );
}

function AreaLineChart({ series }) {
  if (!series.length) {
    return <div className="gl-an2-empty">No recognized sales in this period yet.</div>;
  }
  const width = 520;
  const height = 180;
  const padL = 56;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const maxVal = Math.max(100, ...series.map((s) => s.value || 0));

  const points = series.map((s, idx) => {
    const x = series.length === 1 ? padL + innerW / 2 : padL + (idx / (series.length - 1)) * innerW;
    const y = padT + innerH - ((s.value || 0) / maxVal) * innerH;
    return { x, y, ...s };
  });

  const linePath = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const areaPath = `${linePath} L${points[points.length - 1].x.toFixed(1)},${padT + innerH} L${points[0].x.toFixed(1)},${padT + innerH} Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="gl-an2-svg-wrap">
      <svg viewBox={`0 0 ${width} ${height}`} className="gl-an2-area-svg" role="img" aria-label="Sales trend">
        <defs>
          <linearGradient id="glAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2d6a4f" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#2d6a4f" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {ticks.map((t) => {
          const y = padT + innerH - t * innerH;
          const val = Math.round(maxVal * t);
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#eef3ef" strokeDasharray="3 3" />
              <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="10" fill="#64776a">
                {val >= 1000 ? `₹${(val / 1000).toFixed(0)}k` : `₹${val}`}
              </text>
            </g>
          );
        })}
        <path d={areaPath} fill="url(#glAreaGrad)" />
        <path d={linePath} fill="none" stroke="#1b5e35" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, idx) => (
          <g key={p.label + idx}>
            <circle cx={p.x} cy={p.y} r="4" fill="#ffffff" stroke="#1b5e35" strokeWidth="2.2">
              <title>{`${p.label}: ${formatINR(p.value)} (${p.orders} orders)`}</title>
            </circle>
            {(series.length <= 8 || idx % Math.ceil(series.length / 7) === 0 || idx === series.length - 1) && (
              <text x={p.x} y={height - 8} textAnchor="middle" fontSize="10" fill="#64776a">
                {p.label}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}

export default function AdminAnalytics({ token, refreshKey = 0 }) {
  const [range, setRange] = useState("this_month");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [trendMode, setTrendMode] = useState("monthly");
  const [productTab, setProductTab] = useState("best");
  const [showTargetEditor, setShowTargetEditor] = useState(false);

  const [report, setReport] = useState(null);
  const [reportRevision, setReportRevision] = useState(0);
  const [error, setError] = useState("");
  const [targetInput, setTargetInput] = useState("");
  const [savingTarget, setSavingTarget] = useState(false);
  const [exporting, setExporting] = useState("");
  const [notice, setNotice] = useState("");

  const params = new URLSearchParams(range === "custom" ? { range, startDate, endDate } : { range }).toString();
  const requestKey = `${params}:${refreshKey}:${reportRevision}`;
  const dateRangeReady = range !== "custom" || Boolean(startDate && endDate && startDate <= endDate);
  const data = report?.key === requestKey && report.token === token ? report.data : null;
  const reportError = report?.key === requestKey && report.token === token ? report.error : "";
  const loading = dateRangeReady && !data && !reportError;
  useEffect(() => {
    if (!token || !dateRangeReady) return;
    const controller = new AbortController();
    async function loadReport() {
      try {
        const res = await fetch(`${ADMIN_ANALYTICS_API}?${params}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = await res.json();
        if (!res.ok) throw new Error(payload.message || "Could not load sales analytics");
        if (!controller.signal.aborted) setReport({ key: requestKey, token, data: payload });
      } catch (err) {
        if (!controller.signal.aborted) {
          setReport({ key: requestKey, token, error: err.message || "Failed to load sales analytics" });
        }
      }
    }
    loadReport();
    return () => controller.abort();
  }, [dateRangeReady, params, requestKey, token]);

  const handleSaveTarget = async (e) => {
    e.preventDefault();
    if (!token) return;
    const num = Number(targetInput);
    if (!Number.isFinite(num) || num < 0) {
      setError("Enter a valid monthly target amount.");
      return;
    }
    setSavingTarget(true);
    setNotice("");
    try {
      const res = await fetch(`${ADMIN_ANALYTICS_API}/target`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ monthlySalesTarget: num }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.message || "Could not save target");
      setShowTargetEditor(false);
      setNotice("Monthly target updated.");
      setReportRevision((value) => value + 1);
    } catch (err) {
      setError(err.message || "Failed to save target");
    } finally {
      setSavingTarget(false);
    }
  };

  const handleExport = async (format) => {
    if (!token) return;
    setExporting(format);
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
  const cust = data?.customers || {};
  const inv = data?.inventory || {};
  const ret = data?.returnsSummary || {};
  const hi = data?.highlights || {};

  const trendSeries =
    trendMode === "daily"
      ? (data?.dailySales || []).map((d) => ({ label: d.date.slice(5), value: d.netSales, orders: d.orders }))
      : (data?.monthlySeries || []).map((m) => ({ label: m.month.slice(5), value: m.netSales, orders: m.orders }));

  const productList = productTab === "best" ? data?.topProducts || [] : data?.lowestProducts || [];

  const statusEntries = Object.entries(data?.statusBreakdown || {});
  const maxStatusCount = Math.max(1, ...statusEntries.map(([, v]) => v.count || 0));

  const payTotal = Math.max(
    1,
    Object.values(data?.paymentBreakdown || {}).reduce((s, v) => s + (v.netSales || 0), 0)
  );

  const custTotal = Math.max(1, (cust.newCustomers || 0) + (cust.repeatCustomers || 0));
  const newPct = Math.round(((cust.newCustomers || 0) / custTotal) * 1000) / 10;
  const repeatPct = Math.round((100 - newPct) * 10) / 10;

  const catTotal = Math.max(
    1,
    (data?.topCategories || []).reduce((s, c) => s + (c.netRevenue || 0), 0)
  );

  const hourBuckets = [8, 10, 12, 14, 16, 18, 20, 22].map((hr) => {
    const h = data?.hourHistogram || [];
    const count = (h[hr] || 0) + (h[hr + 1] || 0);
    const label = hr === 12 ? "12 PM" : hr > 12 ? `${hr - 12} PM` : `${hr} AM`;
    return { label, count };
  });
  const maxHourCount = Math.max(1, ...hourBuckets.map((b) => b.count));

  return (
    <div className="gl-an2-page">
      <div className="gl-an2-filterbar">
        <div className="gl-an2-pills">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`gl-an2-pill ${range === opt.id ? "active" : ""}`}
              onClick={() => setRange(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="gl-an2-filter-right">
          {range === "custom" ? (
            <div className="gl-an2-custom">
              <input type="date" aria-label="First report date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              <span>-</span>
              <input type="date" aria-label="Last report date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </div>
          ) : (
            data?.meta && (
              <span className="gl-an2-date-chip">
                {data.meta.startDate} &ndash; {data.meta.endDate}
              </span>
            )
          )}
          <span className="gl-an2-basis-chip">Based on: Order date (IST)</span>
          <button
            type="button"
            className="gl-an2-exp-btn"
            disabled={!data || Boolean(exporting)}
            onClick={() => handleExport("pdf")}
          >
            PDF
          </button>
          <button
            type="button"
            className="gl-an2-exp-btn green"
            disabled={!data || Boolean(exporting)}
            onClick={() => handleExport("csv")}
          >
            Excel
          </button>
        </div>
      </div>

      {error && (
        <div className="gl-an2-alert error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError("")}>&times;</button>
        </div>
      )}
      {reportError && <p className="gl-an2-alert error" role="alert">{reportError}</p>}
      {!dateRangeReady && <p className="gl-an2-footnote">Choose a start date and an end date for the report.</p>}
      {notice && (
        <div className="gl-an2-alert success" role="status">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")}>&times;</button>
        </div>
      )}

      {loading && !data ? (
        <div className="gl-an2-loading">Loading sales analytics...</div>
      ) : data ? (
        <>
          <div className="gl-an2-kpi-grid">
            <div className="gl-an2-kpi">
              <div className="gl-an2-kpi-icon">₹</div>
              <div>
                <span>Gross sales</span>
                <strong>{formatINR(ov.grossSales || 0)}</strong>
              </div>
            </div>
            <div className="gl-an2-kpi">
              <div className="gl-an2-kpi-icon">◈</div>
              <div>
                <span>Net sales</span>
                <div className="gl-an2-kpi-valrow">
                  <strong>{formatINR(ov.netSales || 0)}</strong>
                  <em className={`gl-an2-badge ${(mc.revenueGrowthPct || 0) >= 0 ? "up" : "down"}`}>
                    {(mc.revenueGrowthPct || 0) >= 0 ? "+" : ""}
                    {mc.revenueGrowthPct || 0}%
                  </em>
                </div>
              </div>
            </div>
            <div className="gl-an2-kpi">
              <div className="gl-an2-kpi-icon">↗</div>
              <div>
                <span>Estimated product profit</span>
                <div className="gl-an2-kpi-valrow">
                  <strong>{ov.estimatedProfit == null ? "Unavailable" : formatINR(ov.estimatedProfit)}</strong>
                  {ov.estimatedProfitMarginPct != null && <small>{ov.estimatedProfitMarginPct}% margin</small>}
                </div>
                <small title={ov.netProfitMissingData?.join(" ")}>
                  Actual net profit {ov.netProfit == null ? "unavailable" : formatINR(ov.netProfit)}
                </small>
              </div>
            </div>
            <div className="gl-an2-kpi">
              <div className="gl-an2-kpi-icon">☰</div>
              <div>
                <span>Orders</span>
                <strong>{ov.totalOrders || 0}</strong>
              </div>
            </div>
            <div className="gl-an2-kpi">
              <div className="gl-an2-kpi-icon">◫</div>
              <div>
                <span>Products sold</span>
                <strong>{ov.productsSold || 0}</strong>
              </div>
            </div>
            <div className="gl-an2-kpi">
              <div className="gl-an2-kpi-icon">◎</div>
              <div>
                <span>Average order</span>
                <strong>{formatINR(ov.avgOrderValue || 0)}</strong>
              </div>
            </div>
          </div>

          <div className="gl-an2-mint-strip">
            <div className="gl-an2-mint-item">
              <span>Discounts</span>
              <strong>{formatINR(ov.totalDiscount || 0)}</strong>
            </div>
            <div className="gl-an2-mint-item">
              <span>Product refunds</span>
              <strong>{formatINR(ov.productRefunds || 0)}</strong>
            </div>
            <div className="gl-an2-mint-item">
              <span>GST collected</span>
              <strong>{formatINR(ov.taxLiability || 0)}</strong>
            </div>
            <div className="gl-an2-mint-item">
              <span>Shipping collected</span>
              <strong>{formatINR(ov.shippingCollected || 0)}</strong>
            </div>
          </div>
          <p className="gl-an2-footnote">
            Gross Sales &minus; Discounts &minus; Product Refunds = Net Sales (excludes GST and shipping). Pending, failed and cancelled orders excluded.
          </p>

          <div className="gl-an2-trend-row">
            <section className="gl-an2-card">
              <div className="gl-an2-card-head">
                <h3>Sales trend</h3>
                <div className="gl-an2-mini-tabs">
                  <button
                    type="button"
                    className={trendMode === "daily" ? "active" : ""}
                    onClick={() => setTrendMode("daily")}
                  >
                    Daily
                  </button>
                  <button
                    type="button"
                    className={trendMode === "monthly" ? "active" : ""}
                    onClick={() => setTrendMode("monthly")}
                  >
                    Monthly
                  </button>
                </div>
              </div>
              <AreaLineChart series={trendSeries} />
            </section>

            <section className="gl-an2-card">
              <div className="gl-an2-card-head">
                <h3>Monthly performance</h3>
              </div>
              <div className="gl-an2-month-block">
                <span>This month</span>
                <strong>{formatINR(mc.thisMonthNetSales || 0)}</strong>
                <span>Last month</span>
                <div className="gl-an2-kpi-valrow">
                  <em>{formatINR(mc.lastMonthNetSales || 0)}</em>
                  <span className={`gl-an2-badge ${(mc.revenueGrowthPct || 0) >= 0 ? "up" : "down"}`}>
                    {(mc.revenueGrowthPct || 0) >= 0 ? "+" : ""}
                    {mc.revenueGrowthPct || 0}%
                  </span>
                </div>
              </div>
              <div className="gl-an2-target-box">
                <div className="gl-an2-ring-wrap">
                  <DonutRing valuePct={mc.targetAchievementPct || 0} size={82} stroke={9} />
                  <span className="gl-an2-ring-label">{mc.targetAchievementPct || 0}%</span>
                </div>
                <div className="gl-an2-target-info">
                  <strong>{formatINR(mc.thisMonthNetSales || 0)}</strong>
                  <span>of {formatINR(mc.monthlySalesTarget || 0)}</span>
                  <button
                    type="button"
                    className="gl-an2-edit-link"
                    onClick={() => {
                      if (!showTargetEditor) setTargetInput(String(mc.monthlySalesTarget ?? 100000));
                      setShowTargetEditor(!showTargetEditor);
                    }}
                  >
                    {showTargetEditor ? "Close" : "Edit target"}
                  </button>
                </div>
              </div>
              {showTargetEditor && (
                <form className="gl-an2-target-form" onSubmit={handleSaveTarget}>
                  <input
                    type="number"
                    min="0"
                    step="100"
                    value={targetInput}
                    onChange={(e) => setTargetInput(e.target.value)}
                  />
                  <button type="submit" disabled={savingTarget}>
                    {savingTarget ? "Saving..." : "Save"}
                  </button>
                </form>
              )}
            </section>
          </div>

          <div className="gl-an2-trend-row">
            <section className="gl-an2-card">
              <div className="gl-an2-card-head">
                <h3>Product performance</h3>
                <div className="gl-an2-mini-tabs">
                  <button
                    type="button"
                    className={productTab === "best" ? "active" : ""}
                    onClick={() => setProductTab("best")}
                  >
                    Best sellers
                  </button>
                  <button
                    type="button"
                    className={productTab === "lowest" ? "active" : ""}
                    onClick={() => setProductTab("lowest")}
                  >
                    Lowest sellers
                  </button>
                </div>
              </div>
              {productList.length ? (
                <table className="gl-an2-table">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Category</th>
                      <th>Qty</th>
                      <th>Net sales</th>
                    </tr>
                  </thead>
                  <tbody>
                    {productList.slice(0, 5).map((p) => (
                      <tr key={p.productId}>
                        <td>
                          <div className="gl-an2-prod-cell">
                            {p.image && <img src={p.image} alt={p.name} />}
                            <span>{p.name}</span>
                          </div>
                        </td>
                        <td>{p.categoryName || "—"}</td>
                        <td>{p.quantitySold}</td>
                        <td><strong>{formatINR(p.netRevenue)}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="gl-an2-empty">No product sales in selected range.</div>
              )}
            </section>

            <section className="gl-an2-card">
              <div className="gl-an2-card-head">
                <h3>Category sales</h3>
              </div>
              {data.topCategories?.length ? (
                <div className="gl-an2-cat-wrap">
                  <div className="gl-an2-cat-donut">
                    <svg viewBox="0 0 140 140" width="140" height="140">
                      {(() => {
                        let offsetAcc = 0;
                        const r = 52;
                        const c = 2 * Math.PI * r;
                        return data.topCategories.slice(0, 5).map((cat, idx) => {
                          const frac = (cat.netRevenue || 0) / catTotal;
                          const dash = frac * c;
                          const seg = (
                            <circle
                              key={cat.categoryId}
                              cx="70"
                              cy="70"
                              r={r}
                              fill="none"
                              stroke={DONUT_COLORS[idx % DONUT_COLORS.length]}
                              strokeWidth="22"
                              strokeDasharray={`${dash} ${c - dash}`}
                              strokeDashoffset={-offsetAcc}
                              transform="rotate(-90 70 70)"
                            />
                          );
                          offsetAcc += dash;
                          return seg;
                        });
                      })()}
                    </svg>
                    <div className="gl-an2-cat-center">
                      <strong>{formatINR(ov.netSales || 0)}</strong>
                      <span>Net sales</span>
                    </div>
                  </div>
                  <div className="gl-an2-cat-legend">
                    {data.topCategories.slice(0, 5).map((cat, idx) => {
                      const pct = Math.round(((cat.netRevenue || 0) / catTotal) * 100);
                      return (
                        <div key={cat.categoryId} className="gl-an2-cat-leg-row">
                          <span className="gl-an2-cat-dot" style={{ background: DONUT_COLORS[idx % DONUT_COLORS.length] }} />
                          <span className="gl-an2-cat-name">{cat.name}</span>
                          <strong>{pct}%</strong>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="gl-an2-empty">No category sales in selected range.</div>
              )}
            </section>
          </div>

          <div className="gl-an2-grid-3">
            <section className="gl-an2-card">
              <h3>Order status</h3>
              <div className="gl-an2-status-bars">
                {statusEntries.map(([st, info]) => (
                  <div key={st} className="gl-an2-status-row">
                    <span className="gl-an2-st-name">{st}</span>
                    <div className="gl-an2-st-track">
                      <div
                        className="gl-an2-st-fill"
                        style={{
                          width: `${info.count > 0 ? Math.max(8, (info.count / maxStatusCount) * 100) : 0}%`,
                          background: STATUS_BAR_COLORS[st] || "#94a3b8",
                        }}
                      />
                    </div>
                    <strong>{info.count}</strong>
                  </div>
                ))}
              </div>
            </section>

            <section className="gl-an2-card">
              <h3>Payment methods</h3>
              <div className="gl-an2-pay-list">
                {Object.entries(data.paymentBreakdown || {}).map(([method, info]) => (
                  <div key={method} className="gl-an2-pay-row">
                    <span>{method.toUpperCase()}</span>
                    <strong>{formatINR(info.netSales || 0)}</strong>
                  </div>
                ))}
              </div>
              <div className="gl-an2-split-bar">
                {Object.entries(data.paymentBreakdown || {}).map(([method, info], idx) => {
                  const pct = Math.round(((info.netSales || 0) / payTotal) * 1000) / 10;
                  if (pct <= 0) return null;
                  return (
                    <div
                      key={method}
                      style={{ width: `${pct}%`, background: DONUT_COLORS[idx % DONUT_COLORS.length] }}
                      title={`${method.toUpperCase()}: ${pct}%`}
                    >
                      {pct >= 12 ? `${pct}%` : ""}
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="gl-an2-card">
              <h3>Returns &amp; refunds</h3>
              <div className="gl-an2-pay-list">
                <div className="gl-an2-pay-row">
                  <span>Total refunded</span>
                  <strong>{formatINR(ov.totalRefunded || 0)}</strong>
                </div>
                <p style={{ margin: "0 0 4px", fontSize: "0.72rem", color: "#64776a" }}>
                  Includes refunded GST and shipping where applicable.
                </p>
                <div className="gl-an2-pay-row">
                  <span>Returned items</span>
                  <strong>{ret.returnedItemsCount || 0}</strong>
                </div>
                <div className="gl-an2-pay-row">
                  <span>Partial returns</span>
                  <strong>{ret.partialReturnsCount || 0}</strong>
                </div>
                <div className="gl-an2-pay-row">
                  <span>Pending requests</span>
                  <strong>{ret.refundRequestsCount || 0}</strong>
                </div>
              </div>
              {ret.recentRefunds?.length > 0 && (
                <div className="gl-an2-recent-refunds">
                  <small>Recent refunds</small>
                  {ret.recentRefunds.slice(0, 2).map((r) => (
                    <div key={r.orderId} className="gl-an2-refund-row">
                      <span>#{r.number.slice(-6)}</span>
                      <strong>{formatINR(r.amount)}</strong>
                      <em>{formatOrderDate(r.date)}</em>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <div className="gl-an2-grid-2">
            <section className="gl-an2-card">
              <h3>Coupon performance</h3>
              {data.couponReport?.length ? (
                <table className="gl-an2-table">
                  <thead>
                    <tr>
                      <th>Coupon</th>
                      <th>Orders</th>
                      <th>Discount</th>
                      <th>Sales</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.couponReport.map((c) => (
                      <tr key={c.code}>
                        <td><strong>{c.code}</strong></td>
                        <td>{c.orders}</td>
                        <td>{formatINR(c.discountGiven)}</td>
                        <td><strong>{formatINR(c.netRevenue)}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="gl-an2-empty">No coupon redemptions in this period.</div>
              )}
            </section>

            <section className="gl-an2-card">
              <h3>Customers</h3>
              <div className="gl-an2-pay-list">
                <div className="gl-an2-pay-row">
                  <span>New customers</span>
                  <strong>{cust.newCustomers || 0}</strong>
                </div>
                <div className="gl-an2-pay-row">
                  <span>Repeat customers</span>
                  <strong>{cust.repeatCustomers || 0}</strong>
                </div>
                <div className="gl-an2-pay-row">
                  <span>Average lifetime value</span>
                  <strong>{formatINR(cust.avgCustomerLtv || 0)}</strong>
                </div>
              </div>
              <div className="gl-an2-split-bar">
                <div style={{ width: `${Math.max(15, newPct)}%`, background: "#1b5e35" }}>
                  {newPct}% New
                </div>
                <div style={{ width: `${Math.max(15, repeatPct)}%`, background: "#d8eadc", color: "#173c2a" }}>
                  {repeatPct}% Repeat
                </div>
              </div>
            </section>
          </div>

          <div className="gl-an2-grid-2">
            <section className="gl-an2-card">
              <h3>Inventory health</h3>
              <div className="gl-an2-inv-boxes">
                <div className="gl-an2-inv-box">
                  <span>Inventory cost</span>
                  <strong>{inv.costValue == null ? "Unavailable" : formatINR(inv.costValue)}</strong>
                </div>
                <div className="gl-an2-inv-box">
                  <span>Retail value</span>
                  <strong>{formatINR(inv.retailValue || 0)}</strong>
                </div>
                <div className="gl-an2-inv-box warn">
                  <span>Low stock</span>
                  <strong>{inv.lowStockCount || 0} products</strong>
                </div>
              </div>
              {inv.lowStockProducts?.length > 0 && (
                <div className="gl-an2-low-list">
                  {inv.lowStockProducts.slice(0, 4).map((p) => (
                    <div key={p._id} className="gl-an2-low-row">
                      {p.image && <img src={p.image} alt={p.name} />}
                      <span><strong>{p.name}</strong> &middot; {p.stock} left</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="gl-an2-card">
              <div className="gl-an2-card-head">
                <div>
                  <h3>Peak sales time</h3>
                  <p>{hi.peakSalesTime || "Highest order activity · IST"}</p>
                </div>
              </div>
              <div className="gl-an2-peak-bars">
                {hourBuckets.map((b) => (
                  <div key={b.label} className="gl-an2-peak-col" title={`${b.label}: ${b.count} orders`}>
                    <div className="gl-an2-peak-track">
                      <div
                        className="gl-an2-peak-fill"
                        style={{ height: `${b.count > 0 ? Math.max(12, (b.count / maxHourCount) * 100) : 4}%` }}
                      />
                    </div>
                    <span>{b.label}</span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}
