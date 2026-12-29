import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface Row {
  key: string;
  value: unknown;
  updated_at: string;
  ttl_ms: number;
}

/** In-memory `fpl_cache` table, shared by every simulated server instance. */
const db = vi.hoisted(() => ({
  rows: new Map<string, unknown>(),
  failReads: false,
  failWrites: false,
  failPayloadWrites: false,
  fullReads: 0,
  payloadWrites: 0,
  queries: 0,
}));

vi.mock("@supabase/supabase-js", () => {
  const rows = () => db.rows as Map<string, Row>;
  const failure = { code: "57014", message: "canceling statement due to statement timeout" };

  function from() {
    let op: "select" | "update" | "upsert" = "select";
    let columns = "";
    let payload: Partial<Row> = {};
    let key = "";
    let before: string | null = null;
    let ignoreDuplicates = false;

    async function run() {
      await Promise.resolve();
      db.queries++;
      if (op === "select") {
        if (db.failReads) return { data: null, error: failure };
        if (key === "fpl_data" && columns.split(/,\s*/).includes("value")) db.fullReads++;
        const row = rows().get(key);
        return { data: row ? [structuredClone(row)] : [], error: null };
      }
      const isPayload = op === "upsert" && payload.key === "fpl_data";
      if (isPayload) db.payloadWrites++;
      if (db.failWrites || (isPayload && db.failPayloadWrites)) {
        return { data: null, error: failure };
      }
      if (op === "update") {
        const row = rows().get(key);
        if (!row || (before && !(Date.parse(row.updated_at) < Date.parse(before)))) {
          return { data: [], error: null };
        }
        Object.assign(row, payload);
        return { data: [{ key }], error: null };
      }
      const id = payload.key as string;
      if (ignoreDuplicates && rows().has(id)) return { data: [], error: null };
      rows().set(id, structuredClone(payload) as Row);
      return { data: [{ key: id }], error: null };
    }

    const builder = {
      select(cols: string) {
        columns = cols;
        return builder;
      },
      update(value: Partial<Row>) {
        op = "update";
        payload = value;
        return builder;
      },
      upsert(value: Partial<Row>, opts?: { ignoreDuplicates?: boolean }) {
        op = "upsert";
        payload = value;
        ignoreDuplicates = opts?.ignoreDuplicates ?? false;
        return builder;
      },
      eq(_col: string, value: string) {
        key = value;
        return builder;
      },
      lt(_col: string, value: string) {
        before = value;
        return builder;
      },
      async single() {
        const { data, error } = await run();
        if (error) return { data: null, error };
        return data?.[0]
          ? { data: data[0], error: null }
          : { data: null, error: { code: "PGRST116", message: "0 rows" } };
      },
      then(resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) {
        return run().then(resolve, reject);
      },
    };
    return builder;
  }

  return { createClient: () => ({ from }) };
});

const NOW = new Date("2026-12-29T17:12:00Z");
const HOUR = 60 * 60 * 1000;

let upstreamCalls = 0;
let upstreamDown = false;

/** A fresh module registry stands in for a separate Vercel function instance. */
async function newInstance() {
  vi.resetModules();
  return import("@/lib/fpl-data");
}

function seedPayload(ageMs: number, gameweek = 1) {
  db.rows.set("fpl_data", {
    key: "fpl_data",
    value: {
      players: [],
      teams: [],
      events: [],
      fixtures: [],
      currentGameweek: gameweek,
      liveGameweek: gameweek,
      dailyPriceHistory: { "2026-12-29": {} },
      ukDate: "2026-12-29",
    },
    updated_at: new Date(Date.now() - ageMs).toISOString(),
    ttl_ms: 5 * 60 * 1000,
  });
}

function seedPrices() {
  db.rows.set("fpl_daily_prices", {
    key: "fpl_daily_prices",
    value: {
      date: "2026-12-29",
      baselinePrices: { "1": 50 },
      todayChanges: {},
      history: { "2026-12-28": { "1": 1 }, "2026-12-29": {} },
    },
    updated_at: new Date().toISOString(),
    ttl_ms: 24 * HOUR,
  });
}

const priceHistory = () =>
  (db.rows.get("fpl_daily_prices") as { value: { history: Record<string, unknown> } }).value
    .history;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.spyOn(console, "error").mockImplementation(() => {});
  db.rows.clear();
  Object.assign(db, {
    failReads: false,
    failWrites: false,
    failPayloadWrites: false,
    fullReads: 0,
    payloadWrites: 0,
    queries: 0,
  });
  upstreamCalls = 0;
  upstreamDown = false;
  seedPrices();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (upstreamDown) return new Response("down", { status: 503 });
      if (url.includes("bootstrap-static")) {
        upstreamCalls++;
        return Response.json({
          elements: [{ id: 1, team: 1, element_type: 1, now_cost: 50, code: 1 }],
          teams: [],
          events: [{ id: 17, is_current: true, finished: false }],
          total_players: 100,
        });
      }
      return Response.json([]);
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("cached payload contents", () => {
  it("drops FPL fields the app never reads", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        Response.json(
          url.includes("bootstrap-static")
            ? {
                elements: [
                  {
                    id: 1,
                    team: 1,
                    element_type: 1,
                    now_cost: 50,
                    code: 1,
                    news: "",
                    chance_of_playing_next_round: null,
                    opta_code: "p1",
                    price_change_projections: [
                      { offset: 0, projected_percent: "42.0", likelihood: 1 },
                    ],
                  },
                ],
                teams: [],
                events: [{ id: 17, is_current: true, finished: false }],
              }
            : [
                {
                  id: 9,
                  event: 17,
                  team_h: 1,
                  team_a: 2,
                  finished: true,
                  stats: [{}],
                  pulse_id: 3,
                },
              ],
        ),
      ),
    );
    const { getFplData } = await newInstance();
    const { players, fixtures } = await getFplData();

    expect(players[0]).not.toHaveProperty("opta_code");
    expect(players[0]).not.toHaveProperty("price_change_projections");
    // Values derived from dropped fields, and empty values, must survive.
    expect(players[0]).toMatchObject({
      price_change_projected_percent: "42.0",
      price: 5,
      news: "",
      chance_of_playing_next_round: null,
    });
    expect(fixtures).toEqual([{ id: 9, event: 17, team_h: 1, team_a: 2, finished: true }]);
  });
});

describe("getFplData under load", () => {
  it("reads the full payload once for repeated requests on one instance", async () => {
    seedPayload(1000);
    const { getFplData } = await newInstance();
    for (let i = 0; i < 20; i++) await getFplData();
    expect(db.fullReads).toBe(1);
    expect(db.queries).toBe(1);
    expect(upstreamCalls).toBe(0);
  });

  it("shares one refresh between concurrent requests on one instance", async () => {
    seedPayload(HOUR);
    const { getFplData } = await newInstance();
    await Promise.all(Array.from({ length: 30 }, () => getFplData()));
    expect(upstreamCalls).toBe(1);
    expect(db.payloadWrites).toBe(1);
  });

  it("lets only one instance refresh while the others serve the stale payload", async () => {
    seedPayload(HOUR);
    const instances = [];
    for (let i = 0; i < 10; i++) instances.push(await newInstance());
    const results = await Promise.all(instances.map((m) => m.getFplData()));
    expect(upstreamCalls).toBe(1);
    expect(db.payloadWrites).toBe(1);
    expect(results.filter((r) => r.currentGameweek === 1)).toHaveLength(9);
  });

  it("does not repeat a failed write on every request", async () => {
    seedPayload(HOUR);
    db.failPayloadWrites = true;
    expect((await (await newInstance()).getFplData()).currentGameweek).toBe(17);
    for (let i = 0; i < 5; i++) {
      expect((await (await newInstance()).getFplData()).currentGameweek).toBe(1);
    }
    expect(db.payloadWrites).toBe(1);
  });

  it("tries again once the lease has expired", async () => {
    seedPayload(HOUR);
    db.failPayloadWrites = true;
    await (await newInstance()).getFplData();
    db.failPayloadWrites = false;
    vi.setSystemTime(NOW.getTime() + 61_000);
    expect((await (await newInstance()).getFplData()).currentGameweek).toBe(17);
    expect(db.payloadWrites).toBe(2);
  });

  it("serves the stale payload when FPL is down", async () => {
    seedPayload(HOUR);
    upstreamDown = true;
    const { getFplData } = await newInstance();
    expect((await getFplData()).currentGameweek).toBe(1);
  });

  it("falls back to FPL without writing when the database is down", async () => {
    db.failReads = true;
    const { getFplData } = await newInstance();
    expect((await getFplData()).currentGameweek).toBe(17);
    expect((await getFplData()).currentGameweek).toBe(17);
    expect(upstreamCalls).toBe(1);
    expect(db.payloadWrites).toBe(0);
  });

  it("keeps serving from memory when the database goes down later", async () => {
    seedPayload(1000);
    const { getFplData } = await newInstance();
    await getFplData();
    db.failReads = true;
    vi.setSystemTime(NOW.getTime() + HOUR);
    expect((await getFplData()).currentGameweek).toBe(1);
    expect(upstreamCalls).toBe(0);
  });

  it("picks up a newer payload written by another instance", async () => {
    seedPayload(1000, 1);
    const { getFplData } = await newInstance();
    expect((await getFplData()).currentGameweek).toBe(1);
    vi.setSystemTime(NOW.getTime() + 31_000);
    seedPayload(0, 2);
    expect((await getFplData()).currentGameweek).toBe(2);
  });

  it("fills an empty cache", async () => {
    const { getFplData } = await newInstance();
    expect((await getFplData()).currentGameweek).toBe(17);
    expect(db.payloadWrites).toBe(1);
  });
});

describe("refreshFplData", () => {
  it("collapses repeated manual refreshes into one", async () => {
    seedPayload(1000);
    const { refreshFplData } = await newInstance();
    for (let i = 0; i < 5; i++) {
      expect((await refreshFplData()).currentGameweek).toBe(17);
    }
    expect(upstreamCalls).toBe(1);
    expect(db.payloadWrites).toBe(1);
  });

  it("reports failure when FPL is down", async () => {
    seedPayload(1000);
    upstreamDown = true;
    const { refreshFplData } = await newInstance();
    await expect(refreshFplData()).rejects.toThrow();
  });
});

describe("price history safety", () => {
  it("never overwrites the history when it could not be read", async () => {
    db.failReads = true;
    const { syncDailyPrices } = await newInstance();
    await expect(syncDailyPrices()).rejects.toThrow();
    expect(priceHistory()).toHaveProperty("2026-12-28");
    expect(db.payloadWrites).toBe(0);
  });

  it("fails the sync when the snapshot could not be saved", async () => {
    vi.setSystemTime(NOW.getTime() + 24 * HOUR);
    db.failWrites = true;
    const { syncDailyPrices } = await newInstance();
    await expect(syncDailyPrices()).rejects.toThrow();
  });

  it("still creates the first snapshot when none exists", async () => {
    db.rows.clear();
    const { syncDailyPrices } = await newInstance();
    expect((await syncDailyPrices()).success).toBe(true);
    expect(db.rows.has("fpl_daily_prices")).toBe(true);
  });
});
