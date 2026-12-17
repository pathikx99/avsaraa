"use client";

import React, { useState } from "react";
import type { Product } from "@/types/product";
import type { ProductReview, ReviewStatus } from "@/types/review";
import { CloseIcon, StarIcon, SpinnerIcon, PlusIcon } from "@/components/Icons";
import { prepareImageForUpload, readUploadResponse } from "@/lib/clientImageUpload";

interface ReviewAdminModalProps {
  isOpen: boolean;
  editingReview: ProductReview | null;
  products: Product[];
  getAuthHeaders: () => Promise<Record<string, string>>;
  getUploadAuthHeaders: () => Promise<Record<string, string>>;
  onClose: () => void;
  onSaved: (review: ProductReview, isEdit: boolean) => void;
  onAuthExpired: () => void;
  showToast: (msg: string, type?: "success" | "error" | "info") => void;
}

export default function ReviewAdminModal({
  isOpen,
  editingReview,
  products,
  getAuthHeaders,
  getUploadAuthHeaders,
  onClose,
  onSaved,
  onAuthExpired,
  showToast,
}: ReviewAdminModalProps) {
  const [productId, setProductId] = useState<string>(
    () => editingReview?.product_id || products[0]?.id || ""
  );
  const [customerName, setCustomerName] = useState<string>(
    () => editingReview?.customer_name || ""
  );
  const [customerCity, setCustomerCity] = useState<string>(
    () => editingReview?.customer_city || ""
  );
  const [rating, setRating] = useState<number>(() => editingReview?.rating || 5);
  const [title, setTitle] = useState<string>(() => editingReview?.title || "");
  const [comment, setComment] = useState<string>(() => editingReview?.comment || "");
  const [photos, setPhotos] = useState<string[]>(() =>
    Array.isArray(editingReview?.photos) ? editingReview.photos : []
  );
  const [verifiedPurchase, setVerifiedPurchase] = useState<boolean>(
    () => (editingReview ? Boolean(editingReview.verified_purchase) : true)
  );
  const [status, setStatus] = useState<ReviewStatus>(
    () => editingReview?.status || "published"
  );
  const [photoUrlInput, setPhotoUrlInput] = useState("");
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleUploadPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    if (!file) return;
    if (photos.length >= 5) {
      showToast("Maximum 5 photos per review.", "error");
      return;
    }

    setIsUploadingPhoto(true);
    try {
      const prepared = await prepareImageForUpload(file);
      const fd = new FormData();
      fd.append("file", prepared);
      fd.append("folder", "reviews");
      const headers = await getUploadAuthHeaders();
      const res = await fetch("/api/admin/upload", {
        method: "POST",
        headers,
        credentials: "include",
        body: fd,
      });
      if (res.status === 401) {
        onAuthExpired();
        return;
      }
      const { data, errorMessage } = await readUploadResponse(res, "Failed to upload photo.");
      if (res.ok && data.success && typeof data.url === "string") {
        const uploadedUrl = data.url;
        setPhotos((prev) => [...prev, uploadedUrl]);
      } else {
        showToast(errorMessage || "Failed to upload photo.", "error");
      }
    } catch {
      showToast("Network error uploading photo.", "error");
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productId) {
      showToast("Please select a product.", "error");
      return;
    }
    if (customerName.trim().length < 2) {
      showToast("Customer name must be at least 2 characters.", "error");
      return;
    }
    if (comment.trim().length < 2) {
      showToast("Please enter review feedback.", "error");
      return;
    }

    const selectedProd = products.find((p) => p.id === productId);
    setIsSubmitting(true);
    try {
      const headers = await getAuthHeaders();
      const payload = {
        ...(editingReview ? { id: editingReview.id } : {}),
        product_id: productId,
        product_name: selectedProd?.name || editingReview?.product_name || "Avsaraa Product",
        customer_name: customerName.trim(),
        customer_city: customerCity.trim() || null,
        rating,
        title: title.trim() || null,
        comment: comment.trim(),
        photos,
        verified_purchase: verifiedPurchase,
        status,
      };

      const res = await fetch("/api/admin/reviews", {
        method: editingReview ? "PATCH" : "POST",
        headers,
        credentials: "include",
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        onAuthExpired();
        return;
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success || !json.review) {
        throw new Error(json.error || "Failed to save review");
      }
      onSaved(json.review as ProductReview, Boolean(editingReview));
      showToast(editingReview ? "Review updated." : "Review added to product.", "success");
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to save review";
      showToast(msg, "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="admin-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="admin-modal-card admin-modal-lg" style={{ maxWidth: "600px" }}>
        <div className="admin-modal-header" style={{ marginBottom: "16px" }}>
          <div>
            <span style={{ fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase" }}>
              Customer Reviews
            </span>
            <h3 style={{ fontSize: "20px", fontWeight: 700, color: "#261B13", marginTop: "2px" }}>
              {editingReview ? "Edit Customer Review" : "Add Product Review"}
            </h3>
          </div>
          <button type="button" onClick={onClose} aria-label="Close review modal" style={{ padding: "6px", color: "#866951" }}>
            <CloseIcon size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <div>
            <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "5px" }}>
              Product *
            </label>
            <select
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              style={{
                width: "100%",
                padding: "9px 12px",
                borderRadius: "8px",
                border: "1px solid #CFBEAD",
                backgroundColor: "#FCFAF7",
                fontSize: "13px",
                color: "#261B13",
              }}
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.category})
                </option>
              ))}
              {editingReview && !products.some((p) => p.id === editingReview.product_id) && (
                <option value={editingReview.product_id}>
                  {editingReview.product_name || editingReview.product_id}
                </option>
              )}
            </select>
          </div>

          <div className="admin-form-grid-2">
            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "5px" }}>
                Customer Name *
              </label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="e.g. Ananya Sharma"
                style={{
                  width: "100%",
                  padding: "9px 12px",
                  borderRadius: "8px",
                  border: "1px solid #CFBEAD",
                  backgroundColor: "#FCFAF7",
                  fontSize: "13px",
                  color: "#261B13",
                }}
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "5px" }}>
                City (Optional)
              </label>
              <input
                type="text"
                value={customerCity}
                onChange={(e) => setCustomerCity(e.target.value)}
                placeholder="e.g. Ahmedabad"
                style={{
                  width: "100%",
                  padding: "9px 12px",
                  borderRadius: "8px",
                  border: "1px solid #CFBEAD",
                  backgroundColor: "#FCFAF7",
                  fontSize: "13px",
                  color: "#261B13",
                }}
              />
            </div>
          </div>

          <div className="admin-form-grid-2" style={{ alignItems: "center" }}>
            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "5px" }}>
                Rating * ({rating}/5)
              </label>
              <div style={{ display: "flex", gap: "6px" }}>
                {[1, 2, 3, 4, 5].map((s) => (
                  <button
                    key={s}
                    type="button"
                    aria-label={`${s} star`}
                    onClick={() => setRating(s)}
                    style={{ padding: "4px", cursor: "pointer" }}
                  >
                    <StarIcon size={22} color={s <= rating ? "#C5A059" : "#D8CABE"} filled />
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "5px" }}>
                Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ReviewStatus)}
                style={{
                  width: "100%",
                  padding: "8px 10px",
                  borderRadius: "8px",
                  border: "1px solid #CFBEAD",
                  backgroundColor: "#FCFAF7",
                  fontSize: "13px",
                  color: "#261B13",
                }}
              >
                <option value="published">Published (Visible on store)</option>
                <option value="pending">Pending</option>
                <option value="hidden">Hidden</option>
                <option value="flagged">Flagged</option>
              </select>
            </div>
          </div>

          <div>
            <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "5px" }}>
              Review Title (Optional)
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Stunning zari weave & true-to-size fit"
              style={{
                width: "100%",
                padding: "9px 12px",
                borderRadius: "8px",
                border: "1px solid #CFBEAD",
                backgroundColor: "#FCFAF7",
                fontSize: "13px",
                color: "#261B13",
              }}
            />
          </div>

          <div>
            <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "5px" }}>
              Review Comment *
            </label>
            <textarea
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Share fabric quality, fit, and delivery experience..."
              style={{
                width: "100%",
                padding: "9px 12px",
                borderRadius: "8px",
                border: "1px solid #CFBEAD",
                backgroundColor: "#FCFAF7",
                fontSize: "13px",
                color: "#261B13",
                resize: "vertical",
              }}
            />
          </div>

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
              <label style={{ fontSize: "12px", fontWeight: 600, color: "#866951" }}>
                Review Photos ({photos.length}/5)
              </label>
              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                  padding: "5px 10px",
                  borderRadius: "6px",
                  backgroundColor: isUploadingPhoto ? "#CFBEAD" : "#261B13",
                  color: "#FAF7F2",
                  fontSize: "11.5px",
                  fontWeight: 600,
                  cursor: isUploadingPhoto ? "not-allowed" : "pointer",
                }}
              >
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/jpg"
                  disabled={isUploadingPhoto}
                  onChange={handleUploadPhoto}
                  style={{ display: "none" }}
                />
                <span>{isUploadingPhoto ? "Uploading..." : "+ Upload Photo"}</span>
              </label>
            </div>

            <div style={{ display: "flex", gap: "6px", marginBottom: "8px" }}>
              <input
                type="text"
                value={photoUrlInput}
                onChange={(e) => setPhotoUrlInput(e.target.value)}
                placeholder="Or paste HTTPS image URL..."
                style={{
                  flex: 1,
                  padding: "7px 10px",
                  borderRadius: "6px",
                  border: "1px solid #CFBEAD",
                  backgroundColor: "#FFFFFF",
                  fontSize: "12px",
                  color: "#261B13",
                }}
              />
              <button
                type="button"
                onClick={() => {
                  const trimmed = photoUrlInput.trim();
                  if (!trimmed || photos.length >= 5) return;
                  setPhotos((prev) => [...prev, trimmed]);
                  setPhotoUrlInput("");
                }}
                style={{
                  padding: "7px 12px",
                  borderRadius: "6px",
                  border: "1px solid #CFBEAD",
                  backgroundColor: "#FAF7F2",
                  color: "#261B13",
                  fontSize: "12px",
                  fontWeight: 600,
                }}
              >
                <PlusIcon size={12} /> Add URL
              </button>
            </div>

            {photos.length > 0 && (
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                {photos.map((url, idx) => (
                  <div
                    key={`${url}-${idx}`}
                    style={{
                      position: "relative",
                      width: "56px",
                      height: "68px",
                      borderRadius: "6px",
                      overflow: "hidden",
                      border: "1px solid #CFBEAD",
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={url} alt={`Review ${idx + 1}`} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    <button
                      type="button"
                      aria-label="Remove photo"
                      onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                      style={{
                        position: "absolute",
                        top: "2px",
                        right: "2px",
                        width: "18px",
                        height: "18px",
                        borderRadius: "50%",
                        backgroundColor: "rgba(38,27,19,0.8)",
                        color: "#FFFFFF",
                        fontSize: "10px",
                      }}
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "12.5px", fontWeight: 600, color: "#261B13", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={verifiedPurchase}
              onChange={(e) => setVerifiedPurchase(e.target.checked)}
            />
            <span>Mark as Verified Purchase</span>
          </label>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "6px", paddingTop: "12px", borderTop: "1px solid #E8DED3" }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: "9px 16px",
                borderRadius: "8px",
                border: "1px solid #CFBEAD",
                backgroundColor: "#FFFFFF",
                color: "#543E2E",
                fontSize: "13px",
                fontWeight: 600,
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              style={{
                padding: "9px 18px",
                borderRadius: "8px",
                backgroundColor: "#261B13",
                color: "#FAF7F2",
                fontSize: "13px",
                fontWeight: 600,
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
              }}
            >
              {isSubmitting && <SpinnerIcon size={14} color="#FAF7F2" />}
              <span>{editingReview ? "Save Review" : "Add Review"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
