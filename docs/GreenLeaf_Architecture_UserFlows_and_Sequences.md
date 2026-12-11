# GreenLeaf Plant Shop — Architecture, User Flows, Sequence Diagrams & Module Specification

**Last Updated:** December 10, 2026  
**Live URL:** `https://greenleaf-plantshop.duckdns.org`  
**Stack:** React 19 (Vite 8), Express 5 (Node.js 22), MongoDB Atlas (18 Mongoose Models), Cloudinary, Razorpay, Nginx + Certbot + PM2 on AWS EC2.

---

## 1. Updated Module & Feature List

### Customer Storefront Modules
1. **Authentication & Account Security:** Email/password signup with OTP (`PendingRegistration`), login with HTTP-only JWT cookies, Google OAuth (ID token & access token support with account linking), OTP-verified forgot-password (`PasswordReset`), and OTP-verified email change (`EmailChange`).
2. **Profile & Address Book:** Profile editing, password updates, multi-address management (add/edit/delete/default address with Unicode support).
3. **Catalog & Discovery:** Dynamic home showcase, category filtering, price-range filtering, backend search, sorting, pagination, live rating badges, and promotional offer pricing.
4. **Product Details & Verified Reviews:** Multi-photo Cloudinary gallery, stock status, care details, verified-purchase star ratings and reviews, and 2-hour post-delivery review reminders.
5. **Cart & Wishlist:** Real-time stock validation, automatic downwards quantity adjustment to available stock, coupon/offer preview, and auto-removal from wishlist on add-to-cart.
6. **Checkout & Payments:** Cash on Delivery (COD), Razorpay (HMAC-SHA256 verified), GreenLeaf Wallet, zero-payable orders, and failed payment retry handling.
7. **Orders, Cancellations, Returns & Invoices:** Order history, status tracking, PDF invoice downloads, full-order and item-level cancellations, delivered-order return requests, and instant GreenLeaf Wallet refunds for paid orders.
8. **Real-Time Notifications:** In-app notification bell and pooled SMTP status emails.

### Admin Governance Modules
1. **Admin Dashboard & Live Alerts:** Store Revenue KPIs, executive charts, donut breakdowns, and persistent `AdminOrderNotification` alerts.
2. **Customer Management:** Search with instant clear-search refresh, pagination, and block/unblock with immediate session invalidation.
3. **Category & Product Management:** Full CRUD, soft-delete/restore, interactive image cropping, Cloudinary multi-image uploads, orphaned image cleanup, and product cost tracking.
4. **Offers & Coupons:** Product/category promotional offers and coupons with strict validation (`minOrderAmount > discountValue`, `userUsageLimit <= usageLimit`) and ReDoS-safe search.
5. **Order & Return Management:** Status transition controls, return request approval/rejection, automatic stock restoration, and refund destination tracking (`wallet`).
6. **Sales Analytics & Reporting:** Period filtering, partial return accounting (`Gross - Discounts - Product Refunds = Net Sales`), Finance Expense logging (`FinanceExpense`), CSV export, and table-formatted PDFKit sales reports.

---

## 2. User Flows

### Customer End-to-End User Flow
```mermaid
flowchart TD
    A["Visit GreenLeaf Storefront"] --> B{"Authenticated?"}
    B -- "No" --> C["Browse Catalog / Product Details"]
    C --> D["Sign Up (OTP) / Login / Google OAuth"]
    B -- "Yes" --> E["Browse, Search & Filter Plants"]
    D --> E
    E --> F["View Product Details & Verified Reviews"]
    F --> G["Add to Wishlist or Cart"]
    G --> H["Review Cart (Stock & Offer Revalidation)"]
    H --> I["Checkout: Select Address & Apply Coupon"]
    I --> J{"Payment Method"}
    J -- "COD" --> K["Order Confirmed"]
    J -- "Razorpay" --> L["Razorpay Modal & HMAC Verify"]
    L -- "Success" --> K
    L -- "Failed" --> M["Payment Failed Page -> Retry Payment"]
    J -- "GreenLeaf Wallet" --> N["Debit Wallet Balance"] --> K
    K --> O["Track Order & Download PDF Invoice"]
    O --> P{"Post-Order Action"}
    P -- "Cancel Item / Order" --> Q["Restore Stock & Credit Wallet (if Paid)"]
    P -- "Delivered -> Return" --> R["Submit Return Request -> Admin Review -> Wallet Refund"]
    P -- "Delivered (2h Later)" --> S["Receive Review Reminder -> Submit Rating & Review"]
```

### Admin Operations User Flow
```mermaid
flowchart TD
    A["Admin Login"] --> B["Admin Dashboard & Live Order Alerts"]
    B --> C["Catalog: Categories & Products (Crop + Cloudinary)"]
    B --> D["Promotions: Offers & Coupons"]
    B --> E["Users: Search, Block / Unblock"]
    B --> F["Orders & Returns: Status Updates & Refund Approval"]
    B --> G["Sales Analytics: Filter Date Range -> Export CSV / PDF"]
```

---

## 3. Sequence Diagrams

### 3.1 Authentication, OTP Verification & Google OAuth
```mermaid
sequenceDiagram
    actor User
    participant Client as React Client
    participant API as Express Auth API
    participant Google as Google OAuth
    participant DB as MongoDB Atlas
    participant SMTP as Nodemailer SMTP

    alt Email Registration with OTP
        User->>Client: Enter Name, Email, Password
        Client->>API: POST /api/auth/register
        API->>DB: Save PendingRegistration (hashed OTP + expiry)
        API->>SMTP: Send OTP Email
        API-->>Client: 200 OTP Sent
        User->>Client: Submit OTP
        Client->>API: POST /api/auth/verify-otp
        API->>DB: Verify OTP, Create User, Delete PendingRegistration
        API-->>Client: Set HTTP-only JWT Cookie
    else Google OAuth Sign-In
        User->>Client: Click Continue with Google
        Client->>Google: Authenticate & Receive Token
        Client->>API: POST /api/auth/google
        API->>Google: Verify ID / Access Token
        API->>DB: Find or Link User (check isBlocked)
        API-->>Client: Set HTTP-only JWT Cookie
    end
```

### 3.2 Checkout & Razorpay Payment Verification
```mermaid
sequenceDiagram
    actor Customer
    participant Client as React Client
    participant OrderAPI as Order Service
    participant DB as MongoDB Atlas
    participant RZP as Razorpay API

    Customer->>Client: Confirm Address, Coupon & Razorpay
    Client->>OrderAPI: POST /api/orders/razorpay/create
    OrderAPI->>DB: Revalidate Cart, Stock, Offers & Coupon Rules
    OrderAPI->>RZP: Create Razorpay Order
    RZP-->>OrderAPI: razorpay_order_id
    OrderAPI-->>Client: Return Order Payload
    Customer->>RZP: Complete Payment in Checkout Modal
    RZP-->>Client: payment_id, order_id, signature
    Client->>OrderAPI: POST /api/orders/razorpay/verify
    OrderAPI->>OrderAPI: Verify HMAC-SHA256 Signature
    OrderAPI->>DB: Deduct Stock, Save Order, Clear Cart, Create Notifications
    OrderAPI-->>Client: 201 Order Confirmed
```

### 3.3 Order/Item Cancellation & Return -> GreenLeaf Wallet Refund
```mermaid
sequenceDiagram
    actor Actor as Customer / Admin
    participant OrderAPI as Order Service
    participant DB as MongoDB Atlas
    participant Wallet as Wallet Collection
    participant Notify as Notifications & Email

    Actor->>OrderAPI: Cancel Paid Order/Item OR Approve Return
    OrderAPI->>DB: Validate Order Status & Prevent Duplicate Refund
    OrderAPI->>DB: Restore Product Stock
    OrderAPI->>Wallet: Credit Refund Amount & Append Ledger Transaction
    OrderAPI->>DB: Update Order (refundStatus=refunded, refundDestination=wallet)
    OrderAPI->>Notify: Push Real-Time Notification & Send Email
    OrderAPI-->>Actor: 200 Updated Order + Wallet Credit Confirmation
```

---

## 4. Development Timeline (5 Weeks)

| Week | Dates | Milestone | Key Deliverables |
| :--- | :--- | :--- | :--- |
| **Week 01** | Nov 1 – Nov 4, 2026 | Planning Week | Figma & Stitch UI/UX (31 screens), Database Design (18 Mongoose models), Postman API Collection (13 route modules), MVP Roadmap |
| **Week 02** | Nov 5 – Nov 19, 2026 | Development Week 1 | Auth (JWT, bcryptjs, OTP, Google OAuth), Profile & Address Book, Admin Foundation & Customer Management |
| **Week 03** | Nov 20 – Nov 28, 2026 | Development Week 2 | Catalog, Cloudinary Image Cropping, Offers & Coupons, Cart & Wishlist, Performance Caching & Indexing |
| **Week 04** | Nov 29 – Dec 7, 2026 | Development Week 3 | Checkout (COD, Razorpay, Wallet), Orders, Cancellations/Returns, Wallet Refunds, Reviews, Notifications, Sales Analytics (CSV/PDF) |
| **Week 05** | Dec 4 – Dec 10, 2026 | Hosting & Hardening | 20 Backend Test Suites, 7 Frontend Test Suites, Playwright Browser Flows, Security Hardening, AWS EC2 + Nginx + PM2 + GitHub Actions CI/CD |
