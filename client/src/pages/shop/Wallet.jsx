import { useState, useEffect, useCallback } from "react";
import Header from "../../components/common/Header.jsx";
import Modal from "../../components/common/Modal.jsx";
import { WALLET_API } from "../../config/api.js";
import { openRazorpayCheckout } from "../../utils/razorpayCheckout.js";
import "./Wallet.css";

export default function Wallet() {
  const [balance, setBalance] = useState(0);
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [showTopupModal, setShowTopupModal] = useState(false);
  const [topupAmount, setTopupAmount] = useState("");
  const [topupLoading, setTopupLoading] = useState(false);
  const [feedbackDialog, setFeedbackDialog] = useState(null);
  const [currentUser] = useState(() => {
    try {
      const stored =
        localStorage.getItem("greenleafUser") ||
        sessionStorage.getItem("greenleafUser");
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });

  const token =
    typeof window !== "undefined"
      ? localStorage.getItem("greenleafToken") ||
        sessionStorage.getItem("greenleafToken") ||
        localStorage.getItem("token") ||
        sessionStorage.getItem("token")
      : null;

  const loadWallet = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(WALLET_API, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setBalance(data.balance || 0);
        setTransactions(data.transactions || []);
      } else {
        setError(data.message || "Failed to load wallet");
      }
    } catch {
      setError("Network error while connecting to GreenLeaf Wallet");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) {
      window.location.href = "/login";
      return;
    }
    loadWallet();
  }, [token, loadWallet]);

  async function handleTopupSubmit(e) {
    e.preventDefault();
    const amount = Number(topupAmount);
    if (!amount || amount <= 0) return;
    setTopupLoading(true);

    try {
      const orderRes = await fetch(`${WALLET_API}/create-topup-order`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ amount }),
      });

      const orderData = await orderRes.json();

      if (orderRes.ok && orderData.orderId && orderData.keyId) {
        await openRazorpayCheckout({
          keyId: orderData.keyId,
          orderId: orderData.orderId,
          amount: orderData.amount,
          currency: orderData.currency || "INR",
          orderNumber: `TopUp-₹${amount}`,
          customer: {
            name: orderData.customer?.name || currentUser?.name || "",
            email: orderData.customer?.email || currentUser?.email || "",
            phone: orderData.customer?.phone || "",
          },
          onSuccess: async (rzpResponse) => {
            try {
              const verifyRes = await fetch(`${WALLET_API}/verify-topup`, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                  orderId: rzpResponse.razorpay_order_id,
                  paymentId: rzpResponse.razorpay_payment_id,
                  signature: rzpResponse.razorpay_signature,
                  amount,
                }),
              });

              const verifyData = await verifyRes.json();
              if (verifyRes.ok && verifyData.success) {
                setBalance(verifyData.balance);
                setTransactions(verifyData.transactions || []);
                setShowTopupModal(false);
                setTopupAmount("");
                setFeedbackDialog({
                  title: "Funds Added Successfully",
                  subtitle: `₹${amount.toFixed(2)} has been credited to your GreenLeaf Wallet via Razorpay!`,
                  type: "safe",
                });
              } else {
                setFeedbackDialog({
                  title: "Verification Failed",
                  subtitle: verifyData.message || "Payment verification failed with server",
                  type: "danger",
                });
              }
            } catch {
              setFeedbackDialog({
                title: "Network Error",
                subtitle: "Error verifying payment with server",
                type: "danger",
              });
            } finally {
              setTopupLoading(false);
            }
          },
          onFailure: (err) => {
            setTopupLoading(false);
            setFeedbackDialog({
              title: "Payment Not Completed",
              subtitle: err?.description || "Payment was cancelled or failed at Razorpay",
              type: "warning",
            });
          },
          onDismiss: () => {
            setTopupLoading(false);
          },
        });
        return;
      }

      const res = await fetch(`${WALLET_API}/topup`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ amount }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setBalance(data.balance);
        setTransactions(data.transactions || []);
        setShowTopupModal(false);
        setTopupAmount("");
        setFeedbackDialog({
          title: "Funds Added",
          subtitle: `₹${amount.toFixed(2)} credited to your wallet`,
          type: "safe",
        });
      } else {
        setFeedbackDialog({
          title: "Top-Up Failed",
          subtitle: data.message || "Top-up failed",
          type: "danger",
        });
      }
    } catch {
      setFeedbackDialog({
        title: "Network Error",
        subtitle: "Could not reach server during top-up",
        type: "danger",
      });
    } finally {
      setTopupLoading(false);
    }
  }

  const filteredTransactions = transactions.filter((t) => {
    if (filter === "credit") return t.type === "credit";
    if (filter === "debit") return t.type === "debit";
    return true;
  });

  return (
    <div className="gl-wallet-page">
      <Header activeNav="wallet" />

      <main className="gl-wallet-main">
        <nav className="gl-wallet-breadcrumb">
          <a href="/">Home</a>
          <span>/</span>
          <a href="/profile">Profile</a>
          <span>/</span>
          <span>GreenLeaf Wallet</span>
        </nav>

        <div className="gl-wallet-hero-grid">
          <div className="gl-wallet-card">
            <div className="gl-wallet-card-top">
              <div className="gl-wallet-chip-wrap">
                <div className="gl-wallet-chip-icon" />
                <span className="gl-wallet-brand-title">GreenLeaf Sanctuary</span>
              </div>
              <span className="gl-wallet-secure-badge">Instant Refunds & Checkout</span>
            </div>

            <div className="gl-wallet-card-middle">
              <div className="gl-wallet-balance-label">Available Balance</div>
              <div className="gl-wallet-balance-num">
                {loading ? "..." : `₹${balance.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`}
              </div>
            </div>

            <div className="gl-wallet-card-bottom">
              <span className="gl-wallet-card-holder">
                {currentUser?.name || "Sanctuary Member"}
              </span>
              <span>100% Botanical Guarantee</span>
            </div>
          </div>

          <div className="gl-wallet-action-box">
            <div>
              <div className="gl-wallet-action-title">Quick Wallet Top-Up</div>
              <p className="gl-wallet-action-desc">
                Add funds for instant 1-click plant checkout without external gateways or OTP delays.
              </p>
            </div>

            <button
              type="button"
              className="gl-wallet-topup-btn"
              onClick={() => setShowTopupModal(true)}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              Add Money to Wallet
            </button>

            <div className="gl-wallet-features-list">
              <div className="gl-wallet-feature-item">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path d="M20 6L9 17l-5-5" />
                </svg>
                <span>Automated instant return refunds</span>
              </div>
              <div className="gl-wallet-feature-item">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path d="M20 6L9 17l-5-5" />
                </svg>
                <span>Seamless checkout during flash sales</span>
              </div>
            </div>
          </div>
        </div>

        <div className="gl-wallet-section-header">
          <h2 className="gl-wallet-section-title">Wallet Ledger & History</h2>
          <div className="gl-wallet-filter-pills">
            <button
              type="button"
              className={`gl-wallet-filter-pill ${filter === "all" ? "active" : ""}`}
              onClick={() => setFilter("all")}
            >
              All ({transactions.length})
            </button>
            <button
              type="button"
              className={`gl-wallet-filter-pill ${filter === "credit" ? "active" : ""}`}
              onClick={() => setFilter("credit")}
            >
              Credits
            </button>
            <button
              type="button"
              className={`gl-wallet-filter-pill ${filter === "debit" ? "active" : ""}`}
              onClick={() => setFilter("debit")}
            >
              Debits
            </button>
          </div>
        </div>

        {error && <div style={{ color: "#dc2626", marginBottom: "16px" }}>{error}</div>}

        {filteredTransactions.length === 0 ? (
          <div className="gl-wallet-empty">
            <svg
              className="gl-wallet-empty-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            >
              <rect x="2" y="5" width="20" height="14" rx="2" />
              <line x1="2" y1="10" x2="22" y2="10" />
            </svg>
            <div className="gl-wallet-empty-title">No transactions found</div>
            <div className="gl-wallet-empty-desc">
              Any refund credits or wallet checkout debits will appear here in real time.
            </div>
          </div>
        ) : (
          <div className="gl-wallet-tx-table">
            {filteredTransactions.map((tx, idx) => (
              <div key={tx._id || idx} className="gl-wallet-tx-item">
                <div className="gl-wallet-tx-left">
                  <div className={`gl-wallet-tx-icon-wrap ${tx.type}`}>
                    {tx.type === "credit" ? (
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <line x1="12" y1="19" x2="12" y2="5" />
                        <polyline points="5 12 12 19 19 12" />
                      </svg>
                    ) : (
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <line x1="12" y1="5" x2="12" y2="19" />
                        <polyline points="5 12 12 5 19 12" />
                      </svg>
                    )}
                  </div>
                  <div className="gl-wallet-tx-info">
                    <span className="gl-wallet-tx-desc">{tx.description || (tx.type === "credit" ? "Credited to Wallet" : "Order Payment")}</span>
                    <span className="gl-wallet-tx-meta">
                      {new Date(tx.createdAt).toLocaleDateString("en-IN", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                      {tx.source ? ` • ${tx.source.replace("_", " ")}` : ""}
                    </span>
                  </div>
                </div>

                <div className="gl-wallet-tx-right">
                  <span className={`gl-wallet-tx-amount ${tx.type}`}>
                    {tx.type === "credit" ? "+" : "-"}₹{tx.amount.toFixed(2)}
                  </span>
                  <span className="gl-wallet-tx-status">Completed</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {showTopupModal && (
        <div className="gl-wallet-modal-overlay" onClick={() => setShowTopupModal(false)}>
          <div className="gl-wallet-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="gl-wallet-modal-top">
              <h3 className="gl-wallet-modal-title">Top Up Wallet</h3>
              <button
                type="button"
                className="gl-wallet-modal-close"
                onClick={() => setShowTopupModal(false)}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleTopupSubmit}>
              <div className="gl-wallet-quick-amounts">
                {[500, 1000, 2000, 5000].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    className="gl-wallet-quick-btn"
                    onClick={() => setTopupAmount(String(amt))}
                  >
                    +₹{amt}
                  </button>
                ))}
              </div>

              <div className="gl-wallet-input-group">
                <label className="gl-wallet-input-label">Enter Amount</label>
                <div className="gl-wallet-input-wrap">
                  <span className="gl-wallet-input-prefix">₹</span>
                  <input
                    type="number"
                    min="1"
                    max="50000"
                    placeholder="500"
                    className="gl-wallet-input"
                    value={topupAmount}
                    onChange={(e) => setTopupAmount(e.target.value)}
                    required
                    autoFocus
                  />
                </div>
              </div>

              <button
                type="submit"
                className="gl-wallet-submit-btn"
                disabled={topupLoading || !Number(topupAmount)}
              >
                {topupLoading ? "Opening Razorpay..." : `Pay ₹${Number(topupAmount || 0).toLocaleString("en-IN")} via Razorpay`}
              </button>

              <div style={{ textAlign: "center", fontSize: "0.78rem", color: "#6b7280", marginTop: "12px", display: "flex", alignItems: "center", justifyContent: "center", gap: "6px" }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2d6a4f" strokeWidth="2.2">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
                <span>Encrypted 256-bit Razorpay Checkout (UPI, GPay, Cards)</span>
              </div>
            </form>
          </div>
        </div>
      )}

      <Modal
        isOpen={Boolean(feedbackDialog)}
        onClose={() => setFeedbackDialog(null)}
        title={feedbackDialog?.title}
        subtitle={feedbackDialog?.subtitle}
        type={feedbackDialog?.type || "info"}
        cancelText="Okay"
      />
    </div>
  );
}
