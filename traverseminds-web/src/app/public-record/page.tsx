import type { Metadata } from "next";
import { getOpenDataLandscape } from "@/lib/hdx";
import { getStatistics } from "@/lib/statistics";
import { PublicRecordPageClient } from "./PublicRecordPageClient";
import preview from "@/data/public-record-preview.json";

// Counted at build time from the preview dataset, so the Coverage figures always match what is searchable
const records = (preview as { records: { type: string }[] }).records;
const previewCounts = {
  total: records.length,
  legislation: records.filter((r) => r.type === "Legislation").length,
  judgments: records.filter((r) => r.type === "Judgment").length,
};

export const metadata: Metadata = {
  title: "Public Record Africa | Search Public Records and Data",
  description:
    "Explore public records, datasets, reports and official information from across Africa. Search, understand and follow public information, with links to original sources.",
};

export default async function PublicRecordPage() {
  const [openData, stats] = await Promise.all([getOpenDataLandscape(), getStatistics("public-record", 4)]);
  return <PublicRecordPageClient openData={openData} stats={stats} previewCounts={previewCounts} />;
}
