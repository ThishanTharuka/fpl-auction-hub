export type RankingExportRow = {
  name: string;
  team: string;
  position: string;
  score: number;
  note?: string;
};

export type RankingExport = {
  title: string;
  /** What the list was narrowed to, e.g. ["Released", "DEF"]. */
  filters: string[];
  weights: { label: string; weight: number }[];
  /** Already in ranked order. */
  rows: RankingExportRow[];
};

/** Plain text version of a ranking, ready to paste into a chat or save as a file. */
export function formatRankingText({ title, filters, weights, rows }: RankingExport): string {
  const count = `${rows.length} ${rows.length === 1 ? "player" : "players"}`;
  const list = rows.map((r, i) => {
    const line = `${i + 1}. ${r.name} (${r.team}) ${r.position} - ${(r.score * 100).toFixed(1)}`;
    return r.note ? `${line} - ${r.note}` : line;
  });
  return [
    title,
    [...filters, count].join(" | "),
    `Weights: ${weights.map((w) => `${w.label} ${w.weight}`).join(", ")}`,
    "",
    ...list,
  ].join("\n");
}

/** "Auction Analysis: Group A" -> "auction-analysis-group-a.txt" */
export function textFileName(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return `${slug || "ranking"}.txt`;
}
