import { describe, expect, it } from "vitest";
import { classifyAvailable, upsertNomination, type PoolNomination } from "@/lib/auction-pool";

let seq = 0;
function nom(
  playerId: number,
  status: string,
  minute: number,
  extra: Partial<PoolNomination> = {},
): PoolNomination {
  return {
    id: `n${++seq}`,
    fpl_player_id: playerId,
    status,
    created_at: new Date(Date.UTC(2026, 7, 1, 12, minute)).toISOString(),
    winning_participant_id: null,
    winning_price: null,
    ...extra,
  };
}
const sold = (playerId: number, minute: number, team = "team-a", price = 10) =>
  nom(playerId, "sold", minute, { winning_participant_id: team, winning_price: price });

describe("classifyAvailable", () => {
  it("leaves out players a team still owns", () => {
    expect(classifyAvailable([sold(1, 0)], new Set([1])).size).toBe(0);
  });

  it("marks a sold player nobody owns as released, with the old team and price", () => {
    expect(classifyAvailable([sold(1, 0, "team-b", 12.5)], new Set()).get(1)).toEqual({
      status: "released",
      onBlock: false,
      releasedBy: "team-b",
      releasedPrice: 12.5,
    });
  });

  it("treats unsold and cancelled players as unsold", () => {
    const pool = classifyAvailable([nom(1, "unsold", 0), nom(2, "cancelled", 1)], new Set());
    expect(pool.get(1)?.status).toBe("unsold");
    expect(pool.get(2)?.status).toBe("unsold");
  });

  it("goes by the latest nomination, whatever order the rows arrive in", () => {
    const pool = classifyAvailable(
      [
        // Unsold in phase 1, bought in phase 2, then released.
        sold(1, 5),
        nom(1, "unsold", 0),
        // Released, then found no buyer in the mini auction.
        nom(2, "unsold", 9),
        sold(2, 1),
      ],
      new Set(),
    );
    expect(pool.get(1)?.status).toBe("released");
    expect(pool.get(2)).toMatchObject({ status: "unsold", releasedBy: null, releasedPrice: null });
  });

  it("reports the most recent team when a player was released twice", () => {
    const pool = classifyAvailable([sold(1, 0, "team-a", 5), sold(1, 5, "team-b", 8)], new Set());
    expect(pool.get(1)).toMatchObject({ releasedBy: "team-b", releasedPrice: 8 });
  });

  it("keeps a released player listed while they are being auctioned again", () => {
    const pool = classifyAvailable([sold(1, 0), nom(1, "open", 5)], new Set());
    expect(pool.get(1)).toMatchObject({ status: "released", onBlock: true });
  });

  it("ignores a player who is only being nominated for the first time", () => {
    expect(classifyAvailable([nom(1, "open", 0)], new Set()).size).toBe(0);
  });
});

describe("upsertNomination", () => {
  it("adds new nominations and applies status changes", () => {
    const open = nom(1, "open", 0);
    const list = upsertNomination([], open);
    expect(list).toEqual([open]);
    expect(upsertNomination(list, { ...open, status: "unsold" })[0]?.status).toBe("unsold");
  });

  it("returns the same array for a bid, which changes nothing relevant", () => {
    const open = nom(1, "open", 0);
    const list = [open];
    expect(upsertNomination(list, { ...open })).toBe(list);
  });
});
