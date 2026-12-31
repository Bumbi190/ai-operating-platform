import { VIMELO_PROJECT_ID } from "../vimelo-sales/hub.mjs";
import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/atlas/project-analytics/handlarborsen-posthog-traffic", () => ({
  loadHandlarborsenTraffic: vi.fn(),
}));
vi.mock("@/lib/atlas/project-analytics/handlarborsen-marketplace-read", () => ({
  loadHandlarborsenMarketplaceReport: vi.fn(),
}));
import { buildCompanyMetrics } from "../overview/company-metrics-reader";
import {
  HANDLARBORSEN_PROJECT_ID,
  HANDLARBORSEN_PROJECT_SLUG,
} from "../atlas/collectors/handlarborsen-marketplace";
import { FAMILY_SOCIAL_PROJECT_ID } from "../social-launch/scheduling/policy";
import { loadHandlarborsenTraffic } from "../atlas/project-analytics/handlarborsen-posthog-traffic";
const OWNER = "11111111-1111-1111-1111-111111111111",
  P = "22222222-2222-2222-2222-222222222222",
  A = "33333333-3333-3333-3333-333333333333",
  B = "44444444-4444-4444-4444-444444444444";
const now = new Date("2026-12-31T12:00:00Z");
const project = {
  id: P,
  owner_id: OWNER,
  slug: "demo",
  name: "Demo",
  project_lifecycle: { state: "active" },
};
const archived = {
  ...project,
  id: A,
  slug: "archived",
  project_lifecycle: { state: "archived" },
};
const binding = {
  binding_id: B,
  project_id: P,
  platform: "instagram",
  external_account_id: "123",
  account_label: "Test",
  credential_source: "project_store",
  verification: "provider_attested",
  verified_at: "2026-12-20T00:00:00Z",
  bound_by: "user:" + OWNER,
  bound_at: "2026-12-20T00:00:00Z",
  blocked_at: null,
  blocked_reason: null,
  superseded_at: null,
};
const account = {
  project_id: P,
  platform: "instagram",
  snapshot_date: "2026-12-31",
  captured_at: "2026-12-31T07:00:00Z",
  user_identity: "123",
  followers: 50,
  ig_followers: "50",
  media_count: 3,
  ig_media_count: "3",
};
function fixture(
  opts: {
    change?: "binding" | "owner";
    accountError?: boolean;
    cross?: boolean;
    projects?: any[];
    noBinding?: boolean;
  } = {},
) {
  const calls: { table: string; filters: Record<string, unknown> }[] = [];
  let projectReads = 0,
    bindingReads = 0;
  const db = {
    from(table: string) {
      const filters: Record<string, unknown> = {},
        q: any = {
          select: () => q,
          eq: (k: string, v: unknown) => {
            filters[k] = v;
            return q;
          },
          in: (k: string, v: unknown) => {
            filters[k] = v;
            return q;
          },
          is: (k: string, v: unknown) => {
            filters[k] = v;
            return q;
          },
          not: () => q,
          order: () => q,
          limit: () => q,
          then(resolve: (r: unknown) => unknown) {
            calls.push({ table, filters: { ...filters } });
            let data: unknown[] = [];
            if (table === "projects") {
              projectReads++;
              data =
                opts.change === "owner" && projectReads > 1
                  ? [archived]
                  : (opts.projects ?? [project, archived]);
            } else if (table === "social_account_bindings") {
              bindingReads++;
              data = opts.noBinding
                ? []
                : [
                    opts.change === "binding" && bindingReads > 1
                      ? { ...binding, blocked_at: "2026-12-31T11:00:00Z" }
                      : binding,
                  ];
            } else if (table === "revenue_snapshots")
              data = [
                {
                  project_id: FAMILY_SOCIAL_PROJECT_ID,
                  snapshot_date: "2026-12-31",
                  captured_at: "2026-12-31T07:00:00Z",
                  currency: "sek",
                  active_subscribers: 0,
                  mrr_sek: 99,
                },
              ];
            else if (table === "account_snapshots")
              data = [opts.cross ? { ...account, project_id: A } : account];
            return Promise.resolve(
              resolve({
                data,
                error:
                  opts.accountError && table === "account_snapshots"
                    ? { message: "no" }
                    : null,
                count: data.length,
              }),
            );
          },
        };
      return q;
    },
  };
  return { db, calls };
}
describe("owner-scoped source composition", () => {
  it("excludes archived projects and never reads providers for arbitrary project", async () => {
    const { db, calls } = fixture();
    const marketplace = vi.fn();
    const v = await buildCompanyMetrics({
      db,
      userId: OWNER,
      now,
      marketplace,
    });
    expect(v.state).toBe("complete");
    expect(v.companies.map((p) => p.id)).toEqual([P]);
    expect(v.companies[0].website.state).toBe("not_connected");
    expect(
      v.companies[0].social.find((s) => s.title === "Instagram")?.metrics[0]
        .value,
    ).toBe(50);
    expect(marketplace).not.toHaveBeenCalled();
    for (const c of calls.filter((c) => c.table !== "projects"))
      expect(c.filters.project_id).toEqual(
        c.table === "social_account_bindings" ? [P] : P,
      );
  });
  it("only canonical Handlarborsen and Family projects receive their distinct business sources", async () => {
    const hb = {
        ...project,
        id: HANDLARBORSEN_PROJECT_ID,
        slug: HANDLARBORSEN_PROJECT_SLUG,
      },
      fs = {
        ...project,
        id: FAMILY_SOCIAL_PROJECT_ID,
        slug: "familje-stunden",
      };
    const { db, calls } = fixture({
      projects: [hb, fs, project, archived],
      noBinding: true,
    });
    const snapshot = {
      definitionId: "handlarborsen-production-v2",
      dataScope: "production_excluding_quarantined_test",
      excludedTestOrganisations: 1,
      snapshotDate: "2026-12-31",
      observedAt: "2026-12-31T07:00:00Z",
      completeness: "complete",
      freshness: "fresh",
      metrics: [
        {
          key: "companies_registered_total",
          label: "Organisationer",
          value: 8,
        },
      ],
    };
    const prev = {
      ...snapshot,
      snapshotDate: "2026-12-29",
      observedAt: "2026-12-29T07:00:00Z",
      metrics: [
        {
          key: "companies_registered_total",
          label: "Organisationer",
          value: 7,
        },
      ],
    };
    const marketplace = vi.fn().mockResolvedValue({
      status: "ok",
      report: {
        state: "ok",
        latest: snapshot,
        collection: null,
        history: {
          series: [
            snapshot,
            { ...prev, snapshotDate: "2026-12-30", definitionId: "old" },
            prev,
          ],
        },
      },
    });
    const traffic = {
      status:"available" as const, days:Array.from({length:7},(_,i)=>({date:`2026-12-${i+25}`,pageviews:i===6?1:0,visitors:i===6?1:0})),
      totalPageviews:1, periodVisitors:{status:"available" as const,count:1},sessions:{status:"available" as const,count:1},
      checkedAt:"2026-12-31T11:55:00Z",firstDate:"2026-12-25",lastDate:"2026-12-31",dailyStatus:"available" as const,
    };
    vi.mocked(loadHandlarborsenTraffic).mockClear().mockResolvedValue(traffic);
    const r = await buildCompanyMetrics({
      db,
      userId: OWNER,
      now,
      marketplace,
    });
    expect(r.companies.length).toBe(3);
    expect(marketplace).toHaveBeenCalledTimes(1);
    expect(r.companies[0].website).toMatchObject({
      state: "fresh", at:"2026-12-31T11:55:00.000Z",
      metrics: [{value:1},{value:1,points:traffic.days.map(row=>({date:row.date,value:row.pageviews}))},{value:1}],
      href: "/projects/" + HANDLARBORSEN_PROJECT_SLUG,
      note:expect.stringContaining("2026-12-25–2026-12-31 UTC"),
    });
    expect(loadHandlarborsenTraffic).toHaveBeenCalledTimes(1);
    expect(loadHandlarborsenTraffic).toHaveBeenCalledWith(
      expect.objectContaining({id:HANDLARBORSEN_PROJECT_ID,slug:HANDLARBORSEN_PROJECT_SLUG}),
      {allowedProjectIds:[HANDLARBORSEN_PROJECT_ID,FAMILY_SOCIAL_PROJECT_ID,P]}, {now});
    const single=fixture({projects:[hb,fs,project,archived],noBinding:true});
    const projectStats=await buildCompanyMetrics({db:single.db,userId:OWNER,now,slug:HANDLARBORSEN_PROJECT_SLUG,marketplace});
    expect(projectStats.companies[0].website).toEqual(r.companies[0].website);
    expect(loadHandlarborsenTraffic).toHaveBeenCalledTimes(2);
    vi.mocked(loadHandlarborsenTraffic).mockReset();
    expect(r.companies[0].business?.metrics[0]).toMatchObject({
      value: 8,
      points: [
        { date: "2026-12-29", value: 7 },
        { date: "2026-12-31", value: 8 },
      ],
    });
    expect(r.companies[1].business?.metrics[0].value).toBe(0);
    expect(r.companies[2].business).toBeUndefined();
    expect(
      calls
        .filter((c) => c.table === "revenue_snapshots")
        .map((c) => c.filters.project_id),
    ).toEqual([FAMILY_SOCIAL_PROJECT_ID]);
  });
  it("links only the canonical owned VIMELO project, without new sales reads", async () => {
    const v = {
      ...project,
      id: VIMELO_PROJECT_ID,
      slug: "vimelo",
      name: "VIMELO",
    };
    const { db, calls } = fixture({
      projects: [v, project, archived],
      noBinding: true,
    });
    const r = await buildCompanyMetrics({ db, userId: OWNER, now });
    expect(r.companies[0].business).toMatchObject({
      state: "unavailable",
      metrics: [],
      href: "/projects/vimelo",
    });
    expect(r.companies[1].business).toBeUndefined();
    expect(
      calls.every((c) =>
        ["projects", "social_account_bindings"].includes(c.table),
      ),
    ).toBe(true);
    const wrong = fixture({
      projects: [{ ...project, slug: "vimelo" }],
      noBinding: true,
    });
    expect(
      (await buildCompanyMetrics({ db: wrong.db, userId: OWNER, now }))
        .companies[0].business,
    ).toBeUndefined();
  });
  it("unknown caller or archived slug produces no source reads", async () => {
    const { db, calls } = fixture();
    expect((await buildCompanyMetrics({ db, userId: "", now })).state).toBe(
      "unavailable",
    );
    expect(calls).toEqual([]);
    expect(
      (await buildCompanyMetrics({ db, userId: OWNER, now, slug: "archived" }))
        .companies,
    ).toEqual([]);
    expect(calls.every((c) => c.table === "projects")).toBe(true);
  });
  it("rejects binding changed during read and ownership/lifecycle change", async () => {
    const b = fixture({ change: "binding" }),
      o = fixture({ change: "owner" });
    const result = await buildCompanyMetrics({ db: b.db, userId: OWNER, now });
    expect(
      result.companies[0].social.every(
        (s) => s.state === "unavailable" && s.metrics.length === 0,
      ),
    ).toBe(true);
    expect(
      (await buildCompanyMetrics({ db: o.db, userId: OWNER, now })).state,
    ).toBe("unavailable");
  });
  it("source errors and cross-project returned rows remain unavailable, never zero", async () => {
    for (const opts of [{ accountError: true }, { cross: true }]) {
      const { db } = fixture(opts),
        r = await buildCompanyMetrics({ db, userId: OWNER, now });
      expect(
        r.companies[0].social.find((s) => s.title === "Instagram"),
      ).toMatchObject({ state: "unavailable", metrics: [] });
    }
  });
});
