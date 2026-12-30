import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

/** The nomination columns needed to tell released and unsold players apart. */
export type PoolNomination = {
  id: string;
  fpl_player_id: number;
  status: string | null;
  created_at: string | null;
  winning_participant_id: string | null;
  winning_price: number | null;
};

export type AvailableEntry = {
  /** released: sold earlier, owned by nobody now. unsold: last put up without a buyer. */
  status: "released" | "unsold";
  /** Being auctioned right now (an open nomination exists). */
  onBlock: boolean;
  /** Team and price of the sale that was undone. Only set for released players. */
  releasedBy: string | null;
  releasedPrice: number | null;
};

const NOMINATION_COLUMNS =
  "id,fpl_player_id,status,created_at,winning_participant_id,winning_price" as const;

/** PostgREST returns at most this many rows per request (`max_rows`). */
const PAGE_SIZE = 1000;

function timeOf(n: PoolNomination): number {
  return n.created_at ? Date.parse(n.created_at) : 0;
}

/**
 * Works out which players are up for grabs from the auction history.
 *
 * Releasing a player deletes the `auction_results` row but leaves the "sold"
 * nomination behind, so "last sold, but owned by nobody" means released. Only
 * the latest finished nomination counts: a player can go through several phases.
 */
export function classifyAvailable(
  nominations: readonly PoolNomination[],
  ownedPlayerIds: ReadonlySet<number>,
): Map<number, AvailableEntry> {
  const latest = new Map<number, PoolNomination>();
  const openIds = new Set<number>();

  for (const n of nominations) {
    if (ownedPlayerIds.has(n.fpl_player_id)) continue;
    if (n.status === "open") {
      openIds.add(n.fpl_player_id);
      continue;
    }
    if (n.status !== "sold" && n.status !== "unsold" && n.status !== "cancelled") continue;
    const current = latest.get(n.fpl_player_id);
    if (!current || timeOf(n) >= timeOf(current)) latest.set(n.fpl_player_id, n);
  }

  const available = new Map<number, AvailableEntry>();
  for (const [playerId, n] of latest) {
    const released = n.status === "sold";
    available.set(playerId, {
      status: released ? "released" : "unsold",
      onBlock: openIds.has(playerId),
      releasedBy: released ? n.winning_participant_id : null,
      releasedPrice: released && n.winning_price !== null ? Number(n.winning_price) : null,
    });
  }
  return available;
}

/**
 * Adds or updates one nomination. Returns the same array when nothing relevant
 * changed: every bid updates the nomination row, and those must not re-rank.
 */
export function upsertNomination(
  list: PoolNomination[],
  incoming: PoolNomination,
): PoolNomination[] {
  const index = list.findIndex((n) => n.id === incoming.id);
  const existing = list[index];
  if (!existing) return [...list, incoming];
  if (
    existing.status === incoming.status &&
    existing.winning_participant_id === incoming.winning_participant_id &&
    existing.winning_price === incoming.winning_price
  ) {
    return list;
  }
  return list.map((n, i) => (i === index ? incoming : n));
}

/** All nominations of a league, oldest first. Null when any page fails to load. */
export async function fetchLeagueNominations(
  client: SupabaseClient<Database>,
  leagueId: string,
): Promise<PoolNomination[] | null> {
  const all: PoolNomination[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await client
      .from("auction_nominations")
      .select(NOMINATION_COLUMNS)
      .eq("league_id", leagueId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) return null;
    all.push(...data);
    if (data.length < PAGE_SIZE) return all;
  }
}
