"use client";

import React from "react";
import Image from "next/image";
import {
  CameraIcon,
  CheckIcon,
  EditIcon,
  ShieldCheckIcon,
  ShoppingBagIcon,
  SpinnerIcon,
  StarIcon,
  TrashIcon,
} from "@/components/Icons";
import type { ProductReview } from "@/types/admin";

export type AdminReviewFilter = "ALL" | "WITH_MEDIA" | "5_STAR" | "FLAGGED";

interface ReviewsAdminTabProps {
  reviews: ProductReview[];
  filteredReviews: ProductReview[];
  reviewFilter: AdminReviewFilter;
  setReviewFilter: (f: AdminReviewFilter) => void;
  isDeletingReviewId: string | null;
  onNewReview: () => void;
  onEditReview: (review: ProductReview) => void;
  onToggleStatus: (review: ProductReview) => void;
  onDeleteReview: (reviewId: string) => void;
  onPreviewMedia: (media: { url: string; title?: string }) => void;
}

export default function ReviewsAdminTab({
  reviews,
  filteredReviews,
  reviewFilter,
  setReviewFilter,
  isDeletingReviewId,
  onNewReview,
  onEditReview,
  onToggleStatus: handleToggleReviewStatus,
  onDeleteReview: handleDeleteReview,
  onPreviewMedia: setPreviewMediaModal,
}: ReviewsAdminTabProps) {
  const setEditingReview = (r: ProductReview | null) => {
    if (r) onEditReview(r);
  };
  const setShowReviewModal = (open: boolean) => {
    if (open) onNewReview();
  };
  return (
          <div>
            {/* Header Controls Bar */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: "20px",
                flexWrap: "wrap",
                gap: "12px",
              }}
            >
              {/* Filter Pills */}
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                <span
                  style={{
                    fontSize: "12px",
                    fontWeight: 700,
                    color: "#866951",
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                    marginRight: "4px",
                  }}
                >
                  Filter:
                </span>
                <button
                  type="button"
                  onClick={() => setReviewFilter("ALL")}
                  style={{
                    padding: "6px 14px",
                    borderRadius: "20px",
                    fontSize: "12.5px",
                    fontWeight: 600,
                    backgroundColor: reviewFilter === "ALL" ? "#261B13" : "#FAF6F0",
                    color: reviewFilter === "ALL" ? "#F7F2EE" : "#866951",
                    border: "1px solid",
                    borderColor: reviewFilter === "ALL" ? "#261B13" : "#E8DED3",
                    cursor: "pointer",
                    transition: "all 0.2s ease",
                  }}
                >
                  All Reviews ({reviews.length})
                </button>
                <button
                  type="button"
                  onClick={() => setReviewFilter("WITH_MEDIA")}
                  style={{
                    padding: "6px 14px",
                    borderRadius: "20px",
                    fontSize: "12.5px",
                    fontWeight: 600,
                    backgroundColor: reviewFilter === "WITH_MEDIA" ? "#261B13" : "#FAF6F0",
                    color: reviewFilter === "WITH_MEDIA" ? "#F7F2EE" : "#866951",
                    border: "1px solid",
                    borderColor: reviewFilter === "WITH_MEDIA" ? "#261B13" : "#E8DED3",
                    cursor: "pointer",
                    transition: "all 0.2s ease",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                  }}
                >
                  <CameraIcon size={13} />
                  <span>
                    With Photos (
                    {
                      reviews.filter(
                        (r) =>
                          (r.photos?.length || 0) > 0
                      ).length
                    }
                    )
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setReviewFilter("5_STAR")}
                  style={{
                    padding: "6px 14px",
                    borderRadius: "20px",
                    fontSize: "12.5px",
                    fontWeight: 600,
                    backgroundColor: reviewFilter === "5_STAR" ? "#261B13" : "#FAF6F0",
                    color: reviewFilter === "5_STAR" ? "#F7F2EE" : "#866951",
                    border: "1px solid",
                    borderColor: reviewFilter === "5_STAR" ? "#261B13" : "#E8DED3",
                    cursor: "pointer",
                    transition: "all 0.2s ease",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                  }}
                >
                  <StarIcon size={13} color="#C5A059" />
                  <span>5-Star Reviews ({reviews.filter((r) => r.rating === 5).length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setReviewFilter("FLAGGED")}
                  style={{
                    padding: "6px 14px",
                    borderRadius: "20px",
                    fontSize: "12.5px",
                    fontWeight: 600,
                    backgroundColor: reviewFilter === "FLAGGED" ? "#261B13" : "#FAF6F0",
                    color: reviewFilter === "FLAGGED" ? "#F7F2EE" : "#866951",
                    border: "1px solid",
                    borderColor: reviewFilter === "FLAGGED" ? "#261B13" : "#E8DED3",
                    cursor: "pointer",
                    transition: "all 0.2s ease",
                  }}
                >
                  Hidden ({reviews.filter((r) => r.status === "hidden" || r.status === "flagged").length})
                </button>
              </div>

              {/* Helper Hint */}
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  fontSize: "12px",
                  color: "#866951",
                }}
              >
                <ShieldCheckIcon size={14} color="#6F42C1" />
                <span>Hide or remove reviews below</span>
              </div>
            </div>

            {/* Reviews List */}
            {filteredReviews.length === 0 ? (
              <div
                style={{
                  backgroundColor: "#FFFFFF",
                  border: "1px solid #E8DED3",
                  borderRadius: "14px",
                  padding: "48px 24px",
                  textAlign: "center",
                  color: "#866951",
                }}
              >
                <div style={{ fontSize: "36px", marginBottom: "12px" }}>✦</div>
                <h3 style={{ fontSize: "16px", fontWeight: 600, color: "#261B13", marginBottom: "6px" }}>
                  No Reviews Found
                </h3>
                <p style={{ fontSize: "13px" }}>
                  No reviews match your filter. Try a different filter or clear search.
                </p>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                {filteredReviews.map((review) => (
                  <div
                    key={review.id}
                    style={{
                      backgroundColor: "#FFFFFF",
                      border: "1px solid #E8DED3",
                      borderRadius: "14px",
                      padding: "24px",
                      boxShadow: "0 4px 18px rgba(38,27,19,0.03)",
                      display: "flex",
                      flexDirection: "column",
                      gap: "16px",
                      transition: "all 0.2s ease",
                    }}
                  >
                    {/* Header Row */}
                    <div
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: "12px",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
                        <div
                          style={{
                            width: "44px",
                            height: "44px",
                            borderRadius: "50%",
                            background: "linear-gradient(135deg, #FAF6F0, #EAE0D5)",
                            border: "1px solid #C5A059",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: "16px",
                            fontWeight: 700,
                            color: "#866951",
                            fontFamily: "var(--font-playfair), serif",
                          }}
                        >
                          {review.customer_name ? review.customer_name.charAt(0).toUpperCase() : "P"}
                        </div>
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                            <span style={{ fontSize: "15px", fontWeight: 700, color: "#261B13" }}>
                              {review.customer_name}
                            </span>
                            {review.verified_purchase && (
                              <span
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "4px",
                                  padding: "2px 8px",
                                  borderRadius: "12px",
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  backgroundColor: "#EBF8F2",
                                  color: "#0F7A50",
                                  border: "1px solid #A7F3D0",
                                }}
                              >
                                <CheckIcon size={10} color="#0F7A50" />
                                Verified Buyer
                              </span>
                            )}
                            <span
                              style={{
                                padding: "2px 8px",
                                borderRadius: "12px",
                                fontSize: "11px",
                                fontWeight: 600,
                                backgroundColor: review.status === "published" ? "#FAF7F2" : "#FEE2E2",
                                color: review.status === "published" ? "#866951" : "#DC2626",
                                border: "1px solid",
                                borderColor: review.status === "published" ? "#E8DED3" : "#FCA5A5",
                              }}
                            >
                              ● {review.status.toUpperCase()}
                            </span>
                          </div>
                          <div style={{ display: "flex", gap: "10px", fontSize: "12px", color: "#866951", marginTop: "3px" }}>
                            {review.customer_city && <span>{review.customer_city}</span>}
                            {review.customer_email && <span>• {review.customer_email}</span>}
                            <span>
                              •{" "}
                              {new Date(review.created_at).toLocaleDateString("en-IN", {
                                month: "short",
                                day: "numeric",
                                year: "numeric",
                              })}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Admin Actions */}
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingReview(review);
                            setShowReviewModal(true);
                          }}
                          title="Edit review"
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "5px",
                            padding: "7px 12px",
                            borderRadius: "8px",
                            border: "1px solid #CFBEAD",
                            backgroundColor: "#FFFFFF",
                            color: "#261B13",
                            fontSize: "12px",
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          <EditIcon size={13} />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleReviewStatus(review)}
                          title="Toggle review visibility"
                          style={{
                            padding: "7px 12px",
                            borderRadius: "8px",
                            border: "1px solid #CFBEAD",
                            backgroundColor: "#FAF7F2",
                            color: "#261B13",
                            fontSize: "12px",
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          {review.status === "published" ? "Hide from Store" : "Publish to Store"}
                        </button>
                        <button
                          type="button"
                          disabled={isDeletingReviewId === review.id}
                          onClick={() => handleDeleteReview(review.id)}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            padding: "7px 14px",
                            borderRadius: "8px",
                            border: "1px solid #FCA5A5",
                            backgroundColor: "#FFF5F5",
                            color: "#DC2626",
                            fontSize: "12px",
                            fontWeight: 600,
                            cursor: isDeletingReviewId === review.id ? "not-allowed" : "pointer",
                            transition: "all 0.2s ease",
                          }}
                        >
                          {isDeletingReviewId === review.id ? (
                            <SpinnerIcon size={13} color="#DC2626" />
                          ) : (
                            <TrashIcon size={13} color="#DC2626" />
                          )}
                          <span>Delete Review</span>
                        </button>
                      </div>
                    </div>

                    {/* Rating & Product Tag */}
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: "8px",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <div style={{ display: "flex", gap: "2px" }}>
                          {[...Array(5)].map((_, i) => (
                            <StarIcon key={i} size={15} color="#C5A059" filled={i < review.rating} />
                          ))}
                        </div>
                        {review.title && (
                          <h4 style={{ fontSize: "15px", fontWeight: 700, color: "#261B13", margin: 0 }}>
                            {review.title}
                          </h4>
                        )}
                      </div>
                      {review.product_name && (
                        <div
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            padding: "4px 10px",
                            borderRadius: "6px",
                            backgroundColor: "#FAF7F2",
                            border: "1px solid #E8DED3",
                            fontSize: "12px",
                            fontWeight: 600,
                            color: "#866951",
                          }}
                        >
                          <ShoppingBagIcon size={12} color="#866951" />
                          <span>{review.product_name}</span>
                        </div>
                      )}
                    </div>

                    {/* Review Comment */}
                    {review.comment?.trim() ? (
                      <p style={{ fontSize: "14px", color: "#3B2E25", lineHeight: "1.65", margin: 0 }}>
                        &ldquo;{review.comment}&rdquo;
                      </p>
                    ) : (
                      <p style={{ fontSize: "12.5px", color: "#8C7B6F", fontStyle: "italic", margin: 0 }}>
                        Rating only (no written feedback)
                      </p>
                    )}

                    {/* Real Customer Photos */}
                    {review.photos && review.photos.length > 0 && (
                      <div style={{ paddingTop: "6px" }}>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "6px",
                            fontSize: "11px",
                            fontWeight: 700,
                            color: "#866951",
                            textTransform: "uppercase",
                            letterSpacing: "0.06em",
                            marginBottom: "8px",
                          }}
                        >
                          <CameraIcon size={13} color="#866951" />
                          <span>Customer Photos ({review.photos.length})</span>
                        </div>
                        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                          {review.photos.map((photoUrl, photoIdx) => (
                            <div
                              key={photoIdx}
                              onClick={() =>
                                setPreviewMediaModal({
                                  url: photoUrl,
                                  title: `${review.customer_name}'s Saree Photo`,
                                })
                              }
                              style={{
                                position: "relative",
                                width: "90px",
                                height: "90px",
                                borderRadius: "8px",
                                overflow: "hidden",
                                border: "1px solid #E8DED3",
                                cursor: "pointer",
                                boxShadow: "0 2px 8px rgba(38,27,19,0.06)",
                              }}
                            >
                              <Image
                                src={photoUrl}
                                alt={`Customer photo ${photoIdx + 1}`}
                                fill
                                sizes="90px"
                                style={{ objectFit: "cover" }}
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
  );
}
