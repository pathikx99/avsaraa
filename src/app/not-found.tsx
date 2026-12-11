import Link from "next/link";
import Header from "@/components/Header";
import Footer from "@/components/Footer";

export default function NotFoundPage() {
  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: "#FAF7F2",
        color: "#261B13",
      }}
    >
      <Header />

      <main
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "56px 20px",
        }}
      >
        <section
          aria-labelledby="not-found-heading"
          style={{
            maxWidth: "560px",
            width: "100%",
            textAlign: "center",
            backgroundColor: "#FFFFFF",
            border: "1px solid #E8DED3",
            borderRadius: "20px",
            padding: "clamp(28px, 5vw, 48px)",
            boxShadow: "0 12px 36px rgba(38, 27, 19, 0.06)",
          }}
        >
          <span
            style={{
              display: "inline-block",
              fontSize: "11px",
              fontWeight: 700,
              letterSpacing: "0.14em",
              textTransform: "uppercase",
              color: "#866951",
              backgroundColor: "#FAF7F2",
              border: "1px solid #E8DED3",
              padding: "5px 12px",
              borderRadius: "999px",
              marginBottom: "16px",
            }}
          >
            404 · Page Not Found
          </span>

          <h1
            id="not-found-heading"
            style={{
              fontFamily: "var(--font-serif), Georgia, serif",
              fontSize: "clamp(28px, 4vw, 38px)",
              fontWeight: 500,
              lineHeight: 1.2,
              margin: "0 0 12px",
              color: "#261B13",
            }}
          >
            This Piece Could Not Be Found
          </h1>

          <p
            style={{
              fontSize: "14px",
              lineHeight: 1.65,
              color: "#6E5B4E",
              margin: "0 0 28px",
            }}
          >
            The page or product you requested may have moved, sold out from an older collection, or the link may be misspelled.
          </p>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "center",
              gap: "12px",
            }}
          >
            <Link
              href="/products"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "12px 22px",
                borderRadius: "999px",
                backgroundColor: "#261B13",
                color: "#FAF7F2",
                fontSize: "13px",
                fontWeight: 600,
                textDecoration: "none",
                letterSpacing: "0.04em",
              }}
            >
              Explore Collection →
            </Link>

            <Link
              href="/"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "12px 22px",
                borderRadius: "999px",
                border: "1px solid #CFBEAD",
                backgroundColor: "#FAF7F2",
                color: "#261B13",
                fontSize: "13px",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              Back to Home
            </Link>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
