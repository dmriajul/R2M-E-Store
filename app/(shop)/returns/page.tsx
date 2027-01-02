import type { Metadata } from "next";
import { LegalDocument } from "@/components/layout/LegalDocument";
import { LEGAL_CONTENT, LEGAL_DOCS, LEGAL_UPDATED } from "@/lib/legal-content";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: { absolute: "Return & Refund Policy | MUKRA" },
  description:
    "3-day / 72-hour easy returns at MUKRA: what you can send back, what you can't, how refunds reach your bKash, Nagad or Rocket wallet, and free size exchanges.",
  keywords: ["return policy", "refund policy", "kids clothes exchange", "mukra returns"],
  openGraph: {
    title: "Return & Refund Policy | MUKRA",
    description: "You have 3 days (72 hours) to change your mind, with a free first exchange and refunds in 5 to 7 working days.",
    type: "website",
    url: `${SITE.url}/returns`,
    siteName: SITE.kidsBrand,
  },
};

export default function ReturnsPage() {
  return (
    <LegalDocument
      content={LEGAL_CONTENT.returns}
      title={LEGAL_DOCS.returns.label}
      lastUpdated={LEGAL_UPDATED}
    />
  );
}
