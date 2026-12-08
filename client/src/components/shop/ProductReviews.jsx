import { useCallback, useEffect, useRef, useState } from "react";
import { PRODUCTS_API, REVIEWS_API } from "../../config/api.js";
import { getAuthToken, getStoredUser } from "../../utils/auth.js";
import { invalidateClientCache } from "../../utils/cachedFetch.js";
import { navigateTo } from "../../utils/navigation.js";
import "./ProductReviews.css";

function StarIcon({ filled, size = 16 }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={filled ? "gl-star-svg filled" : "gl-star-svg"}
      aria-hidden="true"
    >
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  );
}

function StarRow({ rating, size = 15 }) {
  const rounded = Math.round(Number(rating || 0));
  return (
    <span className="gl-star-row" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <StarIcon key={star} filled={star <= rounded} size={size} />
      ))}
    </span>
  );
}

function formatReviewDate(value) {
  if (!value) return "";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(value));
  } catch {
    return "";
  }
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read selected file"));
    reader.readAsDataURL(file);
  });
}

export default function ProductReviews({ productId, onSummaryChange }) {
  const token = getAuthToken();
  const storedUser = getStoredUser();

  const [summary, setSummary] = useState({
    rating: 0,
    totalReviews: 0,
    breakdown: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
  });
  const [reviews, setReviews] = useState([]);
  const [myReview, setMyReview] = useState(null);
  const [eligibility, setEligibility] = useState({ canReview: false, reason: "" });
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0, limit: 6 });

  const [sortBy, setSortBy] = useState("recent");
  const [ratingFilter, setRatingFilter] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [statusError, setStatusError] = useState("");
  const [feedback, setFeedback] = useState({ type: "", text: "" });

  const [showForm, setShowForm] = useState(false);
  const [editingReviewId, setEditingReviewId] = useState(null);
  const [formRating, setFormRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [formTitle, setFormTitle] = useState("");
  const [formComment, setFormComment] = useState("");
  const [formImages, setFormImages] = useState([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState("");
  const [votingId, setVotingId] = useState("");
  const [lightboxImage, setLightboxImage] = useState("");

  const onSummaryChangeRef = useRef(onSummaryChange);
  useEffect(() => {
    onSummaryChangeRef.current = onSummaryChange;
  }, [onSummaryChange]);

  const notifyParentSummary = useCallback((nextSummary) => {
    if (typeof onSummaryChangeRef.current === "function" && nextSummary) {
      onSummaryChangeRef.current(nextSummary);
    }
  }, []);

  const loadReviews = useCallback(async () => {
    if (!productId) return;
    setLoading(true);
    setStatusError("");
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: "6",
        sort: sortBy,
      });
      if (ratingFilter) {
        params.set("rating", String(ratingFilter));
      }
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`${PRODUCTS_API}/${productId}/reviews?${params.toString()}`, {
        headers,
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Could not load reviews");
      }
      setSummary(
        data.summary || { rating: 0, totalReviews: 0, breakdown: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } }
      );
      setReviews(Array.isArray(data.reviews) ? data.reviews : []);
      setMyReview(data.myReview || null);
      setEligibility(data.eligibility || { canReview: false, reason: "" });
      setPagination(data.pagination || { page: 1, totalPages: 1, total: 0, limit: 6 });
      notifyParentSummary(data.summary);
    } catch (err) {
      setStatusError(err.message || "Failed to load reviews");
    } finally {
      setLoading(false);
    }
  }, [productId, page, sortBy, ratingFilter, token, notifyParentSummary]);

  useEffect(() => {
    if (!productId) return;
    let active = true;
    async function syncReviews() {
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: "6",
          sort: sortBy,
        });
        if (ratingFilter) {
          params.set("rating", String(ratingFilter));
        }
        const headers = token ? { Authorization: `Bearer ${token}` } : {};
        const res = await fetch(`${PRODUCTS_API}/${productId}/reviews?${params.toString()}`, {
          headers,
          cache: "no-store",
        });
        const data = await res.json();
        if (!active) return;
        if (!res.ok) {
          throw new Error(data.message || "Could not load reviews");
        }
        setSummary(
          data.summary || { rating: 0, totalReviews: 0, breakdown: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } }
        );
        setReviews(Array.isArray(data.reviews) ? data.reviews : []);
        setMyReview(data.myReview || null);
        setEligibility(data.eligibility || { canReview: false, reason: "" });
        setPagination(data.pagination || { page: 1, totalPages: 1, total: 0, limit: 6 });
        setStatusError("");
        notifyParentSummary(data.summary);
      } catch (err) {
        if (active) setStatusError(err.message || "Failed to load reviews");
      } finally {
        if (active) setLoading(false);
      }
    }
    syncReviews();
    return () => {
      active = false;
    };
  }, [productId, page, sortBy, ratingFilter, token, notifyParentSummary]);

  const openCreateForm = () => {
    setEditingReviewId(null);
    setFormRating(5);
    setHoverRating(0);
    setFormTitle("");
    setFormComment("");
    setFormImages([]);
    setFeedback({ type: "", text: "" });
    setShowForm(true);
  };

  const openEditForm = (review) => {
    setEditingReviewId(review._id);
    setFormRating(review.rating);
    setHoverRating(0);
    setFormTitle(review.title || "");
    setFormComment(review.comment || "");
    setFormImages(Array.isArray(review.images) ? [...review.images] : []);
    setFeedback({ type: "", text: "" });
    setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingReviewId(null);
  };

  const handleImageSelect = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    if (!token) {
      navigateTo("/login");
      return;
    }

    const remainingSlots = 4 - formImages.length;
    if (remainingSlots <= 0) {
      setFeedback({ type: "error", text: "Maximum 4 photos allowed per review." });
      return;
    }

    const toUpload = files.slice(0, remainingSlots);
    setUploadingImage(true);
    setFeedback({ type: "", text: "" });

    try {
      const uploadedUrls = [];
      for (const file of toUpload) {
        if (!["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(file.type)) {
          throw new Error("Only JPEG, PNG, or WebP images are supported.");
        }
        if (file.size > 5 * 1024 * 1024) {
          throw new Error(`"${file.name}" exceeds the 5 MB limit.`);
        }
        const dataUrl = await fileToDataUrl(file);
        const res = await fetch(`${REVIEWS_API}/upload-image`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ image: dataUrl }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.message || "Could not upload image");
        }
        if (data.url) {
          uploadedUrls.push(data.url);
        }
      }
      setFormImages((prev) => [...prev, ...uploadedUrls].slice(0, 4));
    } catch (err) {
      setFeedback({ type: "error", text: err.message || "Image upload failed" });
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!token) {
      navigateTo("/login");
      return;
    }
    const cleanComment = formComment.trim();
    if (cleanComment.length < 5) {
      setFeedback({ type: "error", text: "Please write at least 5 characters in your review." });
      return;
    }

    setSubmitting(true);
    setFeedback({ type: "", text: "" });
    try {
      const endpoint = editingReviewId
        ? `${REVIEWS_API}/${editingReviewId}`
        : `${PRODUCTS_API}/${productId}/reviews`;
      const method = editingReviewId ? "PUT" : "POST";

      const res = await fetch(endpoint, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          rating: formRating,
          title: formTitle.trim(),
          comment: cleanComment,
          images: formImages,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Could not save review");
      }
      invalidateClientCache("/products");
      setShowForm(false);
      setEditingReviewId(null);
      setPage(1);
      setFeedback({
        type: "success",
        text: editingReviewId ? "Your review has been updated." : "Thank you! Your review is live.",
      });
      await loadReviews();
    } catch (err) {
      setFeedback({ type: "error", text: err.message || "Failed to save review" });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteOwnReview = async (reviewId) => {
    if (!token || !reviewId) return;
    if (!window.confirm("Delete your review permanently?")) return;
    setDeletingId(reviewId);
    setFeedback({ type: "", text: "" });
    try {
      const res = await fetch(`${REVIEWS_API}/${reviewId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Could not delete review");
      }
      invalidateClientCache("/products");
      setShowForm(false);
      setEditingReviewId(null);
      setPage(1);
      setFeedback({ type: "success", text: "Your review was deleted." });
      await loadReviews();
    } catch (err) {
      setFeedback({ type: "error", text: err.message || "Failed to delete review" });
    } finally {
      setDeletingId("");
    }
  };

  const handleVote = async (reviewId, vote) => {
    if (!token) {
      navigateTo("/login");
      return;
    }
    setVotingId(reviewId);
    setFeedback({ type: "", text: "" });
    try {
      const res = await fetch(`${REVIEWS_API}/${reviewId}/vote`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ vote }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Could not record vote");
      }
      setReviews((prev) =>
        prev.map((item) =>
          item._id === reviewId
            ? {
                ...item,
                helpfulCount: data.helpfulCount,
                notHelpfulCount: data.notHelpfulCount,
                userVote: data.userVote,
              }
            : item
        )
      );
      setMyReview((prev) =>
        prev && prev._id === reviewId
          ? {
              ...prev,
              helpfulCount: data.helpfulCount,
              notHelpfulCount: data.notHelpfulCount,
              userVote: data.userVote,
            }
          : prev
      );
    } catch (err) {
      setFeedback({ type: "error", text: err.message || "Vote failed" });
    } finally {
      setVotingId("");
    }
  };

  const totalReviews = Number(summary.totalReviews || 0);
  const averageDisplay = totalReviews > 0 ? Number(summary.rating || 0).toFixed(1) : "0.0";
  const displayedRating = hoverRating || formRating;

  return (
    <section id="product-reviews" className="gl-reviews-section" aria-label="Customer Reviews">
      <div className="gl-reviews-header">
        <div>
          <span className="gl-reviews-kicker">Verified Customer Feedback</span>
          <h2 className="gl-reviews-heading">Ratings & Reviews</h2>
        </div>

        {!token ? (
          <button type="button" className="gl-rev-btn-outline" onClick={() => navigateTo("/login")}>
            Sign in to Review
          </button>
        ) : eligibility.canReview && !myReview && !showForm ? (
          <button type="button" className="gl-rev-btn-primary" onClick={openCreateForm}>
            Write a Review
          </button>
        ) : null}
      </div>

      {feedback.text && (
        <div
          className={`gl-rev-alert ${feedback.type === "error" ? "error" : "success"}`}
          role="status"
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            className="gl-rev-alert-close"
            onClick={() => setFeedback({ type: "", text: "" })}
            aria-label="Dismiss message"
          >
            &times;
          </button>
        </div>
      )}

      <div className="gl-reviews-overview-grid">
        <div className="gl-reviews-score-card">
          <div className="gl-reviews-score-big">{averageDisplay}</div>
          <StarRow rating={summary.rating} size={20} />
          <p className="gl-reviews-score-count">
            {totalReviews === 0
              ? "No ratings yet"
              : `Based on ${totalReviews} ${totalReviews === 1 ? "review" : "reviews"}`}
          </p>
        </div>

        <div className="gl-reviews-breakdown-card">
          {[5, 4, 3, 2, 1].map((star) => {
            const count = Number(summary.breakdown?.[star] || 0);
            const pct = totalReviews > 0 ? Math.round((count / totalReviews) * 100) : 0;
            const isSelected = String(ratingFilter) === String(star);
            return (
              <button
                key={star}
                type="button"
                className={`gl-breakdown-row ${isSelected ? "active" : ""}`}
                onClick={() => {
                  setRatingFilter((prev) => (prev === String(star) ? "" : String(star)));
                  setPage(1);
                }}
              >
                <span className="gl-breakdown-star">{star} &#9733;</span>
                <span className="gl-breakdown-track">
                  <span className="gl-breakdown-fill" style={{ width: `${pct}%` }} />
                </span>
                <span className="gl-breakdown-pct">
                  {count} ({pct}%)
                </span>
              </button>
            );
          })}
        </div>

        <div className="gl-reviews-eligibility-card">
          {!token ? (
            <>
              <h3>Purchased this plant?</h3>
              <p>Sign in with your account to share your experience and upload photos.</p>
              <button type="button" className="gl-rev-btn-primary" onClick={() => navigateTo("/login")}>
                Log In to Write a Review
              </button>
            </>
          ) : myReview ? (
            myReview.isDeleted || myReview.isHidden ? (
              <div className="gl-mod-notice">
                <span className="gl-mod-badge">Moderation Notice</span>
                <p>
                  {myReview.isDeleted
                    ? "Your review was removed by our moderation team."
                    : "Your review is currently hidden from public view."}
                </p>
                {(myReview.deletedReason || myReview.hiddenReason) && (
                  <p className="gl-mod-reason">
                    Reason: {myReview.deletedReason || myReview.hiddenReason}
                  </p>
                )}
              </div>
            ) : (
              <>
                <span className="gl-own-pill">You reviewed this item</span>
                <div className="gl-own-mini-rating">
                  <StarRow rating={myReview.rating} size={15} />
                  <span>{myReview.rating}.0 / 5</span>
                </div>
                <p className="gl-own-snippet">{myReview.title || myReview.comment}</p>
                <div className="gl-own-actions">
                  <button
                    type="button"
                    className="gl-rev-btn-outline"
                    onClick={() => openEditForm(myReview)}
                  >
                    Edit Review
                  </button>
                  <button
                    type="button"
                    className="gl-rev-btn-danger-outline"
                    onClick={() => handleDeleteOwnReview(myReview._id)}
                    disabled={deletingId === myReview._id}
                  >
                    {deletingId === myReview._id ? "Deleting..." : "Delete"}
                  </button>
                </div>
              </>
            )
          ) : eligibility.canReview ? (
            <>
              <span className="gl-verified-chip">Verified Delivery Eligible</span>
              <h3>Share your thoughts</h3>
              <p>Help fellow plant lovers by rating quality, health, and packaging.</p>
              {!showForm && (
                <button type="button" className="gl-rev-btn-primary" onClick={openCreateForm}>
                  Write a Review
                </button>
              )}
            </>
          ) : (
            <>
              <h3>Review Eligibility</h3>
              <p className="gl-eligibility-reason">
                {eligibility.reason ||
                  "Only customers who purchased and received this item can submit a review."}
              </p>
            </>
          )}
        </div>
      </div>

      {showForm && (
        <form className="gl-review-form-card" onSubmit={handleSubmit}>
          <div className="gl-review-form-head">
            <h3>{editingReviewId ? "Edit Your Review" : "Write a Review"}</h3>
            <button type="button" className="gl-rev-link-btn" onClick={closeForm}>
              Cancel
            </button>
          </div>

          <div className="gl-form-field">
            <label>Overall Rating *</label>
            <div className="gl-star-picker" role="radiogroup" aria-label="Choose rating from 1 to 5 stars">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  className={`gl-star-pick-btn ${star <= displayedRating ? "active" : ""}`}
                  onMouseEnter={() => setHoverRating(star)}
                  onMouseLeave={() => setHoverRating(0)}
                  onClick={() => setFormRating(star)}
                  aria-label={`${star} star${star > 1 ? "s" : ""}`}
                >
                  <StarIcon filled={star <= displayedRating} size={28} />
                </button>
              ))}
              <span className="gl-star-pick-label">
                {["", "Poor", "Fair", "Good", "Very Good", "Excellent"][displayedRating]} ({displayedRating}/5)
              </span>
            </div>
          </div>

          <div className="gl-form-field">
            <label htmlFor="gl-review-title">Headline (optional)</label>
            <input
              id="gl-review-title"
              type="text"
              maxLength={100}
              placeholder="Summarize your experience (e.g., Fresh leaves & sturdy packaging)"
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
            />
          </div>

          <div className="gl-form-field">
            <div className="gl-label-row">
              <label htmlFor="gl-review-comment">Detailed Review *</label>
              <span className="gl-char-count">{formComment.trim().length} / 1000</span>
            </div>
            <textarea
              id="gl-review-comment"
              rows={4}
              maxLength={1000}
              required
              placeholder="Tell others about plant health, size, packaging, and care..."
              value={formComment}
              onChange={(e) => setFormComment(e.target.value)}
            />
          </div>

          <div className="gl-form-field">
            <label>Photos (optional, up to 4 images, max 5 MB each)</label>
            <div className="gl-upload-strip">
              {formImages.map((url, idx) => (
                <div key={`${url}-${idx}`} className="gl-upload-thumb">
                  <img src={url} alt={`Review upload ${idx + 1}`} />
                  <button
                    type="button"
                    className="gl-upload-remove"
                    onClick={() => setFormImages((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="Remove uploaded photo"
                  >
                    &times;
                  </button>
                </div>
              ))}
              {formImages.length < 4 && (
                <label className={`gl-upload-add ${uploadingImage ? "busy" : ""}`}>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    disabled={uploadingImage}
                    onChange={handleImageSelect}
                  />
                  <span>{uploadingImage ? "Uploading..." : "+ Add Photo"}</span>
                </label>
              )}
            </div>
          </div>

          <div className="gl-review-form-actions">
            <button
              type="submit"
              className="gl-rev-btn-primary"
              disabled={submitting || uploadingImage}
            >
              {submitting ? "Saving..." : editingReviewId ? "Save Changes" : "Submit Review"}
            </button>
            <button type="button" className="gl-rev-btn-outline" onClick={closeForm}>
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="gl-reviews-controls">
        <div className="gl-reviews-active-info">
          <span>
            Showing <strong>{pagination.total}</strong>{" "}
            {ratingFilter ? `${ratingFilter}-star ` : ""}
            {pagination.total === 1 ? "review" : "reviews"}
          </span>
          {ratingFilter && (
            <button
              type="button"
              className="gl-clear-filter-chip"
              onClick={() => {
                setRatingFilter("");
                setPage(1);
              }}
            >
              {ratingFilter} &#9733; filter &times;
            </button>
          )}
        </div>

        <div className="gl-reviews-sort-group">
          <label htmlFor="gl-reviews-sort">Sort by</label>
          <select
            id="gl-reviews-sort"
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value);
              setPage(1);
            }}
          >
            <option value="recent">Most Recent</option>
            <option value="helpful">Most Helpful</option>
            <option value="highest">Highest Rating</option>
            <option value="lowest">Lowest Rating</option>
          </select>
        </div>
      </div>

      {statusError && (
        <div className="gl-rev-alert error" role="alert">
          <span>{statusError}</span>
        </div>
      )}

      {loading ? (
        <div className="gl-reviews-loading">
          <div className="gl-review-skeleton" />
          <div className="gl-review-skeleton" />
        </div>
      ) : reviews.length === 0 ? (
        <div className="gl-reviews-empty">
          <h3>No matching reviews yet</h3>
          <p>
            {ratingFilter
              ? `No ${ratingFilter}-star reviews have been posted for this plant yet.`
              : "Be the first verified buyer to share how this plant arrived and grew!"}
          </p>
        </div>
      ) : (
        <div className="gl-reviews-list">
          {reviews.map((review) => {
            const isOwn = review.isOwner || (storedUser && String(review.author?._id) === String(storedUser._id));
            return (
              <article key={review._id} className={`gl-review-card ${isOwn ? "own" : ""}`}>
                <div className="gl-review-card-top">
                  <div className="gl-review-author">
                    {review.author?.profileImage ? (
                      <img
                        src={review.author.profileImage}
                        alt={review.author.name}
                        className="gl-review-avatar"
                      />
                    ) : (
                      <div className="gl-review-avatar-fallback">
                        {(review.author?.name || "G").charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div>
                      <div className="gl-review-author-line">
                        <span className="gl-review-author-name">{review.author?.name || "Customer"}</span>
                        {review.verifiedPurchase && (
                          <span className="gl-verified-badge">Verified Buyer</span>
                        )}
                        {isOwn && <span className="gl-you-badge">Your Review</span>}
                      </div>
                      <div className="gl-review-meta-line">
                        <StarRow rating={review.rating} size={14} />
                        <span className="gl-review-date">{formatReviewDate(review.createdAt)}</span>
                        {review.editedAt && (
                          <span className="gl-review-edited">
                            Edited {formatReviewDate(review.updatedAt || review.editedAt)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {isOwn && !review.isHidden && !review.isDeleted && (
                    <div className="gl-review-card-owner-actions">
                      <button
                        type="button"
                        className="gl-rev-text-btn"
                        onClick={() => openEditForm(review)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="gl-rev-text-btn danger"
                        onClick={() => handleDeleteOwnReview(review._id)}
                        disabled={deletingId === review._id}
                      >
                        {deletingId === review._id ? "Deleting..." : "Delete"}
                      </button>
                    </div>
                  )}
                </div>

                {review.title && <h4 className="gl-review-title">{review.title}</h4>}
                <p className="gl-review-comment">{review.comment}</p>

                {Array.isArray(review.images) && review.images.length > 0 && (
                  <div className="gl-review-photos">
                    {review.images.map((imgUrl, idx) => (
                      <button
                        key={`${review._id}-img-${idx}`}
                        type="button"
                        className="gl-review-photo-btn"
                        onClick={() => setLightboxImage(imgUrl)}
                      >
                        <img src={imgUrl} alt={`Customer photo ${idx + 1}`} loading="lazy" />
                      </button>
                    ))}
                  </div>
                )}

                <div className="gl-review-card-footer">
                  <span className="gl-helpful-prompt">Was this review helpful?</span>
                  <div className="gl-vote-buttons">
                    <button
                      type="button"
                      className={`gl-vote-btn ${review.userVote === "helpful" ? "active" : ""}`}
                      disabled={isOwn || storedUser?.role === "admin" || votingId === review._id}
                      onClick={() => handleVote(review._id, "helpful")}
                      title={isOwn ? "You cannot vote on your own review" : "Mark helpful"}
                    >
                      Helpful ({review.helpfulCount || 0})
                    </button>
                    <button
                      type="button"
                      className={`gl-vote-btn ${review.userVote === "not_helpful" ? "active-negative" : ""}`}
                      disabled={isOwn || storedUser?.role === "admin" || votingId === review._id}
                      onClick={() => handleVote(review._id, "not_helpful")}
                      title={isOwn ? "You cannot vote on your own review" : "Mark not helpful"}
                    >
                      Not Helpful ({review.notHelpfulCount || 0})
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {pagination.totalPages > 1 && (
        <div className="gl-reviews-pagination">
          <button
            type="button"
            className="gl-rev-btn-outline"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </button>
          <span>
            Page {pagination.page} of {pagination.totalPages}
          </span>
          <button
            type="button"
            className="gl-rev-btn-outline"
            disabled={page >= pagination.totalPages}
            onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
          >
            Next
          </button>
        </div>
      )}

      {lightboxImage && (
        <div
          className="gl-review-lightbox"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxImage("")}
        >
          <div className="gl-review-lightbox-inner" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="gl-review-lightbox-close"
              onClick={() => setLightboxImage("")}
              aria-label="Close image preview"
            >
              &times;
            </button>
            <img src={lightboxImage} alt="Review full preview" />
          </div>
        </div>
      )}
    </section>
  );
}
