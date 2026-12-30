import type { ReactNode } from "react";
import Link from "next/link";
import { getFplData } from "@/lib/fpl-data";
import { fetchLeagueNominations } from "@/lib/auction-pool";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { AnalysisContent } from "./analysis-content";

function Notice({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-12 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}

export async function AnalysisLoader({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();

  const [{ data: auth }, { data: league }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from("leagues").select("name,created_by").eq("id", id).maybeSingle(),
  ]);
  if (!league) return <Notice>Auction not found.</Notice>;

  const user = auth.user;
  let allowed = !!user && user.id === league.created_by;
  if (user && !allowed) {
    const { data: membership } = await supabase
      .from("team_members")
      .select("id")
      .eq("league_id", id)
      .eq("user_id", user.id)
      .eq("status", "approved")
      .maybeSingle();
    allowed = !!membership;
  }
  if (!allowed) {
    return (
      <Notice>
        <p>Auction Analysis is for approved team members of this auction.</p>
        <Link href={`/auction/${id}`} className="mt-3 inline-block text-primary hover:underline">
          Back to the lobby
        </Link>
      </Notice>
    );
  }

  const [fplData, nominations, ownedRes, teamsRes] = await Promise.all([
    getFplData().catch(() => null),
    fetchLeagueNominations(supabase, id),
    supabase.from("auction_results").select("id,fpl_player_id").eq("league_id", id),
    supabase.from("participants").select("id,name").eq("league_id", id),
  ]);
  if (!fplData || !nominations || !ownedRes.data) {
    return <Notice>Failed to load the auction&apos;s players. Please try again.</Notice>;
  }

  return (
    <AnalysisContent
      leagueId={id}
      leagueName={league.name}
      players={fplData.players}
      initialNominations={nominations}
      initialOwned={ownedRes.data}
      teams={teamsRes.data ?? []}
    />
  );
}
