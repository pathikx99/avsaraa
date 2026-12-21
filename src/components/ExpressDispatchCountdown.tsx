"use client";

import React, { useEffect, useState } from "react";
import { ClockIcon, DeliveryVanIcon } from "@/components/Icons";

interface CountdownState {
  hours: string;
  minutes: string;
  seconds: string;
  isSameDay: boolean;
  targetDateFormatted: string;
  deliveryDateFormatted: string;
}

function computeExpressCountdown(): CountdownState {
  const now = new Date();
  const utcTime = now.getTime() + now.getTimezoneOffset() * 60000;
  const istNow = new Date(utcTime + 5.5 * 3600000);

  const istYear = istNow.getFullYear();
  const istMonth = istNow.getMonth();
  const istDate = istNow.getDate();

  let targetIST = new Date(istYear, istMonth, istDate, 17, 0, 0);
  let isSameDay = true;

  if (istNow.getTime() >= targetIST.getTime()) {
    targetIST = new Date(istYear, istMonth, istDate + 1, 17, 0, 0);
    isSameDay = false;
  }

  const diffMs = Math.max(0, targetIST.getTime() - istNow.getTime());
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
  const seconds = Math.floor((diffMs % (1000 * 60)) / 1000);

  const deliveryEst = new Date(targetIST);
  deliveryEst.setDate(deliveryEst.getDate() + (isSameDay ? 2 : 3));
  const deliveryFormatted = deliveryEst.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });

  return {
    hours: String(hours).padStart(2, "0"),
    minutes: String(minutes).padStart(2, "0"),
    seconds: String(seconds).padStart(2, "0"),
    isSameDay,
    targetDateFormatted: isSameDay ? "Today" : "Tomorrow",
    deliveryDateFormatted: deliveryFormatted,
  };
}

interface ExpressDispatchInlineProps {
  fallbackText?: string;
}

export const ExpressDispatchInline = React.memo(function ExpressDispatchInline({
  fallbackText,
}: ExpressDispatchInlineProps) {
  const [countdown, setCountdown] = useState<CountdownState | null>(null);

  useEffect(() => {
    const update = () => setCountdown(computeExpressCountdown());
    update();
    const timer = window.setInterval(update, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: "6px",
        fontSize: "11.5px",
        color: "#5A4535",
        paddingTop: "8px",
        borderTop: "1px dashed #E6DACF",
      }}
    >
      <ClockIcon size={14} color="#866951" />
      {countdown ? (
        <span>
          Order within{" "}
          <strong>
            {Number(countdown.hours)} hrs {Number(countdown.minutes)} mins
          </strong>{" "}
          for {countdown.isSameDay ? "same-day" : "next-day"} dispatch from Atelier
        </span>
      ) : (
        <span>{fallbackText || "Dispatched within 24–48 hours from Avsaraa Atelier"}</span>
      )}
    </div>
  );
});

export const ExpressDispatchCard = React.memo(function ExpressDispatchCard() {
  const [countdown, setCountdown] = useState<CountdownState | null>(null);

  useEffect(() => {
    const update = () => setCountdown(computeExpressCountdown());
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, []);

  if (!countdown) return null;

  return (
    <div
      className="product-express-countdown-card"
      style={{
        backgroundColor: "#FCFAF7",
        borderRadius: "14px",
        border: "1px solid #E6DACF",
        padding: "16px 18px",
        marginBottom: "16px",
        boxShadow: "0 2px 10px rgba(38, 27, 19, 0.03)",
        position: "relative",
        overflow: "hidden",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px", marginBottom: "10px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <span
            style={{
              display: "inline-block",
              width: "8px",
              height: "8px",
              borderRadius: "50%",
              backgroundColor: "#2E7D32",
              boxShadow: "0 0 0 3px rgba(46, 125, 50, 0.2)",
            }}
          />
          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <DeliveryVanIcon size={16} color="#866951" />
            <span style={{ fontSize: "12px", fontWeight: 700, color: "#261B13", letterSpacing: "0.06em", textTransform: "uppercase" }}>
              Express Dispatch from Atelier
            </span>
          </div>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "5px",
            backgroundColor: "#F3ECE1",
            padding: "3px 10px",
            borderRadius: "20px",
            border: "1px solid #D8CABE",
          }}
        >
          <ClockIcon size={12} color="#866951" />
          <span style={{ fontSize: "11px", fontWeight: 600, color: "#866951" }}>
            {countdown.isSameDay ? "Same-Day Cutoff: 5:00 PM IST" : "Priority Morning Dispatch"}
          </span>
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px" }}>
        <div style={{ maxWidth: "260px" }}>
          <p style={{ fontSize: "12.5px", color: "#261B13", margin: "0 0 3px 0", lineHeight: "1.4" }}>
            Order before the timer ends for guaranteed dispatch on{" "}
            <strong style={{ color: "#866951" }}>{countdown.targetDateFormatted}</strong>:
          </p>
          <p style={{ fontSize: "11px", color: "#6E5B4E", margin: 0 }}>
            Estimated delivery: <strong style={{ color: "#261B13" }}>{countdown.deliveryDateFormatted}</strong>
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
          <div style={{ textAlign: "center" }}>
            <div style={{ backgroundColor: "#261B13", color: "#FAF7F2", padding: "4px 7px", borderRadius: "6px", fontFamily: "monospace", fontSize: "15px", fontWeight: 700, minWidth: "32px" }}>
              {countdown.hours}
            </div>
            <span style={{ fontSize: "9px", color: "#866951", textTransform: "uppercase", letterSpacing: "0.05em" }}>hrs</span>
          </div>
          <span style={{ fontSize: "15px", fontWeight: 700, color: "#866951", marginBottom: "12px" }}>:</span>
          <div style={{ textAlign: "center" }}>
            <div style={{ backgroundColor: "#261B13", color: "#FAF7F2", padding: "4px 7px", borderRadius: "6px", fontFamily: "monospace", fontSize: "15px", fontWeight: 700, minWidth: "32px" }}>
              {countdown.minutes}
            </div>
            <span style={{ fontSize: "9px", color: "#866951", textTransform: "uppercase", letterSpacing: "0.05em" }}>mins</span>
          </div>
          <span style={{ fontSize: "15px", fontWeight: 700, color: "#866951", marginBottom: "12px" }}>:</span>
          <div style={{ textAlign: "center" }}>
            <div style={{ backgroundColor: "#866951", color: "#FAF7F2", padding: "4px 7px", borderRadius: "6px", fontFamily: "monospace", fontSize: "15px", fontWeight: 700, minWidth: "32px" }}>
              {countdown.seconds}
            </div>
            <span style={{ fontSize: "9px", color: "#866951", textTransform: "uppercase", letterSpacing: "0.05em" }}>secs</span>
          </div>
        </div>
      </div>
    </div>
  );
});
