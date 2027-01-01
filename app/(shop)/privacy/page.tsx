import type { Metadata } from "next";
import { PrivacyDocument } from "@/components/layout/PrivacyDocument";
import { LEGAL_CONTENT, LEGAL_DOCS, LEGAL_UPDATED } from "@/lib/legal-content";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: { absolute: "Privacy Policy | MUKRA" },
  description:
    "What MUKRA collects, why we collect it and how to have it removed, all explained in plain language. No data selling or invasive advertising cookies.",
  keywords: ["privacy policy", "data protection", "mukra privacy", "cookie policy"],
  openGraph: {
    title: "Privacy Policy | MUKRA",
    description: "Plain-language privacy: what we keep, why we keep it, and how to remove it.",
    type: "website",
    url: `${SITE.url}/privacy`,
    siteName: SITE.kidsBrand,
  },
};

export default function PrivacyPage() {
  return (
    <PrivacyDocument
      content={LEGAL_CONTENT.privacy}
      title={LEGAL_DOCS.privacy.label}
      lastUpdated={LEGAL_UPDATED}
    />
  );
}
