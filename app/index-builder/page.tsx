import { Suspense } from "react";
import type { Metadata } from "next";
import { IndexBuilderClient } from "./index-builder-client";
import { IndexBuilderSkeleton } from "./index-builder-skeleton";
import { getFplData } from "@/lib/fpl-data";

export const metadata: Metadata = {
  title: "Index Builder | FPL Auction Hub",
  description:
    "Build your own FPL player index with weighted custom stats. Rank players by the metrics that matter most to your auction strategy.",
};

async function IndexBuilderLoader() {
  const data = await getFplData().catch(() => null);
  if (!data) {
    return (
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-12 text-center">
        <p className="text-red-400 text-sm">Failed to load player data. Please try again.</p>
      </div>
    );
  }
  return <IndexBuilderClient players={data.players} />;
}

export default function IndexBuilderPage() {
  return (
    <Suspense fallback={<IndexBuilderSkeleton />}>
      <IndexBuilderLoader />
    </Suspense>
  );
}
