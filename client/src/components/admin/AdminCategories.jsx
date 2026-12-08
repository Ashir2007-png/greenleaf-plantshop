import { useCallback, useEffect, useRef, useState } from "react";
import Modal from "../common/Modal.jsx";
import useDebouncedSearch from "../../hooks/useDebouncedSearch.js";
import { ADMIN_CATEGORIES_API } from "../../config/api.js";

export default function AdminCategories({ token, refreshKey = 0 }) {
  const [categories, setCategories] = useState([]);
  const [total, setTotal] = useState(0);
  const [allCategoriesCount, setAllCategoriesCount] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [activeSearch, setActiveSearch] = useState("");
  const { value: search, update: setSearch, cancel: cancelSearch } = useDebouncedSearch((nextSearch) => {
    if (nextSearch === activeSearch) return;
    setActiveSearch(nextSearch);
    setPage(1);
  });
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef(null);

  const [categoryModal, setCategoryModal] = useState(null);
  const [formData, setFormData] = useState({ name: "", description: "", image: "" });
  const [formError, setFormError] = useState("");
  const [formBusy, setFormBusy] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const fileInputRef = useRef(null);

  async function handleFileSelect(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setFormError("Please select a valid image file (JPEG, PNG, WebP)");
      return;
    }

    if (file.size > 8 * 1024 * 1024) {
      setFormError("Image file size must be under 8 MB");
      return;
    }

    setUploadingImage(true);
    setFormError("");

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const response = await fetch(`${ADMIN_CATEGORIES_API}/upload-image`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ image: reader.result }),
        });

        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.message || "Failed to upload image");
        }

        setFormData((prev) => ({ ...prev, image: data.url }));
      } catch (err) {
        setFormError(err.message || "Failed to upload image");
      } finally {
        setUploadingImage(false);
      }
    };
    reader.onerror = () => {
      setFormError("Could not read local image file");
      setUploadingImage(false);
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  }

  const fetchCategories = useCallback(async () => {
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
        status: statusFilter,
      });

      const response = await fetch(`${ADMIN_CATEGORIES_API}?${queryParams.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });

      const data = await response.json().catch(() => ({}));
      if (requestId !== requestIdRef.current) return;
      if (!response.ok) {
        throw new Error(data.message || "Could not load categories");
      }

      setCategories(data.categories || []);
      setTotal(data.total || 0);
      setAllCategoriesCount(data.allCategoriesCount ?? data.total ?? 0);
      setTotalPages(data.totalPages || 1);
    } catch (err) {
      if (err?.name === "AbortError" || requestId !== requestIdRef.current) return;
      setError(err.message || "Network error. Please try again.");
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [token, page, activeSearch, statusFilter]);

  useEffect(() => {
    const requestId = ++requestIdRef.current;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    async function syncCategories() {
      try {
        const queryParams = new URLSearchParams({
          page: String(page),
          limit: "8",
          q: activeSearch.trim(),
          status: statusFilter,
        });

        const response = await fetch(`${ADMIN_CATEGORIES_API}?${queryParams.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });

        const data = await response.json().catch(() => ({}));
        if (requestId !== requestIdRef.current) return;
        if (!response.ok) {
          throw new Error(data.message || "Could not load categories");
        }

        setError("");
        setCategories(data.categories || []);
        setTotal(data.total || 0);
        setAllCategoriesCount(data.allCategoriesCount ?? data.total ?? 0);
        setTotalPages(data.totalPages || 1);
      } catch (err) {
        if (err?.name === "AbortError" || requestId !== requestIdRef.current) return;
        setError(err.message || "Network error. Please try again.");
      } finally {
        if (requestId === requestIdRef.current) setLoading(false);
      }
    }

    syncCategories();
    return () => {
      requestIdRef.current += 1;
      controller.abort();
    };
  }, [token, page, activeSearch, statusFilter, refreshKey]);

  function handleSearchSubmit(e) {
    e.preventDefault();
    cancelSearch();
    const trimmed = search.trim();
    setPage(1);
    if (page === 1 && trimmed === activeSearch) {
      fetchCategories();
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
    setFormData({ name: "", description: "", image: "" });
    setFormError("");
    setUploadingImage(false);
    setCategoryModal({ mode: "create" });
  }

  function openEditModal(cat) {
    setFormData({
      name: cat.name || "",
      description: cat.description || "",
      image: cat.image || "",
    });
    setFormError("");
    setUploadingImage(false);
    setCategoryModal({ mode: "edit", id: cat._id });
  }

  async function handleSaveCategory(e) {
    e.preventDefault();
    setFormError("");

    if (!formData.name.trim() || formData.name.trim().length < 2) {
      setFormError("Category name must be at least 2 characters long");
      return;
    }

    const cleanImage = typeof formData.image === "string" ? formData.image.trim() : "";
    if (cleanImage && !/^https?:\/\/[^\s]+$/i.test(cleanImage)) {
      setFormError("Enter a valid category image URL or upload an image");
      return;
    }

    setFormBusy(true);

    try {
      const isEdit = categoryModal.mode === "edit";
      const url = isEdit ? `${ADMIN_CATEGORIES_API}/${categoryModal.id}` : ADMIN_CATEGORIES_API;
      const method = isEdit ? "PUT" : "POST";

      const response = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ ...formData, image: cleanImage }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.message || "Failed to save category");
      }

      setCategoryModal(null);
      fetchCategories();
    } catch (err) {
      setFormError(err.message || "Failed to save category");
    } finally {
      setFormBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleteBusy(true);

    try {
      const isCurrentlyDeleted = deleteTarget.isDeleted;
      const url = isCurrentlyDeleted
        ? `${ADMIN_CATEGORIES_API}/${deleteTarget._id}/restore`
        : `${ADMIN_CATEGORIES_API}/${deleteTarget._id}`;
      const method = isCurrentlyDeleted ? "PATCH" : "DELETE";

      const response = await fetch(url, {
        method,
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.message || "Failed to update category status");
      }

      setDeleteTarget(null);
      fetchCategories();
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
          <h2 className="gl-admin-page-title">Category Management</h2>
          <p className="gl-admin-page-sub">
            Add, curate, search, and manage botanical collection categories.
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
          <span>Add Category</span>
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
            placeholder="Search categories by name or description..."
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

        <div className="gl-admin-filter-pills">
          <button
            type="button"
            className={`gl-admin-pill-btn ${statusFilter === "all" ? "active" : ""}`}
            onClick={() => {
              setStatusFilter("all");
              setPage(1);
            }}
          >
            All ({statusFilter === "all" && !activeSearch ? total : allCategoriesCount})
          </button>
          <button
            type="button"
            className={`gl-admin-pill-btn ${statusFilter === "active" ? "active" : ""}`}
            onClick={() => {
              setStatusFilter("active");
              setPage(1);
            }}
          >
            Active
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
          <p>Loading sanctuary categories...</p>
        </div>
      ) : error && categories.length === 0 ? (
        <div className="gl-admin-empty-card">
          <h3>Could not load categories</h3>
          <p>{error}</p>
          <button type="button" onClick={fetchCategories} className="gl-admin-primary-btn">
            Retry
          </button>
        </div>
      ) : categories.length === 0 ? (
        <div className="gl-admin-empty-card">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="7" height="7" rx="1" />
            <rect x="14" y="3" width="7" height="7" rx="1" />
            <rect x="14" y="14" width="7" height="7" rx="1" />
            <rect x="3" y="14" width="7" height="7" rx="1" />
          </svg>
          <h3>No categories found</h3>
          <p>
            {search || activeSearch || statusFilter !== "all"
              ? "No categories matched your search or status filter."
              : "Get started by adding your first plant category."}
          </p>
          {search || activeSearch || statusFilter !== "all" ? (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setActiveSearch("");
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
              Add First Category
            </button>
          )}
        </div>
      ) : (
        <div className="gl-admin-table-card">
          <div className="gl-admin-table-wrap">
          <table className="gl-admin-table">
            <thead>
              <tr>
                <th>Category</th>
                <th>Description</th>
                <th>Products</th>
                <th>Status</th>
                <th>Created</th>
                <th style={{ textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {categories.map((cat) => (
                <tr key={cat._id} className={cat.isDeleted ? "row-soft-deleted" : ""}>
                  <td>
                    <div className="gl-admin-table-item-cell">
                      <div className="gl-admin-cat-thumb">
                        {cat.image ? (
                          <img src={cat.image} alt={cat.name} />
                        ) : (
                          <span>{cat.name[0]?.toUpperCase()}</span>
                        )}
                      </div>
                      <div className="gl-admin-item-title-wrap">
                        <span className="gl-admin-item-title">{cat.name}</span>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span className="gl-admin-table-desc">
                      {cat.description || "No description provided"}
                    </span>
                  </td>
                  <td>
                    <span className="gl-admin-badge-count">
                      {cat.productCount || 0} plants
                    </span>
                  </td>
                  <td>
                    {cat.isDeleted ? (
                      <span className="gl-admin-status-badge badge-deleted">
                        Soft-Deleted
                      </span>
                    ) : (
                      <span className="gl-admin-status-badge badge-active">
                        Active
                      </span>
                    )}
                  </td>
                  <td>
                    <span className="gl-admin-table-date">
                      {new Date(cat.createdAt).toLocaleDateString()}
                    </span>
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <div className="gl-admin-row-actions">
                      <button
                        type="button"
                        onClick={() => openEditModal(cat)}
                        className="gl-admin-action-btn btn-edit"
                        title="Edit category"
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                        </svg>
                        <span>Edit</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setDeleteTarget(cat)}
                        className={`gl-admin-action-btn ${
                          cat.isDeleted ? "btn-restore" : "btn-delete"
                        }`}
                        title={cat.isDeleted ? "Restore category" : "Soft-delete category"}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          {cat.isDeleted ? (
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
                        <span>{cat.isDeleted ? "Restore" : "Delete"}</span>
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
                Page {Math.min(page, totalPages)} of {totalPages} ({total} total categories)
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

      {categoryModal && (
        <Modal
          isOpen={true}
          onClose={() => !formBusy && setCategoryModal(null)}
          title={categoryModal.mode === "create" ? "Add New Category" : "Edit Category"}
          subtitle="Define category title, banner image, and descriptive purpose."
          type="info"
          confirmText={formBusy ? "Saving..." : categoryModal.mode === "create" ? "Create Category" : "Save Changes"}
          cancelText="Cancel"
          isLoading={formBusy}
          onConfirm={handleSaveCategory}
        >
          <form onSubmit={handleSaveCategory} className="gl-admin-modal-form">
            {formError && (
              <div className="gl-field-inline-error" style={{ marginBottom: "14px" }}>
                <span>{formError}</span>
              </div>
            )}

            <div className="gl-form-field">
              <label className="gl-form-label">Category Name *</label>
              <input
                type="text"
                className="gl-form-input"
                placeholder="e.g. Rare Aroids"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                required
                disabled={formBusy}
              />
            </div>

            <div className="gl-form-field">
              <label className="gl-form-label">Category Image</label>
              <input
                type="file"
                ref={fileInputRef}
                accept="image/png, image/jpeg, image/webp, image/jpg"
                style={{ display: "none" }}
                onChange={handleFileSelect}
              />
              <div className="gl-admin-image-upload-zone">
                <button
                  type="button"
                  className="gl-admin-upload-pick-btn"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={formBusy || uploadingImage}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ width: "16px", height: "16px" }}>
                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                    <circle cx="8.5" cy="8.5" r="1.5" />
                    <polyline points="21 15 16 10 5 21" />
                  </svg>
                  <span>{uploadingImage ? "Uploading to Cloudinary..." : "Upload Image from Device"}</span>
                </button>
                <span className="gl-admin-upload-hint">
                  Select a local JPG, PNG, or WebP photo to store in Cloudinary.
                </span>
              </div>

              {formData.image && (
                <div style={{ position: "relative", marginTop: "10px" }}>
                  <div className="gl-admin-preview-img-wrap" style={{ maxHeight: "150px" }}>
                    <img src={formData.image} alt="Preview" onError={(e) => (e.target.style.display = "none")} />
                  </div>
                  <button
                    type="button"
                    className="gl-admin-thumb-del-btn"
                    onClick={() => setFormData({ ...formData, image: "" })}
                    title="Remove image"
                    style={{ position: "absolute", top: "8px", right: "8px" }}
                  >
                    ✕
                  </button>
                </div>
              )}

              <div style={{ marginTop: "10px" }}>
                <label className="gl-form-label" style={{ fontSize: "12px", color: "#64776a" }}>
                  Or Direct Image URL / Cloudinary Link
                </label>
                <input
                  type="url"
                  className="gl-form-input"
                  placeholder="https://res.cloudinary.com/..."
                  value={formData.image}
                  onChange={(e) => setFormData({ ...formData, image: e.target.value })}
                  disabled={formBusy || uploadingImage}
                />
              </div>
            </div>

            <div className="gl-form-field">
              <label className="gl-form-label">Description</label>
              <textarea
                className="gl-form-textarea"
                rows={3}
                placeholder="Describe the plant specimens or products in this botanical category..."
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                disabled={formBusy}
              />
            </div>
          </form>
        </Modal>
      )}

      {deleteTarget && (
        <Modal
          isOpen={true}
          onClose={() => !deleteBusy && setDeleteTarget(null)}
          title={deleteTarget.isDeleted ? "Restore Category" : "Soft-Delete Category"}
          subtitle={
            deleteTarget.isDeleted
              ? `Reactivate "${deleteTarget.name}" so products in this category can be visible to sanctuary customers.`
              : `Soft-delete "${deleteTarget.name}". Products inside this category will be hidden from customer listings.`
          }
          type={deleteTarget.isDeleted ? "safe" : "danger"}
          confirmText={deleteBusy ? "Processing..." : deleteTarget.isDeleted ? "Restore Category" : "Soft-Delete Category"}
          cancelText="Cancel"
          isLoading={deleteBusy}
          onConfirm={handleConfirmDelete}
        >
          <div style={{ background: "#f5f8f1", padding: "14px", borderRadius: "10px", border: "1px solid #e5ece7" }}>
            <strong style={{ color: "#183f2b" }}>{deleteTarget.name}</strong>
            <p style={{ margin: "4px 0 0 0", fontSize: "13px", color: "#546e60" }}>
              Contains {deleteTarget.productCount || 0} associated plant specimen(s).
            </p>
          </div>
        </Modal>
      )}
    </div>
  );
}
