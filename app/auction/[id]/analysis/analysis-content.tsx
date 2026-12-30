"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { IndexBuilderClient } from "@/app/index-builder/index-builder-client";
import {
  classifyAvailable,
  fetchLeagueNominations,
  upsertNomination,
  type PoolNomination,
} from "@/lib/auction-pool";
import { createSupabaseBrowserClient } from "@/lib/supabase-browser";
import { cn } from "@/lib/utils";
import type { EnrichedPlayer } from "@/lib/fpl-types";

type OwnedPlayer = { id: string; fpl_player_id: number };
type PoolFilter = "all" | "released" | "unsold";

const FILTER_LABELS: Record<PoolFilter, string> = {
  all: "All",
  released: "Released",
  unsold: "Unsold",
};

const EMPTY_MESSAGES: Record<PoolFilter, string> = {
  all: "No released or unsold players match right now. They appear here as soon as the auctioneer releases a player or one goes unsold.",
  released: "No released players match right now.",
  unsold: "No unsold players match right now.",
};

type AnalysisContentProps = Readonly<{
  leagueId: string;
  leagueName: string;
  players: EnrichedPlayer[];
  initialNominations: PoolNomination[];
  initialOwned: OwnedPlayer[];
  teams: { id: string; name: string }[];
}>;

export function AnalysisContent({
  leagueId,
  leagueName,
  players,
  initialNominations,
  initialOwned,
  teams,
}: AnalysisContentProps) {
  const [nominations, setNominations] = useState(initialNominations);
  const [owned, setOwned] = useState(initialOwned);
  const [filter, setFilter] = useState<PoolFilter>("all");

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();

    // Catches anything missed before the channel opened or while it was down.
    async function resync() {
      const [noms, { data: results }] = await Promise.all([
        fetchLeagueNominations(supabase, leagueId),
        supabase.from("auction_results").select("id,fpl_player_id").eq("league_id", leagueId),
      ]);
      if (noms) setNominations(noms);
      if (results) setOwned(results);
    }

    const leagueFilter = `league_id=eq.${leagueId}`;
    const channel = supabase
      .channel(`analysis-${leagueId}`)
      .on<PoolNomination>(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "auction_nominations", filter: leagueFilter },
        ({ new: row }) => setNominations((prev) => upsertNomination(prev, row)),
      )
      .on<PoolNomination>(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "auction_nominations", filter: leagueFilter },
        ({ new: row }) => setNominations((prev) => upsertNomination(prev, row)),
      )
      .on<OwnedPlayer>(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "auction_results", filter: leagueFilter },
        ({ new: row }) =>
          setOwned((prev) =>
            prev.some((r) => r.id === row.id)
              ? prev
              : [...prev, { id: row.id, fpl_player_id: row.fpl_player_id }],
          ),
      )
      // Delete events only carry the row id, so they can't be filtered by league.
      .on<OwnedPlayer>(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "auction_results" },
        ({ old: row }) =>
          setOwned((prev) =>
            prev.some((r) => r.id === row.id) ? prev.filter((r) => r.id !== row.id) : prev,
          ),
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") resync().catch(() => {});
      });

    return () => {
      supabase.removeChannel(channel).catch(() => {});
    };
  }, [leagueId]);

  const available = useMemo(
    () => classifyAvailable(nominations, new Set(owned.map((r) => r.fpl_player_id))),
    [nominations, owned],
  );

  const pools = useMemo(() => {
    const all = players.filter((p) => available.has(p.id));
    return {
      all,
      released: all.filter((p) => available.get(p.id)?.status === "released"),
      unsold: all.filter((p) => available.get(p.id)?.status === "unsold"),
    };
  }, [players, available]);

  const teamNames = useMemo(() => new Map(teams.map((t) => [t.id, t.name])), [teams]);

  function renderPlayerNote(playerId: number) {
    const entry = available.get(playerId);
    if (!entry) return null;
    const team = entry.releasedBy ? teamNames.get(entry.releasedBy) : undefined;
    return (
      <div className="text-[11px] text-muted-foreground">
        <span className="font-medium text-foreground">
          {entry.status === "released" ? "Released" : "Unsold"}
        </span>
        {team && ` by ${team}`}
        {entry.releasedPrice !== null && ` · was £${entry.releasedPrice}m`}
        {entry.onBlock && <span className="font-medium text-primary"> · Bidding now</span>}
      </div>
    );
  }

  function exportNote(playerId: number): string {
    const entry = available.get(playerId);
    if (!entry) return "";
    if (entry.status === "unsold") return "Unsold";
    const team = entry.releasedBy ? teamNames.get(entry.releasedBy) : undefined;
    const price = entry.releasedPrice !== null ? `, was £${entry.releasedPrice}m` : "";
    return `Released${team ? ` by ${team}` : ""}${price}`;
  }

  return (
    <IndexBuilderClient
      players={pools[filter]}
      title="Auction Analysis"
      description={`Released and unsold players in ${leagueName} right now, ranked by the stats you weight (1–10). Scores compare these players only with each other.`}
      poolKey={filter}
      maxRanked={null}
      renderPlayerNote={renderPlayerNote}
      emptyMessage={EMPTY_MESSAGES[filter]}
      showPositionFilter
      exportOptions={{
        title: `Auction Analysis: ${leagueName}`,
        filters: [filter === "all" ? "Released and unsold" : FILTER_LABELS[filter]],
        playerNote: exportNote,
      }}
      headerSlot={
        <Link
          href={`/auction/${leagueId}`}
          className="mb-2 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="size-3.5" />
          Lobby
        </Link>
      }
      filterSlot={
        <div
          role="group"
          aria-label="Show players"
          className="flex flex-wrap gap-1.5 px-4 sm:px-5 py-2.5 border-b border-border/50"
        >
          {(Object.keys(FILTER_LABELS) as PoolFilter[]).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
              className={cn(
                "text-xs px-3 py-1.5 rounded-full border font-medium transition-colors",
                filter === key
                  ? "bg-primary text-primary-foreground border-primary"
                  : "border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted",
              )}
            >
              {FILTER_LABELS[key]} <span className="tabular-nums">{pools[key].length}</span>
            </button>
          ))}
        </div>
      }
    />
  );
}
