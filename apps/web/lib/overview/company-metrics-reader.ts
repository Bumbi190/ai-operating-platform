import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { projectLifecycleState } from "@/lib/project/lifecycle/list";
import { listActiveBindings, isProjectId } from "@/lib/media/social-bindings";
import { VIMELO_PROJECT_ID } from "@/lib/vimelo-sales/hub.mjs";
import { FAMILY_SOCIAL_PROJECT_ID } from "@/lib/social-launch/scheduling/policy";
import {
  HANDLARBORSEN_PROJECT_ID,
  HANDLARBORSEN_PROJECT_SLUG,
} from "@/lib/atlas/collectors/handlarborsen-marketplace";
import { loadHandlarborsenMarketplaceReport } from "@/lib/atlas/project-analytics/handlarborsen-marketplace-read";
import { loadHandlarborsenTraffic, type HandlarborsenTraffic, type TrafficSessions } from "@/lib/atlas/project-analytics/handlarborsen-posthog-traffic";
import {
  PLATFORMS,
  accountCard,
  latestMedia,
  stripeCard,
  missing,
  count,
  day,
  time,
  type Company,
  type CompanyMetrics,
  type SourceCard,
  type Row,
  type Binding,
} from "./company-metrics";
type Db = any;
const MAX_PROJECTS = 64;
const ACCOUNT_FIELDS =
  "project_id,platform,snapshot_date,captured_at,followers,media_count,reach,profile_views,identity:raw->>id,user_identity:raw->>user_id,channel_identity:raw->items->0->>id,fb_followers:raw->>followers_count,fb_likes:raw->>fan_count,ig_followers:raw->>followers_count,ig_media_count:raw->>media_count,yt_followers:raw->items->0->statistics->>subscriberCount,yt_media_count:raw->items->0->statistics->>videoCount,yt_views:raw->items->0->statistics->>viewCount,yt_hidden:raw->items->0->statistics->>hiddenSubscriberCount";
export type BusinessResult = {
  state: "complete" | "unavailable";
  companies: CompanyMetrics[];
};
const unavailable = (): BusinessResult => ({
  state: "unavailable",
  companies: [],
});
async function registry(db: Db, userId: string): Promise<Company[] | null> {
  try {
    const {
      data,
      error,
      count: total,
    } = await db
      .from("projects")
      .select("id,owner_id,slug,name,project_lifecycle(state)", {
        count: "exact",
      })
      .eq("owner_id", userId)
      .order("id")
      .limit(MAX_PROJECTS + 1);
    if (
      error ||
      !Array.isArray(data) ||
      data.length !== total ||
      data.length > MAX_PROJECTS
    )
      return null;
    const ids = new Set<string>();
    const companies: Company[] = [];
    for (const p of data) {
      if (
        p.owner_id !== userId ||
        !isProjectId(p.id) ||
        ids.has(p.id) ||
        typeof p.slug !== "string" ||
        !p.slug ||
        typeof p.name !== "string" ||
        !p.name
      )
        return null;
      ids.add(p.id);
      if (projectLifecycleState(p) === "active")
        companies.push({ id: p.id, slug: p.slug, name: p.name });
    }
    return companies;
  } catch {
    return null;
  }
}
async function rows(
  q: PromiseLike<{ data: unknown; error: unknown }>,
  projectId: string,
  cap: number,
): Promise<Row[] | null> {
  try {
    const r = await q;
    if (
      r.error ||
      !Array.isArray(r.data) ||
      r.data.length > cap ||
      r.data.some((x) => !x || x.project_id !== projectId)
    )
      return null;
    return r.data;
  } catch {
    return null;
  }
}
function sameBindings(a: Binding[] | null, b: Binding[] | null, id: string) {
  if (!a || !b) return false;
  const fingerprint = (xs: Binding[]) =>
    xs
      .filter((x) => x.projectId === id)
      .map((x) =>
        JSON.stringify([
          x.bindingId,
          x.platform,
          x.externalAccountId,
          x.boundAt,
          x.verifiedAt,
          x.blockedAt,
        ]),
      )
      .sort()
      .join("|");
  return fingerprint(a) === fingerprint(b);
}
// Keep the fixed traffic period independent of the dashboard's 7/30-day activity selector.
function handlarborsenTrafficCard(traffic: HandlarborsenTraffic | null | undefined, now: Date, slug: string): SourceCard {
  const title = "Webbtrafik", source = "PostHog · handlarborsen.se", href = "/projects/" + encodeURIComponent(slug);
  const empty = (state: SourceCard["state"], note: string): SourceCard => ({...missing(title,source,state,note),href});
  if (traffic?.status === "not_connected") return empty("not_connected","Handlarbörsens verifierade PostHog-anslutning saknas.");
  const available = traffic?.status === "available" ? traffic : undefined;
  const partial = traffic?.status === "unavailable" || traffic?.status === "missing_permission" ? traffic.nativeOverview : undefined;
  const period = available ?? partial;
  if (!period) return empty("unavailable",traffic?.status === "missing_permission" ? "PostHogs läsbehörighet saknas." : "Inga aktuella verifierade mätvärden kunde hämtas.");
  const at = time(period.checkedAt, now.getTime()+7000), first = day(period.firstDate), last = day(period.lastDate);
  if (!at || !first || !last || last !== now.toISOString().slice(0,10) ||
      Date.parse(last)-Date.parse(first) !== 6*86400000 || now.getTime()-Date.parse(at)>3600000)
    return empty("unavailable","Inga aktuella verifierade mätvärden för rätt period.");
  const value = (metric: TrafficSessions | undefined) => metric?.status === "available" ? count(metric.count) : null;
  const days = available?.days ?? [];
  const validDays = days.length === 7 && days.every((row,i) =>
    row.date === new Date(Date.parse(first)+i*86400000).toISOString().slice(0,10) && count(row.pageviews) !== null);
  const points = validDays ? days.map(row=>({date:row.date,value:row.pageviews})) : undefined;
  const pageviews = available ? count(available.totalPageviews) : value(partial?.views);
  const visitors = value(available?.periodVisitors ?? partial?.visitors);
  const sessions = value(available?.sessions ?? partial?.sessions);
  if (pageviews === null && visitors === null && sessions === null)
    return empty("unavailable","PostHog gav inga verifierbara periodvärden.");
  return {
    title, source, href, state:"fresh", at,
    metrics:[
      {label:"Observerade unika besökare (7 dagar)",value:visitors},
      {label:"Sidvisningar (7 dagar)",value:pageviews,...(pageviews!==null && points?{points}:{})},
      {label:"Sessioner (7 dagar)",value:sessions},
    ],
    note:`Fast period: ${first}–${last} UTC, oberoende av sidans 7/30-dagarsval. Senast hämtade PostHog-mätvärden, inte realtid eller alla faktiska besök. Konfigurerade testkonton exkluderas; dagliga unika summeras inte.` +
      (!validDays ? " Dagliga värden kunde inte verifieras." : available?.dailyPageviewsTotal !== undefined && available.dailyPageviewsTotal !== pageviews ? " Periodvärdet och den separata dagsserien skiljer sig; dagsserien summerar till " + available.dailyPageviewsTotal + "." : "") +
      (pageviews===null || visitors===null || sessions===null ? " Ofullständiga periodvärden visas som okända." : ""),
  };
}
type Dependencies = {
  db: Db;
  userId: string;
  now: Date;
  slug?: string;
  marketplace?: typeof loadHandlarborsenMarketplaceReport;
};
export async function buildCompanyMetrics({
  db,
  userId,
  now,
  slug,
  marketplace = loadHandlarborsenMarketplaceReport,
}: Dependencies): Promise<BusinessResult> {
  if (!isProjectId(userId) || !Number.isFinite(now.getTime()))
    return unavailable();
  const original = await registry(db, userId);
  if (!original) return unavailable();
  const companies = original.filter(
      (p) => slug === undefined || p.slug === slug,
    ),
    ids = companies.map((p) => p.id);
  if (!companies.length) return { state: "complete", companies: [] };
  const result = await listActiveBindings(ids, db);
  const bindings =
    result.ok && result.bindings.every((b) => ids.includes(b.projectId))
      ? result.bindings
      : null;
  const data = await Promise.all(
    companies.map(async (project) => {
      const social = await Promise.all(
        PLATFORMS.map(async (platform) => {
          const matched =
            bindings?.filter(
              (b) => b.projectId === project.id && b.platform === platform,
            ) ?? [];
          if (matched.length !== 1 || matched[0].blockedAt !== null)
            return [
              accountCard(project, platform, bindings, null, now.getTime()),
            ];
          const b = matched[0];
          const account = rows(
            db
              .from("account_snapshots")
              .select(ACCOUNT_FIELDS)
              .eq("project_id", project.id)
              .eq("platform", platform)
              .order("snapshot_date", { ascending: false })
              .limit(30),
            project.id,
            30,
          );
          const publication = rows(
            db
              .from("social_publications")
              .select(
                "project_id,binding_id,account_id,provider_id,updated_at,channel,state",
              )
              .eq("project_id", project.id)
              .eq("binding_id", b.bindingId)
              .eq("account_id", b.externalAccountId)
              .eq("channel", platform)
              .eq("state", "published")
              .not("provider_id", "is", null)
              .order("updated_at", { ascending: false })
              .limit(1),
            project.id,
            1,
          );
          const receipts = await publication;
          const receipt = receipts?.[0];
          const key =
            platform === "facebook"
              ? "facebook_post_id"
              : platform === "instagram"
                ? "instagram_media_id"
                : "youtube_video_id";
          const insights =
            receipt &&
            typeof receipt.provider_id === "string" &&
            receipt.provider_id.length <= 128
              ? await rows(
                  db
                    .from("media_insights")
                    .select(
                      "project_id,platform,instagram_media_id,facebook_post_id,youtube_video_id,views,reach,likes,comments,published_at,fetched_at",
                    )
                    .eq("project_id", project.id)
                    .eq("platform", platform)
                    .eq(key, receipt.provider_id)
                    .limit(2),
                  project.id,
                  2,
                )
              : [];
          return [
            accountCard(
              project,
              platform,
              bindings,
              await account,
              now.getTime(),
            ),
            latestMedia(
              project,
              platform,
              bindings,
              receipts,
              insights,
              now.getTime(),
            ),
          ];
        }),
      );
      const company: CompanyMetrics = {
        ...project,
        social: social.flat(),
        website: missing(
          "Webbtrafik",
          "Webbanalys",
          "not_connected",
          "Ingen verifierad webbtrafikkälla för projektet.",
        ),
      };
      if (
        project.id === FAMILY_SOCIAL_PROJECT_ID &&
        project.slug === "familje-stunden"
      ) {
        company.business = stripeCard(
          await rows(
            db
              .from("revenue_snapshots")
              .select(
                "project_id,snapshot_date,captured_at,currency,active_subscribers,trialing,mrr_sek,revenue_month_sek",
              )
              .eq("project_id", project.id)
              .order("snapshot_date", { ascending: false })
              .limit(30),
            project.id,
            30,
          ),
          project.id,
          now.getTime(),
        );
      }
      if (project.id === VIMELO_PROJECT_ID && project.slug === "vimelo") {
        company.business = {
          ...missing(
            "Säljstatistik",
            "VIMELO:s projektöversikt",
            "unavailable",
            "Lead- och säljgrafer finns i den befintliga projektvyn. Aktuella värden visas där när de kan verifieras. Inga extra säljfrågor görs här.",
          ),
          href: "/projects/vimelo",
          hrefLabel: "Öppna VIMELO:s säljöversikt ↗",
        };
      }
      if (
        project.id === HANDLARBORSEN_PROJECT_ID &&
        project.slug === HANDLARBORSEN_PROJECT_SLUG
      ) {
        const scope = { allowedProjectIds: ids };
        // Dashboard and project statistics reuse the same fixed server cache as the native traffic report.
        const [traffic, market] = await Promise.all([
          Promise.resolve(loadHandlarborsenTraffic(project, scope, {now})).catch(()=>null),
          marketplace(project, scope, { db, now }).catch(()=>null),
        ]);
        company.website = handlarborsenTrafficCard(traffic, now, project.slug);
        const report = market?.status === "ok" ? market.report : null,
          s = report?.latest;
        if (
          report?.state === "ok" &&
          s &&
          s.definitionId === "handlarborsen-production-v2" &&
          s.dataScope === "production_excluding_quarantined_test" &&
          time(s.observedAt, now.getTime())
        ) {
          company.business = {
            title: "Marknadsplats",
            source: "Handlarbörsens marknadsplatsrapport",
            state:
              s.completeness === "unavailable"
                ? "unavailable"
                : s.freshness === "stale" ||
                    report.collection?.latestAttemptFailed
                  ? "stale"
                  : "fresh",
            at: s.observedAt,
            metrics: s.metrics
              .filter((m) =>
                [
                  "companies_registered_total",
                  "vehicles_published_active",
                  "deals_completed_total",
                ].includes(m.key),
              )
              .map((m) => {
                const value = count(m.value);
                const points = report.history.series
                  .filter(
                    (h) =>
                      h.definitionId === s.definitionId &&
                      h.dataScope === s.dataScope &&
                      h.excludedTestOrganisations ===
                        s.excludedTestOrganisations &&
                      time(h.observedAt, now.getTime()) &&
                      day(h.snapshotDate),
                  )
                  .flatMap((h) => {
                    const v = count(
                      h.metrics.find((x) => x.key === m.key)?.value,
                    );
                    return v === null
                      ? []
                      : [{ date: h.snapshotDate, value: v }];
                  })
                  .sort((a, b) => a.date.localeCompare(b.date));
                return {
                  label:
                    m.key === "companies_registered_total"
                      ? "Registrerade organisationer"
                      : m.label,
                  value,
                  ...(value !== null &&
                  points.length >= 2 &&
                  new Set(points.map((p) => p.date)).size === points.length
                    ? { points }
                    : {}),
                };
              }),
            note:
              (s.completeness === "partial" ? "Ofullständig rapport. " : "") +
              "Definitionen exkluderar karantänmarkerade testorganisationer, inte bekräftat antal verkliga bilhandlare.",
          };
        } else
          company.business = missing(
            "Marknadsplats",
            "Handlarbörsens marknadsplatsrapport",
          );
      }
      return company;
    }),
  );
  // Re-check lifecycle/owner and binding generation after all privileged reads.
  const [final, latest] = await Promise.all([
    registry(db, userId),
    listActiveBindings(ids, db),
  ]);
  const finalScope = final?.filter(
    (p) => slug === undefined || p.slug === slug,
  );
  if (
    !finalScope ||
    finalScope.length !== companies.length ||
    companies.some(
      (p) =>
        !finalScope.some(
          (x) => x.id === p.id && x.slug === p.slug && x.name === p.name,
        ),
    )
  )
    return unavailable();
  const current =
    latest.ok && latest.bindings.every((b) => ids.includes(b.projectId))
      ? latest.bindings
      : null;
  return {
    state: "complete",
    companies: data.map((p) =>
      sameBindings(bindings, current, p.id)
        ? p
        : {
            ...p,
            social: PLATFORMS.map((platform) =>
              accountCard(p, platform, null, null, now.getTime()),
            ),
          },
    ),
  };
}
export async function loadCompanyMetrics(
  slug?: string,
): Promise<BusinessResult> {
  try {
    const session = await createClient(),
      { data, error } = await session.auth.getUser();
    if (error || !data.user) return unavailable();
    return await buildCompanyMetrics({
      db: createAdminClient(),
      userId: data.user.id,
      now: new Date(),
      slug,
    });
  } catch {
    return unavailable();
  }
}
