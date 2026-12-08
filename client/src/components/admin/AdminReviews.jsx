import { useCallback, useEffect, useRef, useState } from "react";
import { ADMIN_REVIEWS_API } from "../../config/api.js";
import useDebouncedSearch from "../../hooks/useDebouncedSearch.js";
import { invalidateClientCache } from "../../utils/cachedFetch.js";
import "./AdminReviews.css";

function renderStars(rating) {
  const count = Math.max(0, Math.min(5, Math.round(Number(rating || 0))));
  return `${"★".repeat(count)}${"☆".repeat(5 - count)}`;
}

function formatDate(value) {
  if (!value) return "—";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(value));
  } catch {
    return "—";
  }
}

export default function AdminReviews({ token, refreshKey = 0 }) {
  const [reviews, setReviews] = useState([]);
  const [stats, setStats] = useState({
    allCount: 0,
    visibleCount: 0,
    hiddenCount: 0,
    deletedCount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState("");
  const { value: searchInput, update: setSearchInput } = useDebouncedSearch((nextSearch) => {
    if (nextSearch === searchQuery) return;
    setSearchQuery(nextSearch);
    setPage(1);
  });
  const [statusFilter, setStatusFilter] = useState("all");
  const [ratingFilter, setRatingFilter] = useState("");
  const [sortBy, setSortBy] = useState("recent");
  const [productFilter, setProductFilter] = useState(null);
  const [userFilter, setUserFilter] = useState(null);
  const [totalPages, setTotalPages] = useState(1);
  const [toast, setToast] = useState({ type: "", text: "" });
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef(null);

  const [hideModal, setHideModal] = useState(null);
  const [hideReason, setHideReason] = useState("");
  const [deleteModal, setDeleteModal] = useState(null);
  const [deleteReason, setDeleteReason] = useState("Violates community guidelines");
  const [busyId, setBusyId] = useState("");

  const fetchReviews = useCallback(async () => {
    if (!token) return;
    const requestId = ++requestIdRef.current;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: "10",
        status: statusFilter,
        sort: sortBy,
      });
      if (searchQuery) params.set("q", searchQuery);
      if (ratingFilter) params.set("rating", ratingFilter);
      if (productFilter?._id) params.set("productId", productFilter._id);
      if (userFilter?._id) params.set("userId", userFilter._id);

      const res = await fetch(`${ADMIN_REVIEWS_API}?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: controller.signal,
      });
      const data = await res.json();
      if (requestId !== requestIdRef.current) return;
      if (!res.ok) {
        throw new Error(data.message || "Could not load reviews");
      }
      setReviews(Array.isArray(data.reviews) ? data.reviews : []);
      setStats(
        data.stats || { allCount: 0, visibleCount: 0, hiddenCount: 0, deletedCount: 0 }
      );
      setTotalPages(data.totalPages || 1);
    } catch (err) {
      if (err?.name === "AbortError" || requestId !== requestIdRef.current) return;
      setToast({ type: "error", text: err.message || "Failed to load reviews" });
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [token, page, statusFilter, sortBy, searchQuery, ratingFilter, productFilter, userFilter]);

  useEffect(() => {
    if (!token) return;
    const requestId = ++requestIdRef.current;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    async function syncReviews() {
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: "10",
          status: statusFilter,
          sort: sortBy,
        });
        if (searchQuery) params.set("q", searchQuery);
        if (ratingFilter) params.set("rating", ratingFilter);
        if (productFilter?._id) params.set("productId", productFilter._id);
        if (userFilter?._id) params.set("userId", userFilter._id);

        const res = await fetch(`${ADMIN_REVIEWS_API}?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await res.json();
        if (requestId !== requestIdRef.current) return;
        if (!res.ok) {
          throw new Error(data.message || "Could not load reviews");
        }
        setReviews(Array.isArray(data.reviews) ? data.reviews : []);
        setStats(
          data.stats || { allCount: 0, visibleCount: 0, hiddenCount: 0, deletedCount: 0 }
        );
        setTotalPages(data.totalPages || 1);
      } catch (err) {
        if (err?.name === "AbortError" || requestId !== requestIdRef.current) return;
        setToast({ type: "error", text: err.message || "Failed to load reviews" });
      } finally {
        if (requestId === requestIdRef.current) setLoading(false);
      }
    }

    syncReviews();
    return () => {
      requestIdRef.current += 1;
      controller.abort();
    };
  }, [token, page, statusFilter, sortBy, searchQuery, ratingFilter, productFilter, userFilter, refreshKey]);

  const showNotice = (type, text) => {
    setToast({ type, text });
  };

  const handleModerate = async (reviewId, action, reason = "") => {
    setBusyId(reviewId);
    try {
      const res = await fetch(`${ADMIN_REVIEWS_API}/${reviewId}/moderate`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(action === "hide" ? { action, reason } : { action }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Could not update review visibility");
      }
      invalidateClientCache("/products");
      setHideModal(null);
      setHideReason("");
      showNotice(
        "success",
        action === "hide" ? "Review hidden from storefront." : "Review restored to storefront."
      );
      await fetchReviews();
    } catch (err) {
      showNotice("error", err.message || "Moderation failed");
    } finally {
      setBusyId("");
    }
  };

  const handleDeleteAbusive = async (reviewId) => {
    setBusyId(reviewId);
    try {
      const res = await fetch(`${ADMIN_REVIEWS_API}/${reviewId}`, {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ reason: deleteReason.trim() || "Removed for abusive content" }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Could not delete review");
      }
      invalidateClientCache("/products");
      setDeleteModal(null);
      showNotice("success", "Abusive review deleted and excluded from product ratings.");
      await fetchReviews();
    } catch (err) {
      showNotice("error", err.message || "Delete failed");
    } finally {
      setBusyId("");
    }
  };

  const handleRemoveImage = async (reviewId, imageUrl) => {
    if (!window.confirm("Remove this customer review photo permanently?")) return;
    setBusyId(reviewId);
    try {
      const res = await fetch(`${ADMIN_REVIEWS_API}/${reviewId}/images`, {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ imageUrl }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Could not remove photo");
      }
      invalidateClientCache("/products");
      showNotice("success", "Inappropriate photo removed.");
      await fetchReviews();
    } catch (err) {
      showNotice("error", err.message || "Failed to remove image");
    } finally {
      setBusyId("");
    }
  };

  return (
    <div className="gl-admin-reviews-page">
      {toast.text && (
        <div className={`gl-admin-rev-toast ${toast.type}`} role="status">
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast({ type: "", text: "" })}
            aria-label="Dismiss notification"
          >
            &times;
          </button>
        </div>
      )}

      <div className="gl-admin-stats-row">
        <div className="gl-admin-stat-card">
          <div className="gl-admin-stat-title">Total Reviews</div>
          <div className="gl-admin-stat-value">{stats.allCount}</div>
        </div>
        <div className="gl-admin-stat-card">
          <div className="gl-admin-stat-title">Publicly Visible</div>
          <div className="gl-admin-stat-value">{stats.visibleCount}</div>
        </div>
        <div className="gl-admin-stat-card">
          <div className="gl-admin-stat-title">Hidden by Moderation</div>
          <div className="gl-admin-stat-value">{stats.hiddenCount}</div>
        </div>
        <div className="gl-admin-stat-card">
          <div className="gl-admin-stat-title">Deleted Abusive</div>
          <div className="gl-admin-stat-value">{stats.deletedCount}</div>
        </div>
      </div>

      <div className="gl-admin-rev-policy-banner">
        Moderation Policy: Customer star ratings and review text are read-only to preserve store integrity. You can hide inappropriate reviews with a documented reason, remove offensive photos, or delete abusive reviews.
      </div>

      <div className="gl-admin-toolbar">
        <div className="gl-admin-toolbar-left">
          <input
            type="search"
            className="gl-admin-search-input"
            placeholder="Search by product, user, email, comment, or reason..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
          <select
            className="gl-admin-select"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by status"
          >
            <option value="all">All Statuses</option>
            <option value="visible">Visible</option>
            <option value="hidden">Hidden</option>
            <option value="deleted">Deleted</option>
          </select>
          <select
            className="gl-admin-select"
            value={ratingFilter}
            onChange={(e) => {
              setRatingFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by star rating"
          >
            <option value="">All Ratings</option>
            <option value="5">5 Stars</option>
            <option value="4">4 Stars</option>
            <option value="3">3 Stars</option>
            <option value="2">2 Stars</option>
            <option value="1">1 Star</option>
          </select>
          <select
            className="gl-admin-select"
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value);
              setPage(1);
            }}
            aria-label="Sort reviews"
          >
            <option value="recent">Most Recent</option>
            <option value="helpful">Most Helpful</option>
            <option value="highest">Highest Rating</option>
            <option value="lowest">Lowest Rating</option>
          </select>
        </div>

        {(productFilter || userFilter) && (
          <div className="gl-admin-active-filters">
            {productFilter && (
              <button
                type="button"
                className="gl-admin-filter-chip"
                onClick={() => {
                  setProductFilter(null);
                  setPage(1);
                }}
              >
                Product: {productFilter.name} &times;
              </button>
            )}
            {userFilter && (
              <button
                type="button"
                className="gl-admin-filter-chip"
                onClick={() => {
                  setUserFilter(null);
                  setPage(1);
                }}
              >
                User: {userFilter.name} &times;
              </button>
            )}
          </div>
        )}
      </div>

      {loading ? (
        <div className="gl-admin-rev-loading">Loading customer reviews...</div>
      ) : reviews.length === 0 ? (
        <div className="gl-admin-rev-empty">
          No customer reviews match the active filters.
        </div>
      ) : (
        <div className="gl-admin-rev-list">
          {reviews.map((review) => {
            const statusClass = review.isDeleted
              ? "deleted"
              : review.isHidden
              ? "hidden"
              : "visible";
            const statusText = review.isDeleted
              ? "Deleted"
              : review.isHidden
              ? "Hidden"
              : "Visible";
            return (
              <div key={review._id} className="gl-admin-rev-card">
                <div className="gl-admin-rev-card-head">
                  <div className="gl-admin-rev-entities">
                    {review.product && (
                      <button
                        type="button"
                        className="gl-admin-rev-entity-btn"
                        onClick={() => {
                          setProductFilter({ _id: review.product._id, name: review.product.name });
                          setPage(1);
                        }}
                        title="Filter reviews for this product"
                      >
                        {review.product.image && (
                          <img src={review.product.image} alt={review.product.name} />
                        )}
                        <div>
                          <strong>{review.product.name}</strong>
                          <span>
                            Avg {Number(review.product.rating || 0).toFixed(1)} ({review.product.reviews || 0})
                          </span>
                        </div>
                      </button>
                    )}

                    {review.user && (
                      <button
                        type="button"
                        className="gl-admin-rev-user-btn"
                        onClick={() => {
                          setUserFilter({ _id: review.user._id, name: review.user.name });
                          setPage(1);
                        }}
                        title="Filter reviews by this customer"
                      >
                        <strong>{review.user.name}</strong>
                        <span>{review.user.email}</span>
                      </button>
                    )}
                  </div>

                  <div className="gl-admin-rev-status-wrap">
                    <span className="gl-admin-rev-stars" title="Customer rating (read-only)">
                      {renderStars(review.rating)} ({review.rating}/5)
                    </span>
                    <span className={`gl-admin-rev-badge ${statusClass}`}>{statusText}</span>
                  </div>
                </div>

                <div className="gl-admin-rev-body">
                  {review.title && <h4>{review.title}</h4>}
                  <p>{review.comment}</p>
                  {review.isHidden && review.hiddenReason && !review.isDeleted && (
                    <div className="gl-admin-rev-reason-box">
                      Hidden reason: {review.hiddenReason}
                    </div>
                  )}
                  {review.isDeleted && review.deletedReason && (
                    <div className="gl-admin-rev-reason-box deleted">
                      Deletion reason: {review.deletedReason}
                    </div>
                  )}
                </div>

                {Array.isArray(review.images) && review.images.length > 0 && (
                  <div className="gl-admin-rev-photos">
                    {review.images.map((url, idx) => (
                      <div key={`${review._id}-photo-${idx}`} className="gl-admin-rev-photo-item">
                        <a href={url} target="_blank" rel="noreferrer">
                          <img src={url} alt={`Review upload ${idx + 1}`} />
                        </a>
                        <button
                          type="button"
                          className="gl-admin-rev-photo-del"
                          disabled={busyId === review._id}
                          onClick={() => handleRemoveImage(review._id, url)}
                          title="Remove inappropriate photo"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="gl-admin-rev-card-foot">
                  <div className="gl-admin-rev-meta">
                    <span>Created: {formatDate(review.createdAt)}</span>
                    {review.editedAt && <span>Edited: {formatDate(review.editedAt)}</span>}
                    <span>Helpful: {review.helpfulCount}</span>
                    <span>Not Helpful: {review.notHelpfulCount}</span>
                  </div>

                  {!review.isDeleted && (
                    <div className="gl-admin-rev-actions">
                      {review.isHidden ? (
                        <button
                          type="button"
                          className="gl-admin-btn-secondary"
                          disabled={busyId === review._id}
                          onClick={() => handleModerate(review._id, "unhide")}
                        >
                          Unhide Review
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="gl-admin-btn-warning"
                          disabled={busyId === review._id}
                          onClick={() => {
                            setHideModal(review);
                            setHideReason("");
                          }}
                        >
                          Hide Review
                        </button>
                      )}
                      <button
                        type="button"
                        className="gl-admin-btn-danger"
                        disabled={busyId === review._id}
                        onClick={() => {
                          setDeleteModal(review);
                          setDeleteReason("Abusive or spam review content");
                        }}
                      >
                        Delete Abusive
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className="gl-admin-rev-pagination">
          <button
            type="button"
            className="gl-admin-btn-secondary"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </button>
          <span>
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            className="gl-admin-btn-secondary"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            Next
          </button>
        </div>
      )}

      {hideModal && (
        <div className="gl-admin-rev-modal-backdrop" onClick={() => setHideModal(null)}>
          <div className="gl-admin-rev-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Hide Review from Storefront</h3>
            <p>
              Provide a clear moderation reason (visible to the author and excluded from average product rating calculations).
            </p>
            <textarea
              rows={3}
              maxLength={300}
              placeholder="e.g., Contains spam links or off-topic remarks"
              value={hideReason}
              onChange={(e) => setHideReason(e.target.value)}
            />
            <div className="gl-admin-rev-modal-actions">
              <button
                type="button"
                className="gl-admin-btn-secondary"
                onClick={() => setHideModal(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="gl-admin-btn-warning"
                disabled={busyId === hideModal._id || hideReason.trim().length < 3}
                onClick={() => handleModerate(hideModal._id, "hide", hideReason.trim())}
              >
                {busyId === hideModal._id ? "Hiding..." : "Confirm Hide"}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteModal && (
        <div className="gl-admin-rev-modal-backdrop" onClick={() => setDeleteModal(null)}>
          <div className="gl-admin-rev-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Delete Abusive Review</h3>
            <p>
              This removes the review from public visibility and recalculates the product average rating while blocking repeat spam by this account on this product.
            </p>
            <textarea
              rows={3}
              maxLength={300}
              placeholder="Deletion reason"
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
            />
            <div className="gl-admin-rev-modal-actions">
              <button
                type="button"
                className="gl-admin-btn-secondary"
                onClick={() => setDeleteModal(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="gl-admin-btn-danger"
                disabled={busyId === deleteModal._id}
                onClick={() => handleDeleteAbusive(deleteModal._id)}
              >
                {busyId === deleteModal._id ? "Deleting..." : "Confirm Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
