"use client";

import Link from "next/link";

export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <main style={{ maxWidth: "36rem", margin: "12vh auto", padding: "2rem" }}>
      <h1>We couldn’t load this page</h1>
      <p role="alert" style={{ marginBlock: "1.5rem" }}>
        If you just paid, check your order status before placing another order.
      </p>
      <button type="button" onClick={() => retry()} style={{ padding: "0.75rem 1rem" }}>
        Try again
      </button>{" "}
      <Link href="/track" style={{ textDecoration: "underline" }}>Track an order</Link>
    </main>
  );
}
