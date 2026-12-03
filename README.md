# 🌿 GreenLeaf - Botanical Sanctuary E-Commerce Platform

A modern, full-stack botanical e-commerce web application built with **React**, **Vite**, **Node.js**, **Express**, and **MongoDB Atlas**. Designed for high performance, transaction-safe order processing, seamless payments, and responsive botanical aesthetics.

---

## 📁 Project Architecture & Directory Structure

```text
Green-leaf(p)/
├── package.json                   # Root monorepo workspace scripts
├── README.md                      # Comprehensive project documentation
│
├── client/                        # Frontend (React + Vite + Vanilla CSS)
│   ├── index.html                 # Single-page application entry point
│   ├── vite.config.js             # Vite build configuration with alias '@'
│   └── src/
│       ├── main.jsx               # React DOM root entry
│       ├── App.jsx                # Application routing & lazy-loaded pages
│       ├── index.css              # Global styles & theme variables
│       │
│       ├── assets/                # Curated imagery & media assets
│       │   ├── categories/        # Botanical category thumbnails
│       │   └── products/          # High-resolution plant images
│       │
│       ├── components/            # Reusable modular UI components
│       │   ├── common/            # Shared components (Header, Modal, Logo, ProtectedRoute)
│       │   ├── auth/              # Authentication widgets (GoogleSignInModal)
│       │   └── admin/             # Admin modules (Categories, Products, Orders management)
│       │
│       ├── pages/                 # Full-screen routed views organized by domain
│       │   ├── shop/              # Customer storefront (Home, Shop, Details, Cart, Wishlist, Checkout, Orders)
│       │   ├── auth/              # Identity pages (Login, Register, ForgotPassword, ResetPassword, VerifyEmail)
│       │   ├── profile/           # User dashboard (Profile, EditProfile, ChangePassword, ChangeEmail, SavedAddresses)
│       │   └── admin/             # Administrator portal (AdminDashboard, AdminUsers)
│       │
│       ├── config/                # Environment-aware API URLs and endpoints
│       └── utils/                 # Frontend helpers (cachedFetch, orders, razorpayCheckout, googleAuth)
│
└── server/                        # Backend REST API (Node.js + Express + Mongoose)
    ├── server.js                  # Express application setup, middleware, webhooks & bootstrap
    ├── package.json               # Backend dependencies & test runners
    ├── config/                    # External service integrations (Cloudinary)
    ├── models/                    # MongoDB schemas (User, Product, Category, Cart, Order, Address, Wishlist)
    ├── controllers/               # Business logic handlers for API endpoints
    ├── routes/                    # Express routing tables (auth, shop, cart, orders, admin, addresses)
    ├── middleware/                # JWT authentication & role-based route protection
    ├── utils/                     # Backend utilities (catalog seeding, order service, PDF invoice generator)
    └── test/                      # Automated test suites (backend baseline & order lifecycle integration)
```

---

## ✨ Key Features & Capabilities

### 🛒 1. Customer Shopping Experience
- **Interactive Botanical Catalog:** Fast product search, category filtering, multi-factor sorting (Price, Name), and backend pagination.
- **Rich Product Details:** Multi-angle image galleries with interactive zoom, live stock availability, botanical care notes, and related recommendations.
- **Cart & Wishlist Synchronization:** Live stock quantity limits (up to 10 items), atomic price validation, single-click wishlist-to-cart migration, and optimistic UI updates.
- **Address Book:** Add, edit, remove, and select primary shipping destinations with state, pin code, and phone validations.

### 💳 2. Transaction-Safe Checkout & Payments
- **Multi-Payment Support:** Cash on Delivery (COD) and Razorpay online gateway integration.
- **Idempotent Order Creation:** Prevents duplicate orders through client-side idempotency keys and backend transaction locks.
- **Duplicate-Free Payment Retries:** If payment fails or drops, customers can retry payment directly on the existing order without reordering.
- **Real-Time Stock Conflict Resolution:** Handles race conditions where stock depletes during checkout, auto-cancelling safely and triggering automatic refunds.
- **PDF Invoices:** Dynamic PDF generation using PDFKit for delivered and confirmed orders.

### 🛡️ 3. Administrative Governance & Inventory
- **Real-Time Order Processing:** Manage orders through permitted status pipelines (`Pending` $\rightarrow$ `Confirmed` $\rightarrow$ `Shipped` $\rightarrow$ `Out for Delivery` $\rightarrow$ `Delivered` / `Cancelled`).
- **Return & Refund Audit:** Review customer return requests with mandatory reasons; accept or reject with automated stock replenishment.
- **Gateway Refund Synchronization:** One-click Razorpay refund retry and status synchronization (`/admin/orders/:id/refund-sync`).
- **Atomic Stock Management:** MongoDB transactions prevent overselling even under heavy concurrent traffic.

---

## 🚀 Getting Started

### Prerequisites
- **Node.js** (v20 or higher; tested on Node.js v26)
- **npm** (v9 or higher)
- **MongoDB Atlas** connection string (or local MongoDB replica set)

### Installation

1. **Install backend dependencies:**
   ```bash
   cd server
   npm install
   ```

2. **Install frontend dependencies:**
   ```bash
   cd ../client
   npm install
   ```

### Running the Application

From the root project directory:

```bash
# Start backend server (runs on http://localhost:5001)
npm run server:dev

# Start frontend development server (runs on http://localhost:5173)
npm run client:dev
```

---

## 🧪 Testing & Verification

The project includes automated regression tests for both frontend and backend:

```bash
# Run all automated tests (backend suites + frontend lint & build)
npm test

# Run backend baseline suite (Bcrypt, JWT, MongoDB Atlas, API Health, Performance Caching)
npm run server:test

# Run backend fixes & promotions suites
npm run server:test:fixes
npm run server:test:promotions

# Run frontend build & lint verification (Oxlint + Vite bundle)
npm run client:test

# Run transactional order lifecycle integration test (requires GREENLEAF_ORDERS_TEST_URI)
GREENLEAF_ORDERS_TEST_URI="mongodb://127.0.0.1:27017" npm run server:test:orders
```

---

## 🔒 Security & Performance Highlights
- **Password Security:** Salted Bcrypt password hashing ($2b$ with 10 rounds).
- **Session Tokens:** Stateless signed JWT with expiration policies and protected routes.
- **Asset Optimization:** Vite manual chunk splitting for `vendor-react` and optimized image assets.
- **Caching & Compression:** Server-side Gzip compression and client-side multi-tier memory caching for catalog endpoints.
