import { useCallback, useEffect, useRef, useState } from "react";
import Modal from "../common/Modal.jsx";
import useDebouncedValue from "../../hooks/useDebouncedValue.js";
import { ADMIN_PRODUCTS_API, CATEGORIES_API } from "../../config/api.js";

export default function AdminProducts({ token, refreshKey = 0 }) {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [total, setTotal] = useState(0);
  const [allProductsCount, setAllProductsCount] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 350);
  const [activeSearch, setActiveSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef(null);

  const [productModal, setProductModal] = useState(null);
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [formData, setFormData] = useState({
    name: "",
    description: "",
    category: "",
    price: "",
    discountPrice: "",
    stock: "",
    images: [],
    highlights: [],
    isPublished: true,
  });

  const [highlightInput, setHighlightInput] = useState("");
  const [cropFile, setCropFile] = useState(null);
  const [cropZoom, setCropZoom] = useState(1);
  const [cropOffset, setCropOffset] = useState({ x: 0, y: 0 });
  const [uploadingImage, setUploadingImage] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const [stockTarget, setStockTarget] = useState(null);
  const [stockValue, setStockValue] = useState("");
  const [stockBusy, setStockBusy] = useState(false);
  const [stockError, setStockError] = useState("");

  const canvasRef = useRef(null);
  const fileInputRef = useRef(null);
  const multiFileInputRef = useRef(null);
  const [uploadProgress, setUploadProgress] = useState("");
  const [urlImageInput, setUrlImageInput] = useState("");

  useEffect(() => {
    const trimmed = debouncedSearch.trim();
    if (trimmed === activeSearch) return;
    setActiveSearch(trimmed);
    setPage(1);
  }, [debouncedSearch, activeSearch]);

  const fetchCategories = useCallback(async () => {
    try {
      const res = await fetch(CATEGORIES_API);
      if (res.ok) {
        const data = await res.json();
        setCategories(data.categories || []);
      }
    } catch {
      setCategories([]);
    }
  }, []);

  const fetchProducts = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setLoading(true);
    setError("");
    try {
      const queryParams = new URLSearchParams({
        page: String(page),
        limit: "8",
        q: activeSearch.trim(),
        category: categoryFilter,
        status: statusFilter,
      });

      const response = await fetch(`${ADMIN_PRODUCTS_API}?${queryParams.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });

      const data = await response.json().catch(() => ({}));
      if (requestId !== requestIdRef.current) return;
      if (!response.ok) {
        throw new Error(data.message || "Could not load products");
      }

      setProducts(data.products || []);
      setTotal(data.total || 0);
      setAllProductsCount(data.allProductsCount ?? data.total ?? 0);
      setTotalPages(data.totalPages || 1);
    } catch (err) {
      if (err?.name === "AbortError" || requestId !== requestIdRef.current) return;
      setError(err.message || "Network error. Please try again.");
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [token, page, activeSearch, categoryFilter, statusFilter]);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories, refreshKey]);

  useEffect(() => {
    fetchProducts();
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [fetchProducts, refreshKey]);

  function handleSearchSubmit(e) {
    e.preventDefault();
    const trimmed = search.trim();
    setPage(1);
    if (page === 1 && trimmed === activeSearch) {
      fetchProducts();
    } else {
      setActiveSearch(trimmed);
    }
  }

  function handleClearSearch() {
    setSearch("");
    setActiveSearch("");
    setPage(1);
  }

  function openCreateModal() {
    setFormData({
      name: "",
      description: "",
      category: categories[0]?._id || "",
      price: "",
      discountPrice: "",
      stock: "10",
      images: [],
      highlights: ["Air Purifying", "Easy Care"],
      isPublished: true,
    });
    setFormError("");
    setUrlImageInput("");
    setUploadProgress("");
    setProductModal({ mode: "create" });
  }

  function openEditModal(prod) {
    setFormData({
      name: prod.name || "",
      description: prod.description || "",
      category: prod.category?._id || prod.category || categories[0]?._id || "",
      price: prod.price !== undefined ? String(prod.price) : "",
      discountPrice: prod.discountPrice !== undefined ? String(prod.discountPrice) : "",
      stock: prod.stock !== undefined ? String(prod.stock) : "0",
      images: prod.images || [],
      highlights: prod.highlights || [],
      isPublished: prod.isPublished !== false,
    });
    setFormError("");
    setUrlImageInput("");
    setUploadProgress("");
    setProductModal({
      mode: "edit",
      id: prod._id,
      initialStock: prod.stock !== undefined ? Number(prod.stock) : 0,
      version: prod.__v,
    });
  }

  function handleAddHighlight() {
    const clean = highlightInput.trim();
    if (clean && !formData.highlights.includes(clean)) {
      setFormData({
        ...formData,
        highlights: [...formData.highlights, clean],
      });
      setHighlightInput("");
    }
  }

  function handleRemoveHighlight(index) {
    setFormData({
      ...formData,
      highlights: formData.highlights.filter((_, i) => i !== index),
    });
  }

  function handleFileSelect(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        setCropFile({ src: reader.result, img });
        setCropZoom(1);
        setCropOffset({ x: 0, y: 0 });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  }

  useEffect(() => {
    if (!cropFile || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const size = 360;
    canvas.width = size;
    canvas.height = size;

    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size, size);

    const img = cropFile.img;
    const scale = Math.max(size / img.width, size / img.height) * cropZoom;
    const w = img.width * scale;
    const h = img.height * scale;
    const x = (size - w) / 2 + cropOffset.x;
    const y = (size - h) / 2 + cropOffset.y;

    ctx.drawImage(img, x, y, w, h);
  }, [cropFile, cropZoom, cropOffset]);

  async function handleApplyCrop() {
    if (!canvasRef.current) return;
    setUploadingImage(true);

    try {
      const croppedBase64 = canvasRef.current.toDataURL("image/jpeg", 0.85);

      const response = await fetch(`${ADMIN_PRODUCTS_API}/upload-image`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ image: croppedBase64 }),
      });

      if (!response.ok) {
        throw new Error("Could not upload image");
      }

      const data = await response.json();
      setFormData((prev) => ({
        ...prev,
        images: [...prev.images, data.url],
      }));
      setCropFile(null);
    } catch (err) {
      setFormError("Failed to upload cropped image: " + err.message);
    } finally {
      setUploadingImage(false);
    }
  }

  function handleRemoveImage(index) {
    setFormData((prev) => ({
      ...prev,
      images: prev.images.filter((_, i) => i !== index),
    }));
  }

  async function handleDirectLocalUpload(e) {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    if (formData.images.length + files.length > 12) {
      setFormError("Maximum 12 product images allowed");
      e.target.value = "";
      return;
    }

    for (const f of files) {
      if (!f.type.startsWith("image/")) {
        setFormError("All selected files must be images (JPEG, PNG, WebP)");
        e.target.value = "";
        return;
      }
      if (f.size > 8 * 1024 * 1024) {
        setFormError("Each image must be under 8 MB");
        e.target.value = "";
        return;
      }
    }

    setUploadingImage(true);
    setUploadProgress(`Processing ${files.length} file(s)...`);
    setFormError("");

    try {
      const readPromises = files.map((file) => {
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error("Failed to read image file"));
          reader.readAsDataURL(file);
        });
      });

      const base64List = await Promise.all(readPromises);
      const uploadedUrls = [];

      for (let i = 0; i < base64List.length; i++) {
        setUploadProgress(`Uploading ${i + 1} of ${base64List.length} to Cloudinary...`);
        const response = await fetch(`${ADMIN_PRODUCTS_API}/upload-image`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ image: base64List[i] }),
        });

        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.message || `Failed to upload image ${i + 1}`);
        }

        const url = data.url || (Array.isArray(data.urls) ? data.urls[0] : null);
        if (url) {
          uploadedUrls.push(url);
        }
      }

      setFormData((prev) => ({
        ...prev,
        images: [...prev.images, ...uploadedUrls],
      }));
    } catch (err) {
      setFormError(err.message || "Failed to upload images from device");
    } finally {
      setUploadingImage(false);
      setUploadProgress("");
      e.target.value = "";
    }
  }

  function handleAddUrlImage() {
    const trimmed = urlImageInput.trim();
    if (!trimmed) return;
    if (!/^https?:\/\/[^\s]+$/i.test(trimmed) && !/^\/catalog\/products\/[a-z0-9-]+\.jpg$/.test(trimmed)) {
      setFormError("Please enter a valid image URL");
      return;
    }
    if (formData.images.length >= 12) {
      setFormError("Maximum 12 product images allowed");
      return;
    }
    setFormData((prev) => ({
      ...prev,
      images: [...prev.images, trimmed],
    }));
    setUrlImageInput("");
    setFormError("");
  }

  function handleMakeCover(index) {
    if (index === 0) return;
    setFormData((prev) => {
      const list = [...prev.images];
      const [item] = list.splice(index, 1);
      return { ...prev, images: [item, ...list] };
    });
  }

  async function handleSaveProduct(e) {
    e.preventDefault();
    setFormError("");

    if (!formData.name.trim() || formData.name.trim().length < 2) {
      setFormError("Product title must be at least 2 characters long");
      return;
    }

    if (!formData.category) {
      setFormError("Please select a valid botanical category");
      return;
    }

    const rawPrice = String(formData.price ?? "").trim();
    const priceNum = Number(rawPrice);
    if (rawPrice === "" || !Number.isFinite(priceNum) || priceNum < 0) {
      setFormError("Price must be a valid non-negative number");
      return;
    }

    const rawDiscount = String(formData.discountPrice ?? "").trim();
    const discountNum = rawDiscount === "" ? 0 : Number(rawDiscount);
    if (!Number.isFinite(discountNum) || discountNum < 0) {
      setFormError("Discount price must be a non-negative number");
      return;
    }
    if (discountNum > priceNum) {
      setFormError("Discount price cannot exceed the original price");
      return;
    }

    const rawStock = String(formData.stock ?? "").trim();
    const stockNum = Number(rawStock);
    if (rawStock === "" || !Number.isSafeInteger(stockNum) || stockNum < 0) {
      setFormError("Stock quantity must be a non-negative whole number");
      return;
    }

    if (!formData.images || formData.images.length === 0) {
      setFormError("At least one product image is required");
      return;
    }

    setFormBusy(true);

    try {
      const isEdit = productModal.mode === "edit";
      const url = isEdit ? `${ADMIN_PRODUCTS_API}/${productModal.id}` : ADMIN_PRODUCTS_API;
      const method = isEdit ? "PUT" : "POST";

      const { stock: _ignoredStock, ...restFormData } = formData;
      const payload = {
        ...restFormData,
        price: priceNum,
        discountPrice: discountNum,
      };
      if (!isEdit || stockNum !== productModal.initialStock) {
        payload.stock = stockNum;
      }
      if (isEdit && stockNum !== productModal.initialStock && productModal.version !== undefined) {
        payload.expectedVersion = productModal.version;
      }

      const response = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await response.json();

      if (!response.ok) {
        if (response.status === 409) {
          fetchProducts();
        }
        throw new Error(data.message || "Failed to save product");
      }

      setProductModal(null);
      fetchProducts();
    } catch (err) {
      setFormError(err.message || "Failed to save product");
    } finally {
      setFormBusy(false);
    }
  }

  async function handleTogglePublish(prod) {
    try {
      const response = await fetch(`${ADMIN_PRODUCTS_API}/${prod._id}/publish`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}` },
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || "Could not change publication status");
      }

      fetchProducts();
    } catch (err) {
      setError(err.message || "Could not change publication status");
    }
  }

  async function handleSaveQuickStock() {
    if (!stockTarget || stockBusy) return;
    const raw = String(stockValue ?? "").trim();
    const parsed = Number(raw);
    if (raw === "" || !Number.isSafeInteger(parsed) || parsed < 0) {
      setStockError("Enter a valid non-negative whole number");
      return;
    }
    setStockBusy(true);
    setStockError("");
    try {
      const response = await fetch(`${ADMIN_PRODUCTS_API}/${stockTarget._id}/stock`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          stock: parsed,
          ...(stockTarget.__v !== undefined ? { expectedVersion: stockTarget.__v } : {}),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setStockError(data.message || "Could not update stock");
        if (response.status === 409) {
          fetchProducts();
        }
        return;
      }
      setStockTarget(null);
      fetchProducts();
    } catch {
      setStockError("Network error updating stock");
    } finally {
      setStockBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleteBusy(true);

    try {
      const isCurrentlyDeleted = deleteTarget.isDeleted;
      const url = isCurrentlyDeleted
        ? `${ADMIN_PRODUCTS_API}/${deleteTarget._id}/restore`
        : `${ADMIN_PRODUCTS_API}/${deleteTarget._id}`;
      const method = isCurrentlyDeleted ? "PATCH" : "DELETE";

      const response = await fetch(url, {
        method,
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.message || "Failed to update product status");
      }

      setDeleteTarget(null);
      fetchProducts();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <div className="gl-admin-page-container">
      <div className="gl-admin-page-header">
        <div>
          <h2 className="gl-admin-page-title">Product Catalog Management</h2>
          <p className="gl-admin-page-sub">
            Add new living plant specimens, crop gallery photos, and manage inventory stock.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="gl-admin-primary-btn"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          <span>Add Product</span>
        </button>
      </div>

      <div className="gl-admin-filter-bar">
        <form onSubmit={handleSearchSubmit} className="gl-admin-search-wrap">
          <svg className="gl-admin-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="text"
            className="gl-admin-search-input"
            placeholder="Search products by title, botanical keyword..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {(search || activeSearch) && (
            <button
              type="button"
              className="gl-admin-clear-btn"
              onClick={handleClearSearch}
              title="Clear search"
            >
              ✕
            </button>
          )}
          <button type="submit" className="gl-admin-search-btn">
            Search
          </button>
        </form>

        <select
          className="gl-admin-select-filter"
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c._id} value={c._id}>
              {c.name}
            </option>
          ))}
        </select>

        <div className="gl-admin-filter-pills">
          <button
            type="button"
            className={`gl-admin-pill-btn ${statusFilter === "all" ? "active" : ""}`}
            onClick={() => {
              setStatusFilter("all");
              setPage(1);
            }}
          >
            All ({statusFilter === "all" && !activeSearch && !categoryFilter ? total : allProductsCount})
          </button>
          <button
            type="button"
            className={`gl-admin-pill-btn ${statusFilter === "published" ? "active" : ""}`}
            onClick={() => {
              setStatusFilter("published");
              setPage(1);
            }}
          >
            Published
          </button>
          <button
            type="button"
            className={`gl-admin-pill-btn ${statusFilter === "unpublished" ? "active" : ""}`}
            onClick={() => {
              setStatusFilter("unpublished");
              setPage(1);
            }}
          >
            Drafts
          </button>
          <button
            type="button"
            className={`gl-admin-pill-btn ${statusFilter === "deleted" ? "active" : ""}`}
            onClick={() => {
              setStatusFilter("deleted");
              setPage(1);
            }}
          >
            Soft-Deleted
          </button>
          <button
            type="button"
            className={`gl-admin-pill-btn ${statusFilter === "low_stock" ? "active" : ""}`}
            onClick={() => {
              setStatusFilter("low_stock");
              setPage(1);
            }}
          >
            Low Stock (≤5)
          </button>
          <button
            type="button"
            className={`gl-admin-pill-btn ${statusFilter === "out_of_stock" ? "active" : ""}`}
            onClick={() => {
              setStatusFilter("out_of_stock");
              setPage(1);
            }}
          >
            Out of Stock
          </button>
        </div>
      </div>

      {error && (
        <div className="gl-admin-error-banner" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="gl-admin-table-loader">
          <div className="gl-auth-guard-spinner" />
          <p>Loading catalog inventory...</p>
        </div>
      ) : error && products.length === 0 ? (
        <div className="gl-admin-empty-card">
          <h3>Could not load catalog inventory</h3>
          <p>{error}</p>
          <button type="button" onClick={fetchProducts} className="gl-admin-primary-btn">
            Retry
          </button>
        </div>
      ) : products.length === 0 ? (
        <div className="gl-admin-empty-card">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
          </svg>
          <h3>No products found</h3>
          <p>
            {search || activeSearch || categoryFilter || statusFilter !== "all"
              ? "No plant specimens match the selected filters. Try clearing filters."
              : "Start by cultivating your first plant listing."}
          </p>
          {search || activeSearch || categoryFilter || statusFilter !== "all" ? (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setActiveSearch("");
                setCategoryFilter("");
                setStatusFilter("all");
                setPage(1);
              }}
              className="gl-admin-secondary-btn"
            >
              Reset Filters
            </button>
          ) : (
            <button
              type="button"
              onClick={openCreateModal}
              className="gl-admin-primary-btn"
            >
              Add First Product
            </button>
          )}
        </div>
      ) : (
        <div className="gl-admin-table-card">
          <div className="gl-admin-table-wrap">
          <table className="gl-admin-table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Category</th>
                <th>Price</th>
                <th>Stock</th>
                <th>Status</th>
                <th style={{ textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {products.map((prod) => (
                <tr key={prod._id} className={prod.isDeleted ? "row-soft-deleted" : ""}>
                  <td>
                    <div className="gl-admin-table-item-cell">
                      <div className="gl-admin-prod-thumb">
                        <img
                          src={prod.images?.[0] || "/catalog/products/monstera-deliciosa.jpg"}
                          alt={prod.name}
                          onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.src = "/catalog/products/monstera-deliciosa.jpg";
                          }}
                        />
                      </div>
                      <div className="gl-admin-item-title-wrap">
                        <span className="gl-admin-item-title">{prod.name}</span>
                        <span className="gl-admin-item-sub">
                          {prod.images?.length || 0} photo(s)
                        </span>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span className="gl-admin-cat-chip">
                      {prod.category?.name || "Uncategorized"}
                    </span>
                  </td>
                  <td>
                    <div className="gl-admin-price-cell">
                      {prod.discountPrice > 0 && prod.discountPrice < prod.price ? (
                        <>
                          <span className="gl-admin-price-discount">₹{prod.discountPrice}</span>
                          <span className="gl-admin-price-original">₹{prod.price}</span>
                        </>
                      ) : (
                        <span className="gl-admin-price-normal">₹{prod.price}</span>
                      )}
                    </div>
                  </td>
                  <td>
                    <span
                      className={`gl-admin-stock-badge ${
                        prod.stock === 0
                          ? "stock-out"
                          : prod.stock <= 5
                          ? "stock-low"
                          : "stock-good"
                      }`}
                    >
                      {prod.stock === 0
                        ? "Out of Stock"
                        : prod.stock <= 5
                        ? `Only ${prod.stock} left`
                        : `${prod.stock} in stock`}
                    </span>
                  </td>
                  <td>
                    <div className="gl-admin-status-col">
                      {prod.isDeleted ? (
                        <span className="gl-admin-status-badge badge-deleted">
                          Deleted
                        </span>
                      ) : prod.isPublished ? (
                        <span className="gl-admin-status-badge badge-active">
                          Published
                        </span>
                      ) : (
                        <span className="gl-admin-status-badge badge-draft">
                          Draft (Hidden)
                        </span>
                      )}
                    </div>
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <div className="gl-admin-row-actions">
                      <button
                        type="button"
                        onClick={() => handleTogglePublish(prod)}
                        className={`gl-admin-action-btn ${
                          prod.isPublished ? "btn-unpublish" : "btn-publish"
                        }`}
                        title={prod.isPublished ? "Unpublish from catalog" : "Publish to catalog"}
                        disabled={prod.isDeleted}
                      >
                        {prod.isPublished ? "Unpublish" : "Publish"}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setStockTarget(prod);
                          setStockValue(String(prod.stock ?? 0));
                          setStockError("");
                        }}
                        className="gl-admin-action-btn btn-publish"
                        title="Adjust inventory stock"
                        disabled={prod.isDeleted}
                      >
                        Stock
                      </button>

                      <button
                        type="button"
                        onClick={() => openEditModal(prod)}
                        className="gl-admin-action-btn btn-edit"
                        title="Edit product"
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                        </svg>
                        <span>Edit</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setDeleteTarget(prod)}
                        className={`gl-admin-action-btn ${
                          prod.isDeleted ? "btn-restore" : "btn-delete"
                        }`}
                        title={prod.isDeleted ? "Restore product" : "Soft-delete product"}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          {prod.isDeleted ? (
                            <>
                              <path d="M3 12a9 9 0 0 1 15-6.7L21 8" />
                              <path d="M21 3v5h-5" />
                              <path d="M21 12a9 9 0 0 1-15 6.7L3 16" />
                              <path d="M3 21v-5h5" />
                            </>
                          ) : (
                            <>
                              <polyline points="3 6 5 6 21 6" />
                              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                            </>
                          )}
                        </svg>
                        <span>{prod.isDeleted ? "Restore" : "Delete"}</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>

          {totalPages > 1 && (
            <div className="gl-admin-pagination-footer">
              <span className="gl-admin-pagination-info">
                Page {Math.min(page, totalPages)} of {totalPages} ({total} total products)
              </span>
              <div className="gl-admin-pagination-controls">
                <button
                  type="button"
                  className="gl-admin-page-nav-btn"
                  disabled={Math.min(page, totalPages) <= 1}
                  onClick={() => setPage((p) => Math.max(1, Math.min(p, totalPages) - 1))}
                >
                  Previous
                </button>
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((num) => (
                  <button
                    key={num}
                    type="button"
                    className={`gl-admin-page-num-btn ${Math.min(page, totalPages) === num ? "active" : ""}`}
                    onClick={() => setPage(num)}
                  >
                    {num}
                  </button>
                ))}
                <button
                  type="button"
                  className="gl-admin-page-nav-btn"
                  disabled={Math.min(page, totalPages) >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {productModal && (
        <Modal
          isOpen={true}
          onClose={() => !formBusy && setProductModal(null)}
          title={productModal.mode === "create" ? "Add Botanical Product" : "Edit Botanical Product"}
          subtitle="Configure specimen details, crop high-resolution photos, and set pricing."
          type="info"
          confirmText={formBusy ? "Saving..." : productModal.mode === "create" ? "Publish Specimen" : "Save Changes"}
          cancelText="Cancel"
          isLoading={formBusy}
          maxWidth="640px"
          onConfirm={handleSaveProduct}
        >
          <form onSubmit={handleSaveProduct} className="gl-admin-modal-form">
            {formError && (
              <div className="gl-field-inline-error" style={{ marginBottom: "14px" }}>
                <span>{formError}</span>
              </div>
            )}

            <div className="gl-form-field">
              <label className="gl-form-label">Plant / Product Title *</label>
              <input
                type="text"
                className="gl-form-input"
                placeholder="e.g. Philodendron Pink Princess"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                required
                disabled={formBusy}
              />
            </div>

            <div className="gl-form-row-2">
              <div className="gl-form-field">
                <label className="gl-form-label">Category *</label>
                <select
                  className="gl-form-select"
                  value={formData.category}
                  onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                  required
                  disabled={formBusy}
                >
                  <option value="">Select Category</option>
                  {categories.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="gl-form-field">
                <label className="gl-form-label">Inventory Stock *</label>
                <input
                  type="number"
                  className="gl-form-input"
                  min="0"
                  placeholder="e.g. 15"
                  value={formData.stock}
                  onChange={(e) => setFormData({ ...formData, stock: e.target.value })}
                  required
                  disabled={formBusy}
                />
              </div>
            </div>

            <div className="gl-form-row-2">
              <div className="gl-form-field">
                <label className="gl-form-label">Regular Price (₹) *</label>
                <input
                  type="number"
                  className="gl-form-input"
                  min="0"
                  step="0.01"
                  placeholder="e.g. 1499"
                  value={formData.price}
                  onChange={(e) => setFormData({ ...formData, price: e.target.value })}
                  required
                  disabled={formBusy}
                />
              </div>

              <div className="gl-form-field">
                <label className="gl-form-label">Offer / Discount Price (₹)</label>
                <input
                  type="number"
                  className="gl-form-input"
                  min="0"
                  step="0.01"
                  placeholder="e.g. 1199 (optional)"
                  value={formData.discountPrice}
                  onChange={(e) => setFormData({ ...formData, discountPrice: e.target.value })}
                  disabled={formBusy}
                />
              </div>
            </div>

            <div className="gl-form-field">
              <label className="gl-form-label">Product Images (Cloudinary Stored) *</label>
              <input
                type="file"
                ref={multiFileInputRef}
                accept="image/png, image/jpeg, image/webp, image/jpg"
                multiple
                style={{ display: "none" }}
                onChange={handleDirectLocalUpload}
              />
              <input
                type="file"
                ref={fileInputRef}
                accept="image/png, image/jpeg, image/webp, image/jpg"
                style={{ display: "none" }}
                onChange={handleFileSelect}
              />
              <div className="gl-admin-image-upload-zone">
                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", justifyContent: "center" }}>
                  <button
                    type="button"
                    className="gl-admin-upload-pick-btn"
                    onClick={() => multiFileInputRef.current?.click()}
                    disabled={formBusy || uploadingImage}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ width: "16px", height: "16px" }}>
                      <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                      <circle cx="8.5" cy="8.5" r="1.5" />
                      <polyline points="21 15 16 10 5 21" />
                    </svg>
                    <span>
                      {uploadingImage ? (uploadProgress || "Uploading to Cloudinary...") : "Upload Images from Device"}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="gl-admin-secondary-btn"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={formBusy || uploadingImage}
                    title="Open image cropper for exact 1:1 framing"
                  >
                    <span>Crop & Upload Single Photo</span>
                  </button>
                </div>
                <span className="gl-admin-upload-hint">
                  Select single or multiple photos from your device to upload directly to Cloudinary.
                </span>
              </div>

              <div style={{ display: "flex", gap: "8px", marginTop: "10px" }}>
                <input
                  type="url"
                  className="gl-form-input"
                  placeholder="Or enter direct image URL (https://...)"
                  value={urlImageInput}
                  onChange={(e) => setUrlImageInput(e.target.value)}
                  disabled={formBusy || uploadingImage}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddUrlImage();
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={handleAddUrlImage}
                  className="gl-admin-secondary-btn"
                  disabled={formBusy || uploadingImage || !urlImageInput.trim()}
                  style={{ whiteSpace: "nowrap" }}
                >
                  Add URL
                </button>
              </div>

              {formData.images.length > 0 && (
                <div className="gl-admin-thumbs-grid">
                  {formData.images.map((imgUrl, index) => (
                    <div key={index} className="gl-admin-thumb-item">
                      <img src={imgUrl} alt={`Product ${index + 1}`} />
                      <button
                        type="button"
                        className="gl-admin-thumb-del-btn"
                        onClick={() => handleRemoveImage(index)}
                        title="Remove image"
                      >
                        ✕
                      </button>
                      {index === 0 ? (
                        <span className="gl-admin-cover-tag">Cover</span>
                      ) : (
                        <button
                          type="button"
                          className="gl-admin-cover-tag"
                          style={{ cursor: "pointer", border: "none", background: "#2563eb" }}
                          onClick={() => handleMakeCover(index)}
                          title="Set as main cover image"
                        >
                          Set Cover
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="gl-form-field">
              <label className="gl-form-label">Product Highlights (Key features)</label>
              <div className="gl-admin-highlight-input-row">
                <input
                  type="text"
                  className="gl-form-input"
                  placeholder="e.g. Low Light Tolerant, NASA Purifier"
                  value={highlightInput}
                  onChange={(e) => setHighlightInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddHighlight();
                    }
                  }}
                  disabled={formBusy}
                />
                <button
                  type="button"
                  onClick={handleAddHighlight}
                  className="gl-admin-secondary-btn"
                >
                  Add Tag
                </button>
              </div>

              {formData.highlights.length > 0 && (
                <div className="gl-admin-highlight-tags">
                  {formData.highlights.map((tag, idx) => (
                    <span key={idx} className="gl-admin-highlight-pill">
                      <span>{tag}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveHighlight(idx)}
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="gl-form-field">
              <label className="gl-form-label">Detailed Botanical Description *</label>
              <textarea
                className="gl-form-textarea"
                rows={4}
                placeholder="Care requirements, sunlight, watering schedule, vessel specifications..."
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                required
                disabled={formBusy}
              />
            </div>

            <div className="gl-form-field-checkbox">
              <input
                type="checkbox"
                id="isPublishedCheck"
                checked={formData.isPublished}
                onChange={(e) => setFormData({ ...formData, isPublished: e.target.checked })}
              />
              <label htmlFor="isPublishedCheck">
                Publish immediately to living sanctuary storefront
              </label>
            </div>
          </form>
        </Modal>
      )}

      {cropFile && (
        <Modal
          isOpen={true}
          onClose={() => !uploadingImage && setCropFile(null)}
          title="Crop & Resize Image Before Upload"
          subtitle="Adjust the zoom and positioning to ensure square architectural framing."
          type="info"
          confirmText={uploadingImage ? "Uploading to Cloud..." : "Crop & Save Image"}
          cancelText="Cancel"
          isLoading={uploadingImage}
          onConfirm={handleApplyCrop}
        >
          <div className="gl-admin-crop-container">
            <div className="gl-admin-crop-canvas-wrap">
              <canvas ref={canvasRef} className="gl-admin-crop-canvas" />
            </div>

            <div className="gl-admin-crop-controls">
              <div className="gl-admin-crop-control-row">
                <label>Zoom Level ({cropZoom.toFixed(1)}x)</label>
                <input
                  type="range"
                  min="1"
                  max="3"
                  step="0.1"
                  value={cropZoom}
                  onChange={(e) => setCropZoom(parseFloat(e.target.value))}
                />
              </div>

              <div className="gl-admin-crop-control-row">
                <label>Pan Horizontal ({cropOffset.x}px)</label>
                <input
                  type="range"
                  min="-150"
                  max="150"
                  value={cropOffset.x}
                  onChange={(e) => setCropOffset({ ...cropOffset, x: parseInt(e.target.value, 10) })}
                />
              </div>

              <div className="gl-admin-crop-control-row">
                <label>Pan Vertical ({cropOffset.y}px)</label>
                <input
                  type="range"
                  min="-150"
                  max="150"
                  value={cropOffset.y}
                  onChange={(e) => setCropOffset({ ...cropOffset, y: parseInt(e.target.value, 10) })}
                />
              </div>
            </div>
          </div>
        </Modal>
      )}

      {deleteTarget && (
        <Modal
          isOpen={true}
          onClose={() => !deleteBusy && setDeleteTarget(null)}
          title={deleteTarget.isDeleted ? "Restore Product" : "Soft-Delete Product"}
          subtitle={
            deleteTarget.isDeleted
              ? `Restore "${deleteTarget.name}". It will be reinstated to the inventory.`
              : `Soft-delete "${deleteTarget.name}". It will be hidden from the customer storefront.`
          }
          type={deleteTarget.isDeleted ? "safe" : "danger"}
          confirmText={deleteBusy ? "Processing..." : deleteTarget.isDeleted ? "Restore Product" : "Soft-Delete Product"}
          cancelText="Cancel"
          isLoading={deleteBusy}
          onConfirm={handleConfirmDelete}
        >
          <div style={{ background: "#f8faf9", padding: "14px", borderRadius: "10px", border: "1px solid #e5ece7" }}>
            <strong style={{ color: "#0f2e21" }}>{deleteTarget.name}</strong>
            <p style={{ margin: "4px 0 0 0", fontSize: "13px", color: "#546e60" }}>
              Current stock: {deleteTarget.stock} | Price: ₹{deleteTarget.price}
            </p>
          </div>
        </Modal>
      )}

      {stockTarget && (
        <Modal
          isOpen={true}
          onClose={() => !stockBusy && setStockTarget(null)}
          title={`Update Stock — ${stockTarget.name}`}
          subtitle="Set the available inventory count for this botanical specimen."
          type="safe"
          confirmText={stockBusy ? "Saving..." : "Update Stock"}
          cancelText="Cancel"
          isLoading={stockBusy}
          onConfirm={handleSaveQuickStock}
        >
          {stockError && (
            <p style={{ color: "#dc2626", fontWeight: 600, fontSize: "13px", marginTop: 0 }}>
              {stockError}
            </p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSaveQuickStock();
            }}
          >
            <label
              htmlFor="quick-stock-input"
              style={{ display: "block", fontSize: "13px", fontWeight: 700, marginBottom: "6px" }}
            >
              Available Stock Quantity
            </label>
            <input
              id="quick-stock-input"
              type="number"
              min="0"
              step="1"
              value={stockValue}
              onChange={(e) => setStockValue(e.target.value)}
              style={{
                width: "100%",
                boxSizing: "border-box",
                padding: "10px 12px",
                borderRadius: "9px",
                border: "1px solid #cbd5e1",
                fontSize: "14px",
              }}
            />
          </form>
        </Modal>
      )}
    </div>
  );
}
