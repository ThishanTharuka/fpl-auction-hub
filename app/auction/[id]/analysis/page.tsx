import { Suspense } from "react";
import type { Metadata } from "next";
import { IndexBuilderSkeleton } from "@/app/index-builder/index-builder-skeleton";
import { AnalysisLoader } from "./analysis-loader";

export const metadata: Metadata = {
  title: "Auction Analysis | FPL Auction Hub",
  description:
    "Rank the released and unsold players in your auction with your own weighted stats before the next mini auction.",
};

export default function AuctionAnalysisPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<IndexBuilderSkeleton />}>
      <AnalysisLoader params={params} />
    </Suspense>
  );
}
