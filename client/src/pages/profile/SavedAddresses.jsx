import { useEffect, useState } from "react";
import "./Addresses.css";
import Header from "../../components/common/Header.jsx";
import GreenLeafLogo from "../../components/common/GreenLeafLogo.jsx";
import Modal from "../../components/common/Modal.jsx";

import { ADDRESSES_API as addressApiUrl } from "../../config/api.js";

const emptyAddressState = {
  fullName: "",
  phone: "",
  addressLine1: "",
  addressLine2: "",
  city: "",
  state: "",
  postalCode: "",
  country: "India",
};

export default function SavedAddresses() {
  const token =
    typeof window !== "undefined"
      ? localStorage.getItem("greenleafToken") ||
        sessionStorage.getItem("greenleafToken") ||
        localStorage.getItem("token") ||
        sessionStorage.getItem("token")
      : null;

  const [addresses, setAddresses] = useState(!token ? [] : null);
  const [addressForm, setAddressForm] = useState(null);
  const [pincodeStatus, setPincodeStatus] = useState("idle");
  const [pincodeMessage, setPincodeMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [isSuccess, setIsSuccess] = useState(false);
  const [addressToDelete, setAddressToDelete] = useState(null);
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [formSubmitted, setFormSubmitted] = useState(false);

  function getPhoneError(val, isTouched) {
    if (!isTouched && !formSubmitted) return "";
    const clean = (val || "").trim();
    if (!clean) return "Mobile phone number is required";
    if (/[a-zA-Z]/.test(clean)) return "Letters are not allowed in phone number";
    if (/[^\d\s+-]/.test(clean)) return "Only numbers are allowed in phone number";
    const digits = clean.replace(/[\s+-]/g, "");
    if (digits.length < 10) return `Phone number must be 10 digits (${digits.length}/10)`;
    if (digits.length > 10) return "Phone number cannot exceed 10 digits";
    if (!/^[6-9]/.test(digits)) return "Please enter a valid mobile number starting with 6, 7, 8, or 9";
    return "";
  }

  const [currentUser] = useState(() => {
    try {
      const saved =
        localStorage.getItem("greenleafUser") ||
        sessionStorage.getItem("greenleafUser");
      if (saved) {
        return JSON.parse(saved);
      }
    } catch {
      return null;
    }
    return null;
  });

  const isAdmin = currentUser?.role === "admin";

  useEffect(() => {
    if (isAdmin) {
      window.location.replace("/admin");
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!token) return;

    let isMounted = true;

    async function loadAddresses() {
      try {
        const response = await fetch(addressApiUrl, {
          headers: { Authorization: `Bearer ${token}` },
        });

        if (response.status === 401 || response.status === 403) {
          localStorage.removeItem("greenleafToken");
          sessionStorage.removeItem("greenleafToken");
          localStorage.removeItem("token");
          sessionStorage.removeItem("token");
          window.location.replace("/login");
          return;
        }

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          throw new Error(data.message || "Failed to load addresses.");
        }

        const list = Array.isArray(data.addresses)
          ? data.addresses
          : Array.isArray(data)
          ? data
          : [];

        if (isMounted) {
          setAddresses(list);
        }
      } catch (error) {
        if (isMounted) {
          setIsSuccess(false);
          setMessage(error.message || "Could not retrieve saved addresses.");
          setAddresses([]);
        }
      }
    }

    loadAddresses();

    return () => {
      isMounted = false;
    };
  }, [token]);

  async function refreshAddressList() {
    const response = await fetch(addressApiUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.message || "Could not reload addresses.");
    }

    const list = Array.isArray(data.addresses)
      ? data.addresses
      : Array.isArray(data)
      ? data
      : [];
    setAddresses(list);
  }

  async function handlePincodeChange(rawValue) {
    const raw = (rawValue || "").slice(0, 10);
    setAddressForm((prev) => (prev ? { ...prev, postalCode: raw } : null));

    if (!raw) {
      setPincodeStatus("idle");
      setPincodeMessage("");
      return;
    }

    if (/[a-zA-Z]/.test(raw)) {
      setPincodeStatus("invalid");
      setPincodeMessage("Letters are not allowed in PIN code (numbers only)");
      return;
    }

    const clean = raw.replace(/[^0-9]/g, "").slice(0, 6);

    if (clean.length < 5) {
      setPincodeStatus("incomplete");
      setPincodeMessage("Please enter a 6-digit PIN code");
      return;
    }

    setPincodeStatus("loading");
    setPincodeMessage("Verifying PIN code & fetching location...");

    try {
      if (clean.length === 6) {
        const response = await fetch(
          `https://api.postalpincode.in/pincode/${clean}`
        );
        const data = await response.json();

        if (
          Array.isArray(data) &&
          data[0]?.Status === "Success" &&
          Array.isArray(data[0]?.PostOffice) &&
          data[0].PostOffice.length > 0
        ) {
          const po = data[0].PostOffice[0];
          const detectedCity = po.District || po.Name || "";
          const detectedState = po.State || "";
          const detectedCountry = po.Country || "India";

          setAddressForm((prev) => {
            if (!prev) return null;
            return {
              ...prev,
              postalCode: clean,
              city: detectedCity,
              state: detectedState,
              country: prev.country || detectedCountry || "India",
            };
          });

          setPincodeStatus("valid");
          setPincodeMessage(`Verified: ${detectedCity}, ${detectedState}`);
        } else {
          setPincodeStatus("invalid");
          setPincodeMessage("Invalid PIN code. No postal records found.");
          setAddressForm((prev) => {
            if (!prev) return null;
            return {
              ...prev,
              postalCode: clean,
              city: "",
              state: "",
            };
          });
        }
      } else if (clean.length === 5) {
        const usRes = await fetch(`https://api.zippopotam.us/us/${clean}`);
        if (usRes.ok) {
          const usData = await usRes.json();
          if (usData.places && usData.places.length > 0) {
            const place = usData.places[0];
            setAddressForm((prev) => {
              if (!prev) return null;
              return {
                ...prev,
                postalCode: clean,
                city: place["place name"],
                state: place["state"],
                country: "United States",
              };
            });
            setPincodeStatus("valid");
            setPincodeMessage(
              `Verified: ${place["place name"]}, ${place["state"]}`
            );
            return;
          }
        }
        setPincodeStatus("incomplete");
        setPincodeMessage("Enter full 6-digit PIN code (or 5-digit US ZIP)");
      }
    } catch {
      setPincodeStatus("invalid");
      setPincodeMessage("Could not verify PIN code. Check connection.");
    }
  }

  const phoneError = getPhoneError(
    addressForm?.phone,
    phoneTouched || formSubmitted
  );

  const isFormValid =
    Boolean(addressForm) &&
    Boolean(addressForm.fullName?.trim()) &&
    !/\d/.test(addressForm.fullName) &&
    /^[\p{L}\p{M}\s.-]{2,}$/u.test(addressForm.fullName.trim()) &&
    Boolean(addressForm.phone?.trim()) &&
    !getPhoneError(addressForm.phone, true) &&
    Boolean(addressForm.addressLine1?.trim()) &&
    Boolean(addressForm.city?.trim()) &&
    !/\d/.test(addressForm.city) &&
    /^[\p{L}\p{M}\s.-]{2,}$/u.test(addressForm.city.trim()) &&
    Boolean(addressForm.state?.trim()) &&
    !/\d/.test(addressForm.state) &&
    /^[\p{L}\p{M}\s.-]{2,}$/u.test(addressForm.state.trim()) &&
    Boolean(addressForm.postalCode?.trim()) &&
    !/[a-zA-Z]/.test(addressForm.postalCode) &&
    Boolean(addressForm.country?.trim()) &&
    !/\d/.test(addressForm.country) &&
    /^[\p{L}\p{M}\s.-]{2,}$/u.test(addressForm.country.trim()) &&
    pincodeStatus === "valid";

  async function handleSave(event) {
    event.preventDefault();
    setMessage("");
    setFormSubmitted(true);
    setPhoneTouched(true);

    if (!isFormValid) {
      setIsSuccess(false);
      const phoneErr = getPhoneError(addressForm?.phone, true);
      if (!addressForm?.fullName?.trim()) {
        setMessage("Please enter recipient full name.");
      } else if (/\d/.test(addressForm.fullName)) {
        setMessage("Numbers are not allowed in name.");
      } else if (!/^[\p{L}\p{M}\s.-]{2,}$/u.test(addressForm.fullName.trim())) {
        setMessage("Please enter a valid full name (letters only, min 2 characters).");
      } else if (phoneErr) {
        setMessage(phoneErr);
      } else if (pincodeStatus !== "valid") {
        setMessage("Please enter and verify a valid PIN code.");
      } else if (/\d/.test(addressForm.city)) {
        setMessage("Numbers are not allowed in city.");
      } else if (/\d/.test(addressForm.state)) {
        setMessage("Numbers are not allowed in state.");
      } else if (/\d/.test(addressForm.country)) {
        setMessage("Numbers are not allowed in country.");
      } else {
        setMessage("Please enter a valid PIN code and complete all required fields.");
      }
      return;
    }

    const payload = {
      fullName: addressForm.fullName.trim(),
      phone: addressForm.phone.trim(),
      addressLine1: addressForm.addressLine1.trim(),
      addressLine2: (addressForm.addressLine2 || "").trim(),
      city: addressForm.city.trim(),
      state: addressForm.state.trim(),
      postalCode: addressForm.postalCode.trim(),
      country: addressForm.country.trim(),
    };

    const targetId = addressForm._id || addressForm.id;
    const url = targetId ? `${addressApiUrl}/${targetId}` : addressApiUrl;
    const method = targetId ? "PATCH" : "POST";

    setBusy(true);

    try {
      const response = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setIsSuccess(false);
        setMessage(data.message || "Failed to save address.");
        return;
      }

      await refreshAddressList();
      setAddressForm(null);
      setPhoneTouched(false);
      setFormSubmitted(false);
      setIsSuccess(true);
      setMessage(
        targetId
          ? "Delivery address updated successfully."
          : "New delivery address added successfully."
      );
      setTimeout(() => setMessage(""), 4000);
    } catch {
      setIsSuccess(false);
      setMessage("Could not connect to the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function handleDelete(address) {
    setAddressToDelete(address);
  }

  async function confirmDeleteAddress() {
    if (!addressToDelete) return;
    const addressId = addressToDelete._id || addressToDelete.id;

    setBusy(true);
    setMessage("");

    try {
      const response = await fetch(`${addressApiUrl}/${addressId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setIsSuccess(false);
        setMessage(data.message || "Could not delete this address.");
        return;
      }

      await refreshAddressList();
      setIsSuccess(true);
      setMessage("Address removed successfully.");
      setAddressToDelete(null);
      setTimeout(() => setMessage(""), 4000);
    } catch {
      setIsSuccess(false);
      setMessage("Could not remove address. Try again later.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSetDefault(addressId) {
    setBusy(true);
    setMessage("");

    try {
      const response = await fetch(`${addressApiUrl}/${addressId}/default`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}` },
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setIsSuccess(false);
        setMessage(data.message || "Could not set default address.");
        return;
      }

      await refreshAddressList();
      setIsSuccess(true);
      setMessage("Default delivery address updated.");
      setTimeout(() => setMessage(""), 3500);
    } catch {
      setIsSuccess(false);
      setMessage("Could not connect to the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="gl-addresses-page">
      <Header activeNav="profile" />

      <section className="gl-addresses-hero">
        <div className="gl-addresses-hero-inner">
          <div className="gl-addresses-breadcrumb">
            <a href="/">Home</a>
            <span className="gl-addresses-breadcrumb-sep">/</span>
            {new URLSearchParams(window.location.search).get("from") === "checkout"
              ? <a href="/checkout">Back to checkout</a>
              : <a href="/profile">Profile</a>}
            <span className="gl-addresses-breadcrumb-sep">/</span>
            <span>Saved Addresses</span>
          </div>

          <div className="gl-addresses-hero-main">
            <div className="gl-addresses-hero-text">
              <div className="gl-addresses-badge">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                  <circle cx="12" cy="10" r="3" />
                </svg>
                <span>Delivery Coordinates & Address Book</span>
              </div>
              <h1 className="gl-addresses-title">
                {addressForm
                  ? addressForm._id || addressForm.id
                    ? "Edit Delivery Address"
                    : "Add New Delivery Address"
                  : "Your Saved Delivery Addresses"}
              </h1>
              <p className="gl-addresses-desc">
                {addressForm
                  ? "Enter your 6-digit PIN code to automatically detect your city and state for botanical shipping."
                  : "Manage your primary shipping destinations, living plant dispatches, and greenhouse delivery coordinates."}
              </p>
            </div>

            <div className="gl-addresses-hero-actions">
              {token && !addressForm ? (
                <button
                  type="button"
                  className="gl-btn-primary-add"
                  disabled={busy}
                  onClick={() => {
                    setMessage("");
                    setAddressForm({ ...emptyAddressState });
                    setPincodeStatus("idle");
                    setPincodeMessage("");
                  }}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  <span>Add New Address</span>
                </button>
              ) : token && addressForm ? (
                <button
                  type="button"
                  className="gl-btn-secondary-back"
                  onClick={() => {
                    setAddressForm(null);
                    setPincodeStatus("idle");
                    setPincodeMessage("");
                  }}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                  <span>Back to Address List</span>
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      <div className="gl-addresses-trust-row">
        <div className="gl-trust-card">
          <div className="gl-trust-icon-box" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="1" y="3" width="15" height="13" />
              <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
              <circle cx="5.5" cy="18.5" r="2.5" />
              <circle cx="18.5" cy="18.5" r="2.5" />
            </svg>
          </div>
          <div className="gl-trust-content">
            <span className="gl-trust-title">Thermal Packaging</span>
            <span className="gl-trust-sub">Insulated climate-safe transit</span>
          </div>
        </div>

        <div className="gl-trust-card">
          <div className="gl-trust-icon-box" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10z" />
              <path d="M7 21h10" />
            </svg>
          </div>
          <div className="gl-trust-content">
            <span className="gl-trust-title">Root Hydration Lock</span>
            <span className="gl-trust-sub">Moist organic living wrap</span>
          </div>
        </div>

        <div className="gl-trust-card">
          <div className="gl-trust-icon-box" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <path d="m9 12 2 2 4-4" />
            </svg>
          </div>
          <div className="gl-trust-content">
            <span className="gl-trust-title">30-Day Guarantee</span>
            <span className="gl-trust-sub">Free living plant replacement</span>
          </div>
        </div>
      </div>

      <main className="gl-addresses-body">
        {message && (
          <div
            className={`gl-banner-feedback ${isSuccess ? "success" : "error"}`}
            role="alert"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              {isSuccess ? (
                <>
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                  <polyline points="22 4 12 14.01 9 11.01" />
                </>
              ) : (
                <>
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </>
              )}
            </svg>
            <span>{message}</span>
          </div>
        )}

        {!token ? (
          <div className="gl-logged-out-sanctuary">
            <div className="gl-logged-out-icon-box" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
            </div>
            <h2 className="gl-logged-out-title">Sign In to Manage Addresses</h2>
            <p className="gl-logged-out-desc">
              Please sign into your GreenLeaf account to view your saved delivery coordinates, set a default dispatch address, and ensure timely arrival of live plants.
            </p>
            <div className="gl-logged-out-actions">
              <a href="/login" className="gl-btn-primary-add">
                <span>Sign In to Account</span>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M5 12h14" />
                  <path d="m12 5 7 7-7 7" />
                </svg>
              </a>
              <a href="/#popular-plants" className="gl-btn-secondary-back">
                Explore Plant Collection
              </a>
            </div>
          </div>
        ) : addressForm ? (
          <div className="gl-form-wrapper-card">
            <div className="gl-form-header-area">
              <div className="gl-form-header-icon" aria-hidden="true">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                  <circle cx="12" cy="10" r="3" />
                </svg>
              </div>
              <div>
                <h2 className="gl-form-header-title">
                  {addressForm._id || addressForm.id
                    ? "Edit Delivery Address"
                    : "Add New Delivery Address"}
                </h2>
                <p className="gl-form-header-sub">
                  Enter your PIN code to auto-populate City and State for verified dispatch.
                </p>
              </div>
            </div>

            <form onSubmit={handleSave}>
              <div className="gl-address-form-grid">
                <div>
                  <div className="gl-field-label-row">
                    <label htmlFor="fullName" className="gl-field-label-text">
                      Recipient Full Name
                    </label>
                  </div>
                  <div className="gl-address-input-wrap">
                    <svg
                      className="gl-address-input-icon"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                      <circle cx="12" cy="7" r="4" />
                    </svg>
                    <input
                      id="fullName"
                      type="text"
                      className={`gl-address-input ${
                        addressForm.fullName && /\d/.test(addressForm.fullName)
                          ? "input-invalid"
                          : ""
                      }`}
                      placeholder="e.g. John Doe"
                      value={addressForm.fullName}
                      onChange={(e) =>
                        setAddressForm({
                          ...addressForm,
                          fullName: e.target.value,
                        })
                      }
                      required
                      disabled={busy}
                    />
                  </div>
                  {addressForm.fullName && /\d/.test(addressForm.fullName) && (
                    <div className="gl-field-inline-error">
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="12" r="10" />
                        <line x1="12" y1="8" x2="12" y2="12" />
                        <line x1="12" y1="16" x2="12.01" y2="16" />
                      </svg>
                      <span>Numbers are not allowed in name</span>
                    </div>
                  )}
                </div>

                <div>
                  <div className="gl-field-label-row">
                    <label htmlFor="phone" className="gl-field-label-text">
                      Phone Number
                    </label>
                    <span className="gl-field-label-optional">10-digit Mobile</span>
                  </div>
                  <div className="gl-address-input-wrap">
                    <svg
                      className="gl-address-input-icon"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                    </svg>
                    <input
                      id="phone"
                      type="tel"
                      inputMode="numeric"
                      className={`gl-address-input ${
                        phoneError ? "input-invalid" : ""
                      }`}
                      placeholder="e.g. 9876543210"
                      value={addressForm.phone}
                      onChange={(e) => {
                        setAddressForm({
                          ...addressForm,
                          phone: e.target.value,
                        });
                        if (!phoneTouched) {
                          setPhoneTouched(true);
                        }
                      }}
                      onBlur={() => setPhoneTouched(true)}
                      required
                      disabled={busy}
                    />
                  </div>
                  {phoneError && (
                    <div className="gl-field-inline-error">
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="12" r="10" />
                        <line x1="12" y1="8" x2="12" y2="12" />
                        <line x1="12" y1="16" x2="12.01" y2="16" />
                      </svg>
                      <span>{phoneError}</span>
                    </div>
                  )}
                </div>

                <div className="gl-field-full-width">
                  <div className="gl-field-label-row">
                    <label htmlFor="addressLine1" className="gl-field-label-text">
                      Street Address
                    </label>
                  </div>
                  <div className="gl-address-input-wrap">
                    <svg
                      className="gl-address-input-icon"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                      <polyline points="9 22 9 12 15 12 15 22" />
                    </svg>
                    <input
                      id="addressLine1"
                      type="text"
                      className="gl-address-input"
                      placeholder="House/building number, street name"
                      value={addressForm.addressLine1}
                      onChange={(e) =>
                        setAddressForm({
                          ...addressForm,
                          addressLine1: e.target.value,
                        })
                      }
                      required
                      disabled={busy}
                    />
                  </div>
                </div>

                <div className="gl-field-full-width">
                  <div className="gl-field-label-row">
                    <label htmlFor="addressLine2" className="gl-field-label-text">
                      Apartment, Suite, Unit
                    </label>
                    <span className="gl-field-label-optional">Optional</span>
                  </div>
                  <div className="gl-address-input-wrap">
                    <svg
                      className="gl-address-input-icon"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <rect x="4" y="2" width="16" height="20" rx="2" ry="2" />
                      <path d="M9 22v-4h6v4" />
                      <path d="M8 6h.01" />
                      <path d="M16 6h.01" />
                      <path d="M12 6h.01" />
                      <path d="M12 10h.01" />
                      <path d="M12 14h.01" />
                      <path d="M16 10h.01" />
                      <path d="M16 14h.01" />
                      <path d="M8 10h.01" />
                      <path d="M8 14h.01" />
                    </svg>
                    <input
                      id="addressLine2"
                      type="text"
                      className="gl-address-input"
                      placeholder="Apartment, suite, unit, building, floor, etc."
                      value={addressForm.addressLine2 || ""}
                      onChange={(e) =>
                        setAddressForm({
                          ...addressForm,
                          addressLine2: e.target.value,
                        })
                      }
                      disabled={busy}
                    />
                  </div>
                </div>

                <div>
                  <div className="gl-field-label-row">
                    <label htmlFor="postalCode" className="gl-field-label-text">
                      Postal / PIN Code
                    </label>
                    <span className="gl-field-label-optional">
                      Auto-detects City & State
                    </span>
                  </div>
                  <div className="gl-address-input-wrap">
                    <svg
                      className="gl-address-input-icon"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                      <circle cx="12" cy="10" r="3" />
                    </svg>
                    <input
                      id="postalCode"
                      type="text"
                      inputMode="numeric"
                      className={`gl-address-input ${
                        pincodeStatus === "valid"
                          ? "input-valid"
                          : pincodeStatus === "invalid"
                          ? "input-invalid"
                          : ""
                      }`}
                      placeholder="e.g. 670593"
                      value={addressForm.postalCode}
                      onChange={(e) => handlePincodeChange(e.target.value)}
                      required
                      disabled={busy}
                    />
                  </div>
                  {pincodeStatus !== "idle" && pincodeMessage && (
                    <div className={`gl-pincode-status-msg ${pincodeStatus}`}>
                      {pincodeStatus === "loading" && (
                        <span className="gl-pincode-spinner" />
                      )}
                      {pincodeStatus === "valid" && (
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      )}
                      {pincodeStatus === "invalid" && (
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <circle cx="12" cy="12" r="10" />
                          <line x1="12" y1="8" x2="12" y2="12" />
                          <line x1="12" y1="16" x2="12.01" y2="16" />
                        </svg>
                      )}
                      <span>{pincodeMessage}</span>
                    </div>
                  )}
                </div>

                <div>
                  <div className="gl-field-label-row">
                    <label htmlFor="country" className="gl-field-label-text">
                      Country
                    </label>
                  </div>
                  <div className="gl-address-input-wrap">
                    <input
                      id="country"
                      type="text"
                      className={`gl-address-input gl-address-input-no-icon ${
                        addressForm.country && /\d/.test(addressForm.country)
                          ? "input-invalid"
                          : ""
                      }`}
                      placeholder="e.g. India"
                      value={addressForm.country}
                      onChange={(e) =>
                        setAddressForm({
                          ...addressForm,
                          country: e.target.value,
                        })
                      }
                      required
                      disabled={busy}
                    />
                  </div>
                  {addressForm.country && /\d/.test(addressForm.country) && (
                    <div className="gl-field-inline-error">
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="12" r="10" />
                        <line x1="12" y1="8" x2="12" y2="12" />
                        <line x1="12" y1="16" x2="12.01" y2="16" />
                      </svg>
                      <span>Numbers are not allowed in country</span>
                    </div>
                  )}
                </div>

                <div>
                  <div className="gl-field-label-row">
                    <label htmlFor="city" className="gl-field-label-text">
                      City / District
                    </label>
                    {pincodeStatus === "valid" && (
                      <span className="gl-field-autofill-badge">
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                        Auto-detected
                      </span>
                    )}
                  </div>
                  <div className="gl-address-input-wrap">
                    <input
                      id="city"
                      type="text"
                      className={`gl-address-input gl-address-input-no-icon ${
                        addressForm.city && /\d/.test(addressForm.city)
                          ? "input-invalid"
                          : pincodeStatus === "valid"
                          ? "input-valid"
                          : ""
                      }`}
                      placeholder={
                        pincodeStatus === "loading"
                          ? "Fetching city..."
                          : "Auto-filled from PIN"
                      }
                      value={addressForm.city}
                      onChange={(e) =>
                        setAddressForm({
                          ...addressForm,
                          city: e.target.value,
                        })
                      }
                      required
                      disabled={busy}
                    />
                  </div>
                  {addressForm.city && /\d/.test(addressForm.city) && (
                    <div className="gl-field-inline-error">
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="12" r="10" />
                        <line x1="12" y1="8" x2="12" y2="12" />
                        <line x1="12" y1="16" x2="12.01" y2="16" />
                      </svg>
                      <span>Numbers are not allowed in city</span>
                    </div>
                  )}
                </div>

                <div>
                  <div className="gl-field-label-row">
                    <label htmlFor="state" className="gl-field-label-text">
                      State / Province
                    </label>
                    {pincodeStatus === "valid" && (
                      <span className="gl-field-autofill-badge">
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                        Auto-detected
                      </span>
                    )}
                  </div>
                  <div className="gl-address-input-wrap">
                    <input
                      id="state"
                      type="text"
                      className={`gl-address-input gl-address-input-no-icon ${
                        addressForm.state && /\d/.test(addressForm.state)
                          ? "input-invalid"
                          : pincodeStatus === "valid"
                          ? "input-valid"
                          : ""
                      }`}
                      placeholder={
                        pincodeStatus === "loading"
                          ? "Fetching state..."
                          : "Auto-filled from PIN"
                      }
                      value={addressForm.state}
                      onChange={(e) =>
                        setAddressForm({
                          ...addressForm,
                          state: e.target.value,
                        })
                      }
                      required
                      disabled={busy}
                    />
                  </div>
                  {addressForm.state && /\d/.test(addressForm.state) && (
                    <div className="gl-field-inline-error">
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="12" r="10" />
                        <line x1="12" y1="8" x2="12" y2="12" />
                        <line x1="12" y1="16" x2="12.01" y2="16" />
                      </svg>
                      <span>Numbers are not allowed in state</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="gl-form-buttons-bar">
                <button
                  type="submit"
                  className="gl-form-save-btn"
                  disabled={busy || !isFormValid}
                  title={
                    !isFormValid
                      ? "Enter a verified PIN code and complete required fields to save"
                      : "Save this delivery address"
                  }
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    style={{ width: 17, height: 17 }}
                  >
                    <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
                    <polyline points="17 21 17 13 7 13 7 21" />
                    <polyline points="7 3 7 8 15 8" />
                  </svg>
                  <span>
                    {busy
                      ? "Saving Address..."
                      : pincodeStatus === "loading"
                      ? "Verifying PIN code..."
                      : pincodeStatus !== "valid"
                      ? "Enter Valid PIN to Save"
                      : addressForm._id || addressForm.id
                      ? "Update Delivery Address"
                      : "Save Delivery Address"}
                  </span>
                </button>

                <button
                  type="button"
                  className="gl-form-cancel-btn"
                  disabled={busy}
                  onClick={() => {
                    setAddressForm(null);
                    setPincodeStatus("idle");
                    setPincodeMessage("");
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        ) : addresses === null ? (
          <div style={{ textAlign: "center", padding: "64px 0" }}>
            <span
              className="gl-spinner"
              style={{ width: 36, height: 36, display: "inline-block" }}
            />
            <p
              style={{
                marginTop: 16,
                color: "#4f6e5c",
                fontSize: 15,
                fontWeight: 500,
              }}
            >
              Retrieving your saved botanical addresses...
            </p>
          </div>
        ) : addresses.length === 0 ? (
          <div className="gl-logged-out-sanctuary">
            <div className="gl-logged-out-icon-box" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                <circle cx="12" cy="10" r="3" />
              </svg>
            </div>
            <h2 className="gl-logged-out-title">No Saved Addresses Yet</h2>
            <p className="gl-logged-out-desc">
              Add your delivery address so your potted monsteras, olive trees,
              and living sanctuary plants reach your home with ease.
            </p>
            <div className="gl-logged-out-actions">
              <button
                type="button"
                className="gl-btn-primary-add"
                onClick={() => {
                  setMessage("");
                  setAddressForm({ ...emptyAddressState });
                  setPincodeStatus("idle");
                  setPincodeMessage("");
                }}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                <span>Add Your First Address</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="gl-addresses-grid">
            {addresses.map((address) => {
              const addressId = address._id || address.id;
              const initials = address.fullName
                ? address.fullName
                    .split(" ")
                    .map((n) => n[0])
                    .join("")
                    .slice(0, 2)
                    .toUpperCase()
                : "GL";

              return (
                <article
                  key={addressId}
                  className={`gl-address-item-card ${
                    address.isDefault ? "is-default" : ""
                  }`}
                >
                  <div>
                    <div className="gl-address-item-top">
                      <div className="gl-address-recipient-info">
                        <div className="gl-address-recipient-avatar">
                          {initials}
                        </div>
                        <div>
                          <h3 className="gl-address-recipient-name">
                            {address.fullName}
                          </h3>
                        </div>
                      </div>

                      {address.isDefault && (
                        <span className="gl-address-default-badge">
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="3"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                          <span>Default</span>
                        </span>
                      )}
                    </div>

                    <div className="gl-address-details-body">
                      {address.phone && (
                        <div className="gl-address-phone-line">
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                          </svg>
                          <span>{address.phone}</span>
                        </div>
                      )}

                      <div className="gl-address-location-box">
                        <div className="gl-address-street-main">
                          {address.addressLine1}
                        </div>
                        {address.addressLine2 && (
                          <div className="gl-address-secondary">
                            {address.addressLine2}
                          </div>
                        )}
                        <div className="gl-address-city-region">
                          {address.city}, {address.state} {address.postalCode}
                        </div>
                        <div
                          style={{
                            color: "#607d6e",
                            fontSize: "13px",
                            marginTop: "2px",
                          }}
                        >
                          {address.country}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="gl-address-actions-bar">
                    <div className="gl-address-actions-left">
                      <button
                        type="button"
                        className="gl-btn-card-action"
                        disabled={busy}
                        onClick={() => {
                          setMessage("");
                          setAddressForm({ ...address });
                          setPincodeStatus(
                            address.postalCode && address.city && address.state
                              ? "valid"
                              : "idle"
                          );
                          setPincodeMessage(
                            address.postalCode && address.city && address.state
                              ? `Verified: ${address.city}, ${address.state}`
                              : ""
                          );
                          window.scrollTo({ top: 120, behavior: "smooth" });
                        }}
                      >
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                        </svg>
                        <span>Edit</span>
                      </button>

                      <button
                        type="button"
                        className="gl-btn-card-action gl-btn-card-danger"
                        disabled={busy}
                        onClick={() => handleDelete(address)}
                      >
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <polyline points="3 6 5 6 21 6" />
                          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                          <line x1="10" y1="11" x2="10" y2="17" />
                          <line x1="14" y1="11" x2="14" y2="17" />
                        </svg>
                        <span>Delete</span>
                      </button>
                    </div>

                    {!address.isDefault ? (
                      <button
                        type="button"
                        className="gl-btn-make-default"
                        disabled={busy}
                        onClick={() => handleSetDefault(addressId)}
                      >
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                        </svg>
                        <span>Set as Default</span>
                      </button>
                    ) : (
                      <span className="gl-address-default-indicator">
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <circle cx="12" cy="12" r="10" />
                          <path d="m9 12 2 2 4-4" />
                        </svg>
                        <span>Primary</span>
                      </span>
                    )}
                  </div>
                </article>
              );
            })}

            <button
              type="button"
              className="gl-add-address-card-tile"
              disabled={busy}
              onClick={() => {
                setMessage("");
                setAddressForm({ ...emptyAddressState });
                setPincodeStatus("idle");
                setPincodeMessage("");
                window.scrollTo({ top: 120, behavior: "smooth" });
              }}
            >
              <div className="gl-add-tile-icon-box" aria-hidden="true">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
              </div>
              <h3 className="gl-add-tile-title">Add Another Address</h3>
              <p className="gl-add-tile-desc">
                Deliver living plants to an office, greenhouse, or send a botanical gift.
              </p>
            </button>
          </div>
        )}
      </main>

      <footer className="gl-footer">
        <div className="gl-footer-inner">
          <div>
            <a href="/" className="gl-brand">
              <GreenLeafLogo className="gl-brand-logo" />
            </a>
            <p className="gl-footer-desc">
              Simple, healthy plants delivered directly to your home. Ethically grown and carefully packed.
            </p>
          </div>

          <div>
            <h4 className="gl-footer-col-title">Quick Links</h4>
            <ul className="gl-footer-links">
              <li><a href="/" className="gl-footer-link">Home Store</a></li>
              <li><a href="/#popular-plants" className="gl-footer-link">All Plants</a></li>
              <li><a href="/#categories" className="gl-footer-link">Categories</a></li>
              <li><a href="/profile" className="gl-footer-link">My Account</a></li>
            </ul>
          </div>

          <div>
            <h4 className="gl-footer-col-title">Customer Support</h4>
            <div className="gl-footer-contact-item">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                <polyline points="22,6 12,13 2,6" />
              </svg>
              <span>support@greenleafplants.com</span>
            </div>
            <div className="gl-footer-contact-item">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
              </svg>
              <span>+1 (800) 456-7890</span>
            </div>
            <div className="gl-footer-contact-item">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
              <span>Mon–Fri: 9:00 AM – 6:00 PM EST</span>
            </div>
          </div>
        </div>

        <div className="gl-footer-bottom">
          <p style={{ margin: 0 }}>
            © 2026 GreenLeaf Plants Inc. All rights reserved.
          </p>
        </div>
      </footer>

      <Modal
        isOpen={Boolean(addressToDelete)}
        onClose={() => setAddressToDelete(null)}
        title="Remove Delivery Address"
        subtitle="Are you sure you want to delete this address from your saved address book?"
        type="danger"
        confirmText={busy ? "Removing..." : "Yes, Remove Address"}
        cancelText="Keep Address"
        isLoading={busy}
        onConfirm={confirmDeleteAddress}
      >
        {addressToDelete && (
          <div
            style={{
              background: "#f8faf9",
              padding: "14px",
              borderRadius: "10px",
              border: "1px solid #e5ece7",
            }}
          >
            <strong
              style={{
                display: "block",
                color: "#112e21",
                marginBottom: "4px",
              }}
            >
              {addressToDelete.fullName}
            </strong>
            <div
              style={{
                fontSize: "13px",
                color: "#4d6b5b",
                lineHeight: "1.5",
              }}
            >
              {addressToDelete.addressLine1}
              {addressToDelete.addressLine2 &&
                `, ${addressToDelete.addressLine2}`}
              <br />
              {addressToDelete.city}, {addressToDelete.state}{" "}
              {addressToDelete.postalCode}
              <br />
              Phone: {addressToDelete.phone}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
