import { useEffect, useState } from "react";
import Modal from "../Modal.jsx";

import { ADMIN_API } from "../../config/api.js";

const adminApiUrl = `${ADMIN_API}/categories`;

export default function AdminCategories({ token }) {
  const [categories, setCategories] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [categoryModal, setCategoryModal] = useState(null);
  const [formData, setFormData] = useState({ name: "", description: "", image: "" });
  const [formError, setFormError] = useState("");
  const [formBusy, setFormBusy] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  async function fetchCategories(overrideSearch, overridePage) {
    setLoading(true);
    setError("");
    try {
      const activeSearch = overrideSearch !== undefined ? overrideSearch : search;
      const activePage = overridePage !== undefined ? overridePage : page;
      const queryParams = new URLSearchParams({
        page: String(activePage),
        limit: "8",
        q: activeSearch.trim(),
        status: statusFilter,
      });

      const response = await fetch(`${adminApiUrl}?${queryParams.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!response.ok) {
        throw new Error("Could not load categories");
      }

      const data = await response.json();
      setCategories(data.categories || []);
      setTotal(data.total || 0);
      setTotalPages(data.totalPages || 1);
    } catch (err) {
      setError(err.message || "Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchCategories();
  }, [page, statusFilter]);

  function handleSearchSubmit(e) {
    e.preventDefault();
    setPage(1);
    fetchCategories();
  }

  function handleClearSearch() {
    setSearch("");
    setPage(1);
    fetchCategories("", 1);
  }

  function openCreateModal() {
    setFormData({ name: "", description: "", image: "" });
    setFormError("");
    setCategoryModal({ mode: "create" });
  }

  function openEditModal(cat) {
    setFormData({
      name: cat.name || "",
      description: cat.description || "",
      image: cat.image || "",
    });
    setFormError("");
    setCategoryModal({ mode: "edit", id: cat._id });
  }

  async function handleSaveCategory(e) {
    e.preventDefault();
    setFormError("");

    if (!formData.name.trim() || formData.name.trim().length < 2) {
      setFormError("Category name must be at least 2 characters long");
      return;
    }

    setFormBusy(true);

    try {
      const isEdit = categoryModal.mode === "edit";
      const url = isEdit ? `${adminApiUrl}/${categoryModal.id}` : adminApiUrl;
      const method = isEdit ? "PUT" : "POST";

      const response = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(formData),
      });

      const data = await response.json();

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
        ? `${adminApiUrl}/${deleteTarget._id}/restore`
        : `${adminApiUrl}/${deleteTarget._id}`;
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
          {search && (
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
            All ({total})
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
            {search
              ? "No categories matched your search criteria. Try a different query."
              : "Get started by adding your first plant category."}
          </p>
          {search ? (
            <button
              type="button"
              onClick={handleClearSearch}
              className="gl-admin-secondary-btn"
            >
              Clear Search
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

          {totalPages > 1 && (
            <div className="gl-admin-pagination-footer">
              <span className="gl-admin-pagination-info">
                Page {page} of {totalPages} ({total} total categories)
              </span>
              <div className="gl-admin-pagination-controls">
                <button
                  type="button"
                  className="gl-admin-page-nav-btn"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((num) => (
                  <button
                    key={num}
                    type="button"
                    className={`gl-admin-page-num-btn ${page === num ? "active" : ""}`}
                    onClick={() => setPage(num)}
                  >
                    {num}
                  </button>
                ))}
                <button
                  type="button"
                  className="gl-admin-page-nav-btn"
                  disabled={page >= totalPages}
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
              <label className="gl-form-label">Banner Image URL</label>
              <input
                type="url"
                className="gl-form-input"
                placeholder="/catalog/categories/indoor-plants.jpg or https://..."
                value={formData.image}
                onChange={(e) => setFormData({ ...formData, image: e.target.value })}
                disabled={formBusy}
              />
              {formData.image && (
                <div className="gl-admin-preview-img-wrap">
                  <img src={formData.image} alt="Preview" onError={(e) => (e.target.style.display = "none")} />
                </div>
              )}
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
          <div style={{ background: "#f8faf9", padding: "14px", borderRadius: "10px", border: "1px solid #e5ece7" }}>
            <strong style={{ color: "#0f2e21" }}>{deleteTarget.name}</strong>
            <p style={{ margin: "4px 0 0 0", fontSize: "13px", color: "#546e60" }}>
              Contains {deleteTarget.productCount || 0} associated plant specimen(s).
            </p>
          </div>
        </Modal>
      )}
    </div>
  );
}
