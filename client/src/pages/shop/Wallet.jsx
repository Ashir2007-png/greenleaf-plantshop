import { useState, useEffect, useCallback, useRef } from "react";
import Header from "../../components/common/Header.jsx";
import Modal from "../../components/common/Modal.jsx";
import { WALLET_API } from "../../config/api.js";
import useOrderUpdates from "../../hooks/useOrderUpdates.js";
import { openRazorpayCheckout } from "../../utils/razorpayCheckout.js";
import {
  clearAuthStorage,
  getAuthToken,
  getStoredUser,
} from "../../utils/auth.js";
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
  const [currentUser] = useState(() => getStoredUser());
  const walletRequestRef = useRef(null);

  const token = typeof window !== "undefined" ? getAuthToken() : null;

  const loadWallet = useCallback(async ({ background = false } = {}) => {
    if (!token) return;
    walletRequestRef.current?.abort();
    const request = new AbortController();
    walletRequestRef.current = request;
    if (!background) {
      setLoading(true);
      setError("");
    }
    try {
      const res = await fetch(WALLET_API, {
        headers: { Authorization: `Bearer ${token}` },
        signal: request.signal,
      });
      if (request.signal.aborted) return;
      if (res.status === 401) {
        clearAuthStorage();
        window.location.replace("/login");
        return;
      }
      const data = await res.json();
      if (request.signal.aborted) return;
      if (res.ok && data.success) {
        setBalance(Math.round((Number(data.balance) || 0) * 100) / 100);
        setTransactions(data.transactions || []);
        setError("");
      } else {
        setError(data.message || "Failed to load wallet");
      }
    } catch {
      if (!request.signal.aborted) setError("Network error while connecting to GreenLeaf Wallet");
    } finally {
      if (walletRequestRef.current === request) {
        walletRequestRef.current = null;
        setLoading(false);
      }
    }
  }, [token]);

  useEffect(() => {
    if (!token) {
      window.location.href = "/login";
      return;
    }
    walletRequestRef.current?.abort();
    const request = new AbortController();
    walletRequestRef.current = request;
    async function initWallet() {
      try {
        const res = await fetch(WALLET_API, {
          headers: { Authorization: `Bearer ${token}` },
          signal: request.signal,
        });
        if (request.signal.aborted) return;
        if (res.status === 401) {
          clearAuthStorage();
          window.location.replace("/login");
          return;
        }
        const data = await res.json();
        if (request.signal.aborted) return;
        if (res.ok && data.success) {
          setBalance(Math.round((Number(data.balance) || 0) * 100) / 100);
          setTransactions(data.transactions || []);
          setError("");
        } else {
          setError(data.message || "Failed to load wallet");
        }
      } catch {
        if (!request.signal.aborted) setError("Network error while connecting to GreenLeaf Wallet");
      } finally {
        if (walletRequestRef.current === request) {
          walletRequestRef.current = null;
          setLoading(false);
        }
      }
    }
    initWallet();
    return () => {
      walletRequestRef.current?.abort();
      walletRequestRef.current = null;
    };
  }, [token]);

  useOrderUpdates(() => loadWallet({ background: true }));

  useEffect(() => {
    function handleWalletEvent(e) {
      const detail = e?.detail;
      if (detail && detail.balance !== undefined) {
        setBalance(Math.round((Number(detail.balance) || 0) * 100) / 100);
        if (Array.isArray(detail.transactions)) {
          walletRequestRef.current?.abort();
          walletRequestRef.current = null;
          setTransactions(detail.transactions);
          setLoading(false);
          setError("");
        } else {
          loadWallet();
        }
      } else {
        loadWallet();
      }
    }
    function handleStorageSync(e) {
      if (e.key === "greenleaf_wallet_sync") {
        loadWallet();
      }
    }
    window.addEventListener("greenleaf-wallet-updated", handleWalletEvent);
    window.addEventListener("storage", handleStorageSync);
    return () => {
      window.removeEventListener("greenleaf-wallet-updated", handleWalletEvent);
      window.removeEventListener("storage", handleStorageSync);
    };
  }, [loadWallet]);

  async function handleTopupSubmit(e) {
    e.preventDefault();
    const amount = Math.round(Number(topupAmount) * 100) / 100;
    if (!Number.isFinite(amount) || amount < 1 || amount > 50000) {
      setFeedbackDialog({
        title: "Invalid Amount",
        subtitle: "Please enter a valid top-up amount between ₹1 and ₹50,000.",
        type: "danger",
      });
      return;
    }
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
                setBalance(Math.round((Number(verifyData.balance) || 0) * 100) / 100);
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

      setFeedbackDialog({
        title: "Top-Up Unavailable",
        subtitle: orderData.message || "Online payment is currently unavailable for adding money",
        type: "danger",
      });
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
                <span className="gl-wallet-brand-title">GreenLeaf Wallet</span>
              </div>
            </div>

            <div className="gl-wallet-card-middle">
              <div className="gl-wallet-balance-label">Available Balance</div>
              <div className="gl-wallet-balance-num">
                {loading
                  ? "..."
                  : `₹${(Math.round((Number(balance) || 0) * 100) / 100).toLocaleString("en-IN", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}`}
              </div>
            </div>

            <div className="gl-wallet-card-bottom">
              <span className="gl-wallet-card-holder">
                {currentUser?.name || "GreenLeaf Member"}
              </span>
            </div>
          </div>

          <div className="gl-wallet-action-box">
            <div>
              <div className="gl-wallet-action-title">Quick Wallet Top-Up</div>
              <p className="gl-wallet-action-desc">
                Add money to your wallet to use it at checkout.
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
                    {tx.type === "credit" ? "+" : "-"}₹{Number(tx.amount || 0).toFixed(2)}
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
