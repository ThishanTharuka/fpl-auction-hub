import { describe, expect, it } from "vitest";
import { formatRankingText, textFileName } from "@/lib/ranking-export";

describe("formatRankingText", () => {
  it("lists the filters, weights and players in ranked order", () => {
    const text = formatRankingText({
      title: "Auction Analysis: Group A",
      filters: ["Released", "DEF"],
      weights: [
        { label: "Total Points", weight: 8 },
        { label: "Clean Sheets", weight: 5 },
      ],
      rows: [
        {
          name: "Gabriel",
          team: "ARS",
          position: "DEF",
          score: 35.236,
          note: "Released by Red Rovers, was £11m",
        },
        { name: "Hill", team: "BOU", position: "DEF", score: 9.5 },
      ],
    });
    expect(text).toBe(
      [
        "Auction Analysis: Group A",
        "Released | DEF | 2 players",
        "Weights: Total Points 8, Clean Sheets 5",
        "",
        "1. Gabriel (ARS) DEF - 3523.6 - Released by Red Rovers, was £11m",
        "2. Hill (BOU) DEF - 950.0",
      ].join("\n"),
    );
  });
});

describe("textFileName", () => {
  it("makes a safe file name", () => {
    expect(textFileName("Auction Analysis: Group A / 2")).toBe("auction-analysis-group-a-2.txt");
    expect(textFileName("???")).toBe("ranking.txt");
  });
});
