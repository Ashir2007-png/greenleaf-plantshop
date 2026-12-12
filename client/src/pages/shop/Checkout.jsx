import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Header from "../../components/common/Header.jsx";
import { ADDRESSES_API, ORDERS_API, COUPONS_API } from "../../config/api.js";
import { apiFetch, formatINR, launchRazorpayForOrder } from "../../utils/orders.js";
import "./Checkout.css";
import useCatalogUpdates from "../../hooks/useCatalogUpdates.js";
import { DEFAULT_PRODUCT_IMAGE } from "../../config/cloudinaryAssets.js";

const EMPTY_ADDRESS = {
  fullName: "",
  phone: "",
  addressLine1: "",
  addressLine2: "",
  city: "",
  state: "",
  postalCode: "",
  country: "India",
};

export default function Checkout() {
  const catalogRevision = useCatalogUpdates();
  const checkoutRequestRef = useRef(0);
  const pendingCatalogRefreshRef = useRef(false);
  const [preview, setPreview] = useState(null);
  const [addresses, setAddresses] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cod");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [error, setError] = useState("");

  const [addressForm, setAddressForm] = useState(null);
  const [addressSaving, setAddressSaving] = useState(false);
  const [addressError, setAddressError] = useState("");
  const [pincodeHint, setPincodeHint] = useState({ status: "idle", text: "" });
  const pincodeSeqRef = useRef(0);
  const pincodeTimerRef = useRef(null);
  const pincodeAbortRef = useRef(null);

  useEffect(() => {
    return () => {
      if (pincodeTimerRef.current) clearTimeout(pincodeTimerRef.current);
      if (pincodeAbortRef.current) pincodeAbortRef.current.abort();
    };
  }, []);

  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const couponLoadingRef = useRef(false);
  const [couponError, setCouponError] = useState("");
  const [availableCoupons, setAvailableCoupons] = useState([]);
  const checkoutReady = !loading && Boolean(preview);

  useEffect(() => {
    if (!checkoutReady) return;
    const controller = new AbortController();
    async function fetchActiveCoupons() {
      try {
        const res = await apiFetch(`${COUPONS_API}/active`, { signal: controller.signal });
        if (!controller.signal.aborted && Array.isArray(res?.coupons)) {
          setAvailableCoupons(res.coupons);
        }
      } catch {
        if (!controller.signal.aborted) setAvailableCoupons([]);
      }
    }
    fetchActiveCoupons();
    return () => controller.abort();
  }, [checkoutReady]);

  const searchParams = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const isBuyNow = searchParams.get("buyNow") === "1" || searchParams.get("buyNow") === "true";
  const isSelectedCheckout = !isBuyNow && searchParams.get("selected") === "1";
  const [selectedProductIds] = useState(() => {
    try {
      const ids = JSON.parse(sessionStorage.getItem("greenleafSelectedCartProducts") || "null");
      return Array.isArray(ids) && ids.length > 0 && ids.every((id) => typeof id === "string" && id) ? ids : null;
    } catch {
      return null;
    }
  });
  const buyNowProductId = searchParams.get("productId");
  const buyNowQuantity = Math.max(1, parseInt(searchParams.get("quantity") || "1", 10));

  const loadCheckout = useCallback(async ({ preserveError = false, background = false } = {}) => {
    const request = ++checkoutRequestRef.current;
    if (!background) {
      setLoading(true);
    }
    if (!preserveError) setError("");
    try {
      if (isSelectedCheckout && !selectedProductIds) {
        throw new Error("Your item selection has expired. Please select items in your cart again.");
      }
      const body = isBuyNow && buyNowProductId
        ? { buyNow: true, productId: buyNowProductId, quantity: buyNowQuantity }
        : isSelectedCheckout ? { selectedProductIds } : {};
      const data = await apiFetch(`${ORDERS_API}/checkout-preview`, { method: "POST", body });
      if (request !== checkoutRequestRef.current) return;
      setPreview(data);
      setAppliedCoupon((current) => {
        if (!current) return null;
        const stillMatches =
          Math.round((current.subtotal || 0) * 100) === Math.round((data.subtotal || 0) * 100);
        if (!stillMatches) {
          setCouponError("Your cart subtotal changed. Please re-apply your coupon.");
          return null;
        }
        return current;
      });
      const list = Array.isArray(data.addresses) ? data.addresses : [];
      setAddresses(list);
      const defaultAddr = list.find((a) => a.isDefault) || list[0];
      setSelectedAddressId((prev) =>
        prev && list.some((a) => a._id === prev) ? prev : defaultAddr?._id || ""
      );
      if (!data.razorpayEnabled) {
        setPaymentMethod((prev) => (prev === "razorpay" ? "cod" : prev));
      }
    } catch (err) {
      if (request === checkoutRequestRef.current) {
        if (!background) {
          setPreview(null);
        }
        setError(err.message || "Could not load checkout");
      }
    } finally {
      if (request === checkoutRequestRef.current) setLoading(false);
    }
  }, [isBuyNow, isSelectedCheckout, selectedProductIds, buyNowProductId, buyNowQuantity]);

  useEffect(() => {
    let active = true;
    const request = ++checkoutRequestRef.current;
    async function initCheckout() {
      try {
        if (isSelectedCheckout && !selectedProductIds) {
          throw new Error("Your item selection has expired. Please select items in your cart again.");
        }
        const body = isBuyNow && buyNowProductId
          ? { buyNow: true, productId: buyNowProductId, quantity: buyNowQuantity }
          : isSelectedCheckout ? { selectedProductIds } : {};
        const data = await apiFetch(`${ORDERS_API}/checkout-preview`, { method: "POST", body });
        if (!active || request !== checkoutRequestRef.current) return;
        setError("");
        setPreview(data);
        setAppliedCoupon((current) => {
          if (!current) return null;
          const stillMatches =
            Math.round((current.subtotal || 0) * 100) === Math.round((data.subtotal || 0) * 100);
          if (!stillMatches) {
            setCouponError("Your cart subtotal changed. Please re-apply your coupon.");
            return null;
          }
          return current;
        });
        const list = Array.isArray(data.addresses) ? data.addresses : [];
        setAddresses(list);
        const defaultAddr = list.find((a) => a.isDefault) || list[0];
        setSelectedAddressId((prev) =>
          prev && list.some((a) => a._id === prev) ? prev : defaultAddr?._id || ""
        );
        if (!data.razorpayEnabled) {
          setPaymentMethod((prev) => (prev === "razorpay" ? "cod" : prev));
        }
      } catch (err) {
        if (active && request === checkoutRequestRef.current) {
          setPreview(null);
          setError(err.message || "Could not load checkout");
        }
      } finally {
        if (active && request === checkoutRequestRef.current) setLoading(false);
      }
    }
    initCheckout();
    return () => {
      active = false;
    };
  }, [isBuyNow, isSelectedCheckout, selectedProductIds, buyNowProductId, buyNowQuantity]);

  useEffect(() => {
    if (!catalogRevision) return;
    pendingCatalogRefreshRef.current = true;
  }, [catalogRevision]);

  useEffect(() => {
    if (!pendingCatalogRefreshRef.current || submitting || couponLoading) return;
    pendingCatalogRefreshRef.current = false;
    loadCheckout({ background: true, preserveError: true });
  }, [catalogRevision, submitting, couponLoading, loadCheckout]);

  const cartIdentity = useMemo(() => {
    if (isBuyNow && buyNowProductId) {
      return JSON.stringify({
        isBuyNow: true,
        productId: buyNowProductId,
        quantity: buyNowQuantity,
      });
    }
    if (!preview?.items?.length) return "";
    return JSON.stringify({
      isBuyNow,
      productId: buyNowProductId,
      quantity: buyNowQuantity,
      items: preview.items.map((i) => [i.product?._id, i.quantity]),
      total: preview.total,
    });
  }, [preview, isBuyNow, buyNowProductId, buyNowQuantity]);

  function getOrCreateCheckoutKey(addrId, method, coupon = "", totalPaise = 0) {
    const keyStore = "greenleafCheckoutIdempotency";
    const sig = JSON.stringify({ cartIdentity, addrId, method, coupon, totalPaise });
    try {
      const cached = JSON.parse(sessionStorage.getItem(keyStore) || "null");
      if (cached && cached.sig === sig && cached.key) {
        return cached.key;
      }
      const key =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `chk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      sessionStorage.setItem(keyStore, JSON.stringify({ sig, key }));
      return key;
    } catch {
      return `chk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    }
  }

  function openAddAddress() {
    setAddressError("");
    setPincodeHint({ status: "idle", text: "" });
    setAddressForm({ ...EMPTY_ADDRESS });
  }

  function openEditAddress(addr, e) {
    e.stopPropagation();
    setAddressError("");
    setPincodeHint({ status: "valid", text: `Verified: ${addr.city}, ${addr.state}` });
    setAddressForm({
      _id: addr._id,
      fullName: addr.fullName || "",
      phone: addr.phone || "",
      addressLine1: addr.addressLine1 || "",
      addressLine2: addr.addressLine2 || "",
      city: addr.city || "",
      state: addr.state || "",
      postalCode: addr.postalCode || "",
      country: addr.country || "India",
    });
  }

  function handlePincodeInput(rawValue) {
    const clean = (rawValue || "").replace(/[^\d]/g, "").slice(0, 6);
    const seq = ++pincodeSeqRef.current;
    if (pincodeTimerRef.current) {
      clearTimeout(pincodeTimerRef.current);
      pincodeTimerRef.current = null;
    }
    if (pincodeAbortRef.current) {
      pincodeAbortRef.current.abort();
      pincodeAbortRef.current = null;
    }
    setAddressForm((prev) => (prev ? { ...prev, postalCode: clean } : null));
    if (clean.length < 6) {
      setPincodeHint({
        status: clean.length ? "incomplete" : "idle",
        text: clean.length ? "Enter 6-digit PIN code to auto-fill city & state" : "",
      });
      return;
    }

    setPincodeHint({ status: "loading", text: "Looking up PIN code..." });
    pincodeTimerRef.current = setTimeout(async () => {
      pincodeTimerRef.current = null;
      const controller = new AbortController();
      pincodeAbortRef.current = controller;
      try {
        const res = await fetch(`https://api.postalpincode.in/pincode/${clean}`, {
          signal: controller.signal,
        });
        const data = await res.json();
        if (seq !== pincodeSeqRef.current) return;
        if (
          Array.isArray(data) &&
          data[0]?.Status === "Success" &&
          data[0]?.PostOffice?.length > 0
        ) {
          const po = data[0].PostOffice[0];
          const city = po.District || po.Name || "";
          const state = po.State || "";
          setAddressForm((prev) =>
            prev && prev.postalCode === clean ? { ...prev, city, state, country: "India" } : prev
          );
          setPincodeHint({ status: "valid", text: `Verified: ${city}, ${state}` });
        } else {
          setPincodeHint({ status: "invalid", text: "PIN code not found; enter city & state manually" });
        }
      } catch (err) {
        if (err?.name === "AbortError" || seq !== pincodeSeqRef.current) return;
        setPincodeHint({ status: "idle", text: "Could not look up PIN code; fill city & state manually" });
      }
    }, 350);
  }

  async function handleSaveAddress(e) {
    e.preventDefault();
    if (!addressForm || addressSaving) return;
    setAddressError("");

    const payload = {
      fullName: addressForm.fullName.trim(),
      phone: addressForm.phone.trim(),
      addressLine1: addressForm.addressLine1.trim(),
      addressLine2: (addressForm.addressLine2 || "").trim(),
      city: addressForm.city.trim(),
      state: addressForm.state.trim(),
      postalCode: addressForm.postalCode.trim(),
      country: addressForm.country.trim() || "India",
    };

    if (!/^[\p{L}\p{M}\s.-]{2,100}$/u.test(payload.fullName)) {
      setAddressError("Enter a valid recipient name (letters only, min 2 characters)");
      return;
    }
    if (!/^[6-9]\d{9}$/.test(payload.phone)) {
      setAddressError("Enter a valid 10-digit mobile number starting with 6–9");
      return;
    }
    if (!payload.addressLine1 || payload.addressLine1.length > 120) {
      setAddressError("Street address is required (max 120 characters)");
      return;
    }
    if (payload.addressLine2.length > 120) {
      setAddressError("Address line 2 cannot exceed 120 characters");
      return;
    }
    if (!/^\d{5,6}$/.test(payload.postalCode)) {
      setAddressError("Enter a valid 5 or 6 digit PIN code");
      return;
    }
    if (!/^[\p{L}\p{M}\s.-]{2,100}$/u.test(payload.city) || !/^[\p{L}\p{M}\s.-]{2,100}$/u.test(payload.state)) {
      setAddressError("Enter valid city and state names (letters only)");
      return;
    }
    if (!/^[\p{L}\p{M}\s.-]{2,100}$/u.test(payload.country)) {
      setAddressError("Enter a valid country name (letters only)");
      return;
    }

    setAddressSaving(true);
    try {
      const isEdit = Boolean(addressForm._id);
      const url = isEdit ? `${ADDRESSES_API}/${addressForm._id}` : ADDRESSES_API;
      const data = await apiFetch(url, {
        method: isEdit ? "PATCH" : "POST",
        body: payload,
      });

      const savedAddr = data.address;
      if (savedAddr?._id) {
        setAddresses((prev) =>
          isEdit
            ? prev.map((a) => (a._id === savedAddr._id ? savedAddr : a))
            : [savedAddr, ...prev]
        );
        setSelectedAddressId(savedAddr._id);
      }
      setAddressForm(null);
    } catch (err) {
      setAddressError(err.message || "Could not save address");
    } finally {
      setAddressSaving(false);
    }
  }

  async function applyCouponByCode(codeToApply) {
    const cleanCode = (codeToApply || "").trim().toUpperCase();
    if (!cleanCode || submitting || submittingRef.current || couponLoading || couponLoadingRef.current) return;
    couponLoadingRef.current = true;
    setCouponLoading(true);
    setCouponError("");
    try {
      const res = await apiFetch(`${COUPONS_API}/validate`, {
        method: "POST",
        body: {
          code: cleanCode,
          subtotal: preview?.subtotal || 0,
        },
      });
      if (res.valid) {
        setAppliedCoupon(res);
        setCouponCode("");
      }
    } catch (err) {
      setCouponError(err.message || "Invalid coupon code");
    } finally {
      couponLoadingRef.current = false;
      setCouponLoading(false);
    }
  }

  async function handleApplyCoupon(e) {
    if (e) e.preventDefault();
    await applyCouponByCode(couponCode);
  }

  function handleRemoveCoupon() {
    if (submitting || submittingRef.current) return;
    setAppliedCoupon(null);
    setCouponError("");
  }

  const breakdown = appliedCoupon?.breakdown || preview;
  const discountAmount = appliedCoupon?.breakdown?.discount || 0;
  const finalPayableTotal = breakdown?.total || 0;
  const finalPayableTotalPaise = Math.round(finalPayableTotal * 100);
  const walletBalancePaise = Math.round((Number(preview?.walletBalance) || 0) * 100);
  const hasEnoughWalletBalance = walletBalancePaise >= finalPayableTotalPaise;
  const calculatedShipping = breakdown?.shipping || 0;
  const calculatedTax = breakdown?.tax || 0;
  const taxRatePercent = Math.round((breakdown?.taxRate || 0) * 10000) / 100;

  if (paymentMethod === "wallet" && !hasEnoughWalletBalance) {
    setPaymentMethod("cod");
  }

  async function handlePlaceOrder(e) {
    e.preventDefault();
    if (submitting || submittingRef.current || couponLoading || couponLoadingRef.current || !preview?.canCheckout || addressForm) return;

    if (!selectedAddressId) {
      setError("Please select or add a delivery address to continue.");
      return;
    }

    setError("");
    submittingRef.current = true;
    setSubmitting(true);

    const checkoutKey = getOrCreateCheckoutKey(
      selectedAddressId,
      paymentMethod,
      appliedCoupon?.coupon?.code || "",
      finalPayableTotalPaise
    );

    try {
      const data = await apiFetch(ORDERS_API, {
        method: "POST",
        body: {
          addressId: selectedAddressId,
          paymentMethod,
          checkoutKey,
          expectedTotal: finalPayableTotalPaise,
          couponCode: appliedCoupon?.coupon?.code || undefined,
          ...(isBuyNow && buyNowProductId ? { buyNow: true, productId: buyNowProductId, quantity: buyNowQuantity } : {}),
          ...(isSelectedCheckout ? { selectedProductIds } : {}),
        },
      });

      sessionStorage.removeItem("greenleafCheckoutIdempotency");
      if (isSelectedCheckout) sessionStorage.removeItem("greenleafSelectedCartProducts");
      const order = data.order;

      if (
        order.status === "Confirmed" ||
        order.payment?.status === "paid" ||
        paymentMethod === "cod" ||
        paymentMethod === "wallet" ||
        finalPayableTotalPaise === 0
      ) {
        window.location.assign(`/payment/success?orderId=${order._id}`);
        return;
      }

      if (data.razorpay?.orderId && data.razorpay?.keyId) {
        try {
          await launchRazorpayForOrder({
            order,
            razorpayData: data.razorpay,
            onVerified: (verifiedOrder) => {
              window.location.assign(`/payment/success?orderId=${verifiedOrder._id}`);
            },
            onFailed: (reason) => {
              submittingRef.current = false;
              setSubmitting(false);
              window.location.assign(
                `/payment/failed?orderId=${order._id}&reason=${encodeURIComponent(reason || "Payment not completed")}`
              );
            },
          });
        } catch (launchErr) {
          submittingRef.current = false;
          setSubmitting(false);
          window.location.assign(
            `/payment/failed?orderId=${order._id}&reason=${encodeURIComponent(launchErr?.message || "Could not launch Razorpay checkout")}`
          );
        }
        return;
      }

      window.location.assign(`/payment/failed?orderId=${order._id}&reason=${encodeURIComponent("Could not open Razorpay payment")}`);
    } catch (err) {
      if (err?.data?.order?._id && err?.data?.canRetry) {
        sessionStorage.removeItem("greenleafCheckoutIdempotency");
        window.location.assign(
          `/payment/failed?orderId=${err.data.order._id}&reason=${encodeURIComponent(err.message)}`
        );
        return;
      }
      setError(err.message || "Could not complete checkout");
      await loadCheckout({ preserveError: true, background: true });
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div className="gl-checkout-page">
      <Header activeNav={isBuyNow ? "shop" : "cart"} />

      <main className="gl-checkout-main">
        <div className="gl-cart-breadcrumbs">
          <a href="/" className="gl-cart-bc-link">Home</a>
          <span className="gl-cart-bc-sep">/</span>
          {isBuyNow ? (
            <a href={buyNowProductId ? `/product/${buyNowProductId}` : "/shop"} className="gl-cart-bc-link">Plant Details</a>
          ) : (
            <a href="/cart" className="gl-cart-bc-link">Cart</a>
          )}
          <span className="gl-cart-bc-sep">/</span>
          <span className="gl-cart-bc-current">{isBuyNow ? "Instant Checkout" : "Checkout"}</span>
        </div>

        <div className="gl-checkout-header">
          <h1 className="gl-checkout-title">Checkout</h1>
          <p className="gl-checkout-sub">
            Choose a delivery address, review your order, and select a payment method.
          </p>
        </div>

        {error && (
          <div className="gl-checkout-error-box" role="alert">
            {error}
          </div>
        )}

        {loading ? (
          <div className="gl-checkout-card">Loading your checkout details...</div>
        ) : !preview ? (
          <div className="gl-checkout-card">
            <h2 style={{ marginTop: 0 }}>Could Not Load Checkout</h2>
            <p style={{ color: "#64776a" }}>
              {error || "Unable to retrieve your order and delivery options."}
            </p>
            <div style={{ display: "flex", gap: "10px", marginTop: "8px", flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={() => loadCheckout()}
                className="gl-cart-primary-btn"
              >
                Retry Checkout
              </button>
              <a href={isBuyNow && buyNowProductId ? `/product/${buyNowProductId}` : "/cart"} className="gl-cart-secondary-btn">
                {isBuyNow ? "Return to Product" : "Return to Cart"}
              </a>
            </div>
          </div>
        ) : !preview.items?.length ? (
          <div className="gl-checkout-card">
            <h2 style={{ marginTop: 0 }}>{isBuyNow ? "Product unavailable" : "Your cart is empty"}</h2>
            <p style={{ color: "#64776a" }}>
              {isBuyNow ? "This product is not available for purchase." : "Add items to your cart before checking out."}
            </p>
            <a href="/shop" className="gl-cart-primary-btn" style={{ display: "inline-flex", marginTop: "8px" }}>
              Browse Shop
            </a>
          </div>
        ) : !preview.canCheckout ? (
          <div className="gl-checkout-card">
            <h2 style={{ marginTop: 0 }}>{isBuyNow ? "Product out of stock" : "Cart Needs Attention"}</h2>
            <p style={{ color: "#b91c1c" }}>
              {preview.outOfStockIssues?.[0]?.validationMessage ||
                (isBuyNow ? "This product is out of stock." : "Some items in your cart are out of stock or exceed available inventory.")}
            </p>
            <a href={isBuyNow && buyNowProductId ? `/product/${buyNowProductId}` : "/cart"} className="gl-cart-primary-btn" style={{ display: "inline-flex", marginTop: "8px" }}>
              {isBuyNow ? "Return to Plant Page" : "Return to Cart"}
            </a>
          </div>
        ) : (
          <form onSubmit={handlePlaceOrder} className="gl-checkout-grid">
            <div>
              <section className="gl-checkout-card">
                <div className="gl-checkout-card-head">
                  <h2 className="gl-checkout-card-title">
                    <span className="gl-checkout-step-num">1</span>
                    <span>Delivery Address</span>
                  </h2>
                  {!addressForm && (
                    <button
                      type="button"
                      className="gl-checkout-add-addr-btn"
                      onClick={openAddAddress}
                      disabled={submitting}
                    >
                      + Add New Address
                    </button>
                  )}
                </div>

                {addresses.length === 0 && !addressForm && (
                  <p style={{ color: "#64776a", margin: "8px 0" }}>
                    No saved addresses found. Add a delivery address to place your order.
                  </p>
                )}

                {addresses.length > 0 && !addressForm && (
                  <div className="gl-checkout-addr-list">
                    {addresses.map((addr) => {
                      const isSelected = selectedAddressId === addr._id;
                      return (
                        <div
                          key={addr._id}
                          role="button"
                          tabIndex={0}
                          className={`gl-checkout-addr-card ${isSelected ? "selected" : ""}`}
                          onClick={() => !submitting && setSelectedAddressId(addr._id)}
                          onKeyDown={(e) => {
                            if ((e.key === "Enter" || e.key === " ") && !submitting) {
                              e.preventDefault();
                              setSelectedAddressId(addr._id);
                            }
                          }}
                        >
                          <div>
                            <div className="gl-checkout-addr-top">
                              <span className="gl-checkout-addr-name">{addr.fullName}</span>
                              {addr.isDefault && (
                                <span className="gl-checkout-addr-default">Default</span>
                              )}
                            </div>
                            <div className="gl-checkout-addr-lines">
                              <div>{addr.addressLine1}</div>
                              {addr.addressLine2 && <div>{addr.addressLine2}</div>}
                              <div>
                                {addr.city}, {addr.state} - {addr.postalCode}
                              </div>
                              <div>{addr.country} · Phone: {addr.phone}</div>
                            </div>
                          </div>

                          <div className="gl-checkout-addr-actions">
                            <span style={{ fontSize: "12px", fontWeight: 700, color: isSelected ? "#214c34" : "#64776a" }}>
                              {isSelected ? "✓ Delivering here" : "Click to select"}
                            </span>
                            <button
                              type="button"
                              className="gl-checkout-addr-edit-btn"
                              onClick={(e) => openEditAddress(addr, e)}
                              onKeyDown={(e) => e.stopPropagation()}
                              disabled={submitting}
                            >
                              Edit
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {addressForm && (
                  <div
                    className="gl-checkout-inline-form"
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && e.target.tagName === "INPUT") {
                        e.preventDefault();
                        handleSaveAddress(e);
                      }
                    }}
                  >
                    <h3 style={{ margin: "0 0 12px", fontSize: "15.5px", color: "#173b28" }}>
                      {addressForm._id ? "Edit Delivery Address" : "Add New Delivery Address"}
                    </h3>

                    {addressError && (
                      <div className="gl-checkout-error-box" role="alert">
                        {addressError}
                      </div>
                    )}

                    <div className="gl-checkout-form-grid">
                      <div className="gl-checkout-field">
                        <label htmlFor="chk-fullName">Recipient Full Name</label>
                        <input
                          id="chk-fullName"
                          type="text"
                          value={addressForm.fullName}
                          onChange={(e) => setAddressForm({ ...addressForm, fullName: e.target.value })}
                          placeholder="Full name"
                        />
                      </div>

                      <div className="gl-checkout-field">
                        <label htmlFor="chk-phone">10-Digit Mobile</label>
                        <input
                          id="chk-phone"
                          type="tel"
                          inputMode="numeric"
                          value={addressForm.phone}
                          onChange={(e) => setAddressForm({ ...addressForm, phone: e.target.value.replace(/[^\d]/g, "").slice(0, 10) })}
                          placeholder="9876543210"
                        />
                      </div>

                      <div className="gl-checkout-field gl-checkout-field-full">
                        <label htmlFor="chk-line1">Address Line 1</label>
                        <input
                          id="chk-line1"
                          type="text"
                          value={addressForm.addressLine1}
                          onChange={(e) => setAddressForm({ ...addressForm, addressLine1: e.target.value })}
                          placeholder="House / Flat No., Building, Street"
                        />
                      </div>

                      <div className="gl-checkout-field gl-checkout-field-full">
                        <label htmlFor="chk-line2">Address Line 2 (Optional)</label>
                        <input
                          id="chk-line2"
                          type="text"
                          value={addressForm.addressLine2}
                          onChange={(e) => setAddressForm({ ...addressForm, addressLine2: e.target.value })}
                          placeholder="Landmark, Apartment"
                        />
                      </div>

                      <div className="gl-checkout-field">
                        <label htmlFor="chk-pin">PIN Code</label>
                        <input
                          id="chk-pin"
                          type="text"
                          inputMode="numeric"
                          value={addressForm.postalCode}
                          onChange={(e) => handlePincodeInput(e.target.value)}
                          placeholder="6-digit PIN"
                        />
                        {pincodeHint.text && (
                          <div className={`gl-checkout-pin-hint ${pincodeHint.status}`}>
                            {pincodeHint.text}
                          </div>
                        )}
                      </div>

                      <div className="gl-checkout-field">
                        <label htmlFor="chk-city">City</label>
                        <input
                          id="chk-city"
                          type="text"
                          value={addressForm.city}
                          onChange={(e) => setAddressForm({ ...addressForm, city: e.target.value })}
                          placeholder="City"
                        />
                      </div>

                      <div className="gl-checkout-field">
                        <label htmlFor="chk-state">State</label>
                        <input
                          id="chk-state"
                          type="text"
                          value={addressForm.state}
                          onChange={(e) => setAddressForm({ ...addressForm, state: e.target.value })}
                          placeholder="State"
                        />
                      </div>

                      <div className="gl-checkout-field">
                        <label htmlFor="chk-country">Country</label>
                        <input
                          id="chk-country"
                          type="text"
                          value={addressForm.country}
                          onChange={(e) => setAddressForm({ ...addressForm, country: e.target.value })}
                          placeholder="India"
                        />
                      </div>
                    </div>

                    <div className="gl-checkout-form-actions">
                      <button
                        type="button"
                        className="gl-cart-secondary-btn"
                        onClick={() => {
                          if (pincodeTimerRef.current) {
                            clearTimeout(pincodeTimerRef.current);
                            pincodeTimerRef.current = null;
                          }
                          if (pincodeAbortRef.current) {
                            pincodeAbortRef.current.abort();
                            pincodeAbortRef.current = null;
                          }
                          setAddressForm(null);
                        }}
                        disabled={addressSaving}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="gl-cart-primary-btn"
                        onClick={handleSaveAddress}
                        disabled={addressSaving}
                      >
                        {addressSaving ? "Saving..." : addressForm._id ? "Update Address" : "Save & Use Address"}
                      </button>
                    </div>
                  </div>
                )}
              </section>

              <section className="gl-checkout-card">
                <div className="gl-checkout-card-head">
                  <h2 className="gl-checkout-card-title">
                    <span className="gl-checkout-step-num">2</span>
                    <span>Review Items ({preview.itemCount})</span>
                  </h2>
                  {isBuyNow ? (
                    <a href={buyNowProductId ? `/product/${buyNowProductId}` : "/shop"} className="gl-cart-continue-link">Change product</a>
                  ) : (
                    <a href="/cart" className="gl-cart-continue-link">Edit Cart</a>
                  )}
                </div>

                <div className="gl-checkout-items-list">
                  {preview.items.map((item) => (
                    <div key={item.product._id} className="gl-checkout-item-row">
                      <img
                        src={item.product.images?.[0] || DEFAULT_PRODUCT_IMAGE}
                        alt={item.product.name}
                        className="gl-checkout-item-thumb"
                        onError={(e) => {
                          e.currentTarget.onerror = null;
                          e.currentTarget.src = DEFAULT_PRODUCT_IMAGE;
                        }}
                      />
                      <div className="gl-checkout-item-info">
                        <div className="gl-checkout-item-name">{item.product.name}</div>
                        {item.product?.activeOffer && (
                          <div style={{ display: "inline-flex", alignItems: "center", gap: "4px", background: "#fef3c7", color: "#92400e", fontSize: "0.75rem", fontWeight: 700, padding: "2px 8px", borderRadius: "6px", margin: "2px 0 4px", border: "1px dashed #f59e0b" }}>
                            <span>Offer: {item.product.activeOffer.title} ({item.product.activeOffer.discountPercentage}% OFF)</span>
                          </div>
                        )}
                        <div className="gl-checkout-item-meta">
                          Qty: {item.quantity} × {formatINR(item.product.effectivePrice)}
                        </div>
                      </div>
                      <div className="gl-checkout-item-total">{formatINR(item.itemTotal)}</div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="gl-checkout-card">
                <div className="gl-checkout-card-head">
                  <h2 className="gl-checkout-card-title">
                    <span className="gl-checkout-step-num">3</span>
                    <span>Payment Method</span>
                  </h2>
                </div>

                <div className="gl-checkout-pay-options">
                  <label
                    className={`gl-checkout-pay-option ${paymentMethod === "wallet" ? "selected" : ""} ${
                      !hasEnoughWalletBalance ? "disabled" : ""
                    }`}
                  >
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="wallet"
                      checked={paymentMethod === "wallet"}
                      onChange={() => hasEnoughWalletBalance && setPaymentMethod("wallet")}
                      disabled={submitting || !hasEnoughWalletBalance}
                    />
                    <div>
                      <div className="gl-checkout-pay-title">
                        GreenLeaf Wallet ({formatINR(preview.walletBalance || 0)} available)
                      </div>
                      <div className="gl-checkout-pay-desc">
                        {hasEnoughWalletBalance
                          ? "Pay using your wallet balance."
                          : `Insufficient balance (${formatINR(preview.walletBalance || 0)} available). Top up your wallet or choose another payment method.`}
                      </div>
                    </div>
                  </label>

                  <label className={`gl-checkout-pay-option ${paymentMethod === "cod" ? "selected" : ""}`}>
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="cod"
                      checked={paymentMethod === "cod"}
                      onChange={() => setPaymentMethod("cod")}
                      disabled={submitting}
                    />
                    <div>
                      <div className="gl-checkout-pay-title">Cash on Delivery (COD)</div>
                      <div className="gl-checkout-pay-desc">
                        Pay when your order is delivered.
                      </div>
                    </div>
                  </label>

                  <label
                    className={`gl-checkout-pay-option ${paymentMethod === "razorpay" ? "selected" : ""} ${
                      !preview.razorpayEnabled ? "disabled" : ""
                    }`}
                  >
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="razorpay"
                      checked={paymentMethod === "razorpay"}
                      onChange={() => preview.razorpayEnabled && setPaymentMethod("razorpay")}
                      disabled={submitting || !preview.razorpayEnabled}
                    />
                    <div>
                      <div className="gl-checkout-pay-title">
                        Pay Online with Razorpay (UPI, Cards, Netbanking)
                      </div>
                      <div className="gl-checkout-pay-desc">
                        {preview.razorpayEnabled
                          ? "Pay online using Razorpay."
                          : "Online payments are currently unavailable. Choose cash on delivery."}
                      </div>
                    </div>
                  </label>
                </div>
              </section>
            </div>

            <aside className="gl-checkout-summary">
              <div className="gl-checkout-card">
                <h2 className="gl-summary-title">Order Summary</h2>
                <div className="gl-summary-rows">
                  <div className="gl-summary-row">
                    <span>Items Subtotal ({preview.itemCount})</span>
                    <strong>{formatINR(preview.subtotal)}</strong>
                  </div>

                  {appliedCoupon && (
                    <div className="gl-summary-row discount">
                      <span>Coupon ({appliedCoupon.coupon.code})</span>
                      <strong>-{formatINR(discountAmount)}</strong>
                    </div>
                  )}

                  <div className="gl-summary-row">
                    <span>Shipping</span>
                    <strong className={calculatedShipping === 0 ? "free-ship" : ""}>
                      {calculatedShipping === 0 ? "FREE" : formatINR(calculatedShipping)}
                    </strong>
                  </div>

                  <div className="gl-summary-row">
                    <span>GST ({taxRatePercent}%)</span>
                    <strong>{formatINR(calculatedTax)}</strong>
                  </div>

                  <div className="gl-summary-total-row">
                    <div className="gl-total-label-wrap">
                      <span className="gl-total-label">Final Payable Amount</span>
                      <span className="gl-total-sublabel">Includes shipping &amp; {taxRatePercent}% GST</span>
                    </div>
                    <span className="gl-total-price">{formatINR(finalPayableTotal)}</span>
                  </div>
                </div>

                <div className="gl-checkout-coupon-box">
                  <div className="gl-checkout-coupon-title">Apply Promotional Coupon</div>
                  {appliedCoupon ? (
                    <div className="gl-checkout-coupon-applied">
                      <span className="gl-checkout-coupon-applied-text">
                        {appliedCoupon.coupon.code} (-{formatINR(discountAmount)})
                      </span>
                      <button
                        type="button"
                        className="gl-checkout-coupon-remove-btn"
                        onClick={handleRemoveCoupon}
                        disabled={submitting}
                      >
                        Remove
                      </button>
                    </div>
                  ) : (
                    <div>
                      <div className="gl-checkout-coupon-form">
                        <input
                          type="text"
                          placeholder="ENTER CODE"
                          value={couponCode}
                          onChange={(e) => setCouponCode(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              e.stopPropagation();
                              handleApplyCoupon();
                            }
                          }}
                          disabled={submitting || couponLoading}
                          className="gl-checkout-coupon-input"
                        />
                        <button
                          type="button"
                          className="gl-checkout-coupon-btn"
                          onClick={handleApplyCoupon}
                          disabled={submitting || couponLoading || !couponCode.trim()}
                        >
                          {couponLoading ? "..." : "Apply"}
                        </button>
                      </div>
                      {couponError && (
                        <div className="gl-checkout-coupon-error">{couponError}</div>
                      )}
                      {availableCoupons.length > 0 && (
                        <div className="gl-checkout-avail-coupons">
                          <div className="gl-checkout-avail-title">Available Offers:</div>
                          <div className="gl-checkout-avail-list">
                            {availableCoupons.map((c) => (
                              <div key={c._id || c.code} className="gl-checkout-avail-card">
                                <div className="gl-checkout-avail-info">
                                  <div className="gl-checkout-avail-code">{c.code}</div>
                                  <div className="gl-checkout-avail-desc">
                                    {c.discountType === "percentage" ? `${c.discountValue}% OFF` : `₹${c.discountValue} OFF`}
                                    {c.minOrderAmount > 0 ? ` · Min ₹${c.minOrderAmount}` : " · No Min"}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  className="gl-checkout-avail-btn"
                                  disabled={submitting || couponLoading}
                                  onClick={() => applyCouponByCode(c.code)}
                                >
                                  Apply
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  className="gl-checkout-place-btn"
                  disabled={submitting || couponLoading || !selectedAddressId || Boolean(addressForm)}
                >
                  {submitting
                    ? "Processing Order..."
                    : couponLoading
                    ? "Applying Coupon..."
                    : paymentMethod === "wallet"
                    ? `Pay ${formatINR(finalPayableTotal)} with Wallet`
                    : paymentMethod === "cod"
                    ? `Place Order (${formatINR(finalPayableTotal)})`
                    : `Pay ${formatINR(finalPayableTotal)} with Razorpay`}
                </button>

                {addressForm && (
                  <p style={{ fontSize: "12px", color: "#b45309", marginTop: "8px", marginBottom: 0 }}>
                    Save or cancel the address form before placing your order.
                  </p>
                )}
              </div>
            </aside>
          </form>
        )}
      </main>
    </div>
  );
}
