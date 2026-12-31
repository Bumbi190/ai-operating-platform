export const PLATFORMS = ["facebook", "instagram", "youtube"] as const;
export type Platform = (typeof PLATFORMS)[number];
export type State =
  | "fresh"
  | "stale"
  | "unavailable"
  | "not_connected"
  | "blocked";
export type Point = { date: string; value: number };
export type Metric = {
  label: string;
  value: number | null;
  unit?: "sek";
  points?: Point[];
};
export type SourceCard = {
  title: string;
  source: string;
  state: State;
  at: string | null;
  metrics: Metric[];
  note?: string;
  href?: string;
  hrefLabel?: string;
};
export type Company = { id: string; slug: string; name: string };
export type CompanyMetrics = Company & {
  social: SourceCard[];
  website: SourceCard;
  business?: SourceCard;
};
export type Row = Record<string, unknown>;
export type Binding = {
  projectId: string;
  platform: string;
  bindingId: string;
  externalAccountId: string;
  boundAt: string;
  verifiedAt: string;
  blockedAt: string | null;
};
export const DAY = 86400000;
export function time(v: unknown, now: number) {
  if (
    typeof v !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(v)
  )
    return null;
  if (!day(v.slice(0, 10))) return null;
  const n = Date.parse(v);
  return Number.isFinite(n) && n <= now ? new Date(n).toISOString() : null;
}
export function day(v: unknown) {
  return typeof v === "string" &&
    /^\d{4}-\d\d-\d\d$/.test(v) &&
    Number.isFinite(Date.parse(v)) &&
    new Date(v).toISOString().slice(0, 10) === v
    ? v
    : null;
}
export const count = (n: unknown): number | null =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null;
function rawCount(stored: unknown, raw: unknown) {
  const v = count(stored);
  return v !== null &&
    typeof raw === "string" &&
    /^(0|[1-9][0-9]*)$/.test(raw) &&
    String(v) === raw
    ? v
    : null;
}
// Stripe's existing revenue columns are numeric(12,2). Accept canonical JSON decimal transport only for monetary fields; never coerce counters.
export const money = (input: unknown): number | null => {
  if (
    typeof input !== "number" &&
    (typeof input !== "string" ||
      !/^-?(?:0|[1-9][0-9]{0,9})(?:\.[0-9]{1,2})?$/.test(input) ||
      /^-0(?:\.0{1,2})?$/.test(input))
  )
    return null;
  const n = typeof input === "number" ? input : Number(input);
  return Number.isFinite(n) && Math.abs(n) < 10_000_000_000 ? n : null;
};
export const freshness = (at: string, now: number): State =>
  now - Date.parse(at) > 26 * 3600000 ? "stale" : "fresh";
export const labelOf = (p: Platform) =>
  ({ facebook: "Facebook", instagram: "Instagram", youtube: "YouTube" })[p];
export function missing(
  title: string,
  source: string,
  state: State = "unavailable",
  note?: string,
): SourceCard {
  return { title, source, state, at: null, metrics: [], note };
}
function matches(r: Row, b: Binding, now: number) {
  const at = time(r.captured_at, now),
    d = day(r.snapshot_date),
    bound = time(b.boundAt, now),
    verified = time(b.verifiedAt, now);
  if (
    r.project_id !== b.projectId ||
    r.platform !== b.platform ||
    !at ||
    !d ||
    d !== at.slice(0, 10) ||
    !bound ||
    !verified ||
    at < bound
  )
    return false;
  // Existing social-identity attestation uses Instagram professional user_id for /me; the extra id may be scoped differently. Facebook-login snapshots only return the business id.
  const identity =
    b.platform === "youtube"
      ? r.channel_identity
      : b.platform === "instagram"
        ? (r.user_identity ?? r.identity)
        : r.identity;
  return identity === b.externalAccountId;
}
function uniqueDays(rows: Row[]) {
  const keys = rows.map((r) => r.snapshot_date);
  return new Set(keys).size === keys.length;
}
export function accountCard(
  project: Company,
  p: Platform,
  bindings: Binding[] | null,
  rows: Row[] | null,
  now: number,
): SourceCard {
  const title = labelOf(p),
    source = "Kontosnapshot · " + title;
  if (!bindings) return missing(title, source);
  const matchesBinding = bindings.filter(
    (b) => b.projectId === project.id && b.platform === p,
  );
  if (!matchesBinding.length)
    return missing(
      title,
      source,
      "not_connected",
      "Ingen verifierad kontobindning.",
    );
  if (matchesBinding.length !== 1) return missing(title, source);
  const b = matchesBinding[0];
  if (b.blockedAt !== null)
    return missing(
      title,
      source,
      "blocked",
      "Kontobindningen är spärrad. Äldre mätvärden visas inte.",
    );
  if (!rows) return missing(title, source);
  const selected = rows
    .filter((r) => r.project_id === project.id && r.platform === p)
    .sort((a, b) =>
      String(b.snapshot_date).localeCompare(String(a.snapshot_date)),
    );
  const latest = selected[0];
  if (!latest || !uniqueDays(selected) || !matches(latest, b, now))
    return missing(
      title,
      source,
      "unavailable",
      "Ingen aktuell snapshot med verifierad kontoidentitet.",
    );
  const at = time(latest.captured_at, now)!;
  const metric = (
    label: string,
    read: (r: Row) => number | null,
    history = true,
  ): Metric => {
    const value = read(latest),
      points = history
        ? selected
            .filter((r) => matches(r, b, now))
            .flatMap((r) => {
              const d = day(r.snapshot_date),
                v = read(r);
              return d && v !== null ? [{ date: d, value: v }] : [];
            })
            .reverse()
        : [];
    return {
      label,
      value,
      ...(value !== null && points.length >= 2 ? { points } : {}),
    };
  };
  const metrics =
    p === "facebook"
      ? [
          metric("Sidföljare", (r) => rawCount(r.followers, r.fb_followers)),
          metric("Sidgillningar (äldre mått)", (r) =>
            r.fb_followers == null ? rawCount(r.followers, r.fb_likes) : null,
          ),
        ]
      : p === "youtube"
        ? [
            metric("Prenumeranter", (r) =>
              r.yt_hidden === "true"
                ? null
                : rawCount(r.followers, r.yt_followers),
            ),
            metric("Videor på kanalen", (r) =>
              rawCount(r.media_count, r.yt_media_count),
            ),
            metric("Kumulativa kanalvisningar", (r) =>
              rawCount(r.reach, r.yt_views),
            ),
          ]
        : [
            metric("Följare", (r) => rawCount(r.followers, r.ig_followers)),
            metric("Inlägg på kontot", (r) =>
              rawCount(r.media_count, r.ig_media_count),
            ),
            metric("Kontoräckvidd (underlag saknas)", () => null, false),
            metric("Profilvisningar (underlag saknas)", () => null, false),
          ];
  return {
    title,
    source,
    state: metrics.some((m) => m.value !== null)
      ? freshness(at, now)
      : "unavailable",
    at,
    metrics,
    note: "Mätvärden per konto; inte summerade med andra plattformar. Grafen visar bara verifierade observationer.",
  };
}
export function latestMedia(
  project: Company,
  p: Platform,
  bindings: Binding[] | null,
  receipts: Row[] | null,
  rows: Row[] | null,
  now: number,
): SourceCard {
  const title = labelOf(p) + " · senaste verifierade inlägg",
    source = "Publiceringskvitto + media_insights";
  if (!bindings) return missing(title, source);
  const list = bindings.filter(
    (b) => b.projectId === project.id && b.platform === p,
  );
  if (list.length !== 1)
    return missing(
      title,
      source,
      list.length ? "unavailable" : "not_connected",
    );
  const b = list[0];
  if (b.blockedAt !== null) return missing(title, source, "blocked");
  if (!receipts || !rows) return missing(title, source);
  const bound = time(b.boundAt, now);
  if (!bound || !time(b.verifiedAt, now)) return missing(title, source);
  const ids = receipts
    .filter(
      (r) =>
        r.project_id === project.id &&
        r.binding_id === b.bindingId &&
        r.account_id === b.externalAccountId &&
        r.channel === p &&
        r.state === "published" &&
        typeof r.provider_id === "string" &&
        r.provider_id &&
        (time(r.updated_at, now) ?? "") >= bound,
    )
    .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  const selected = ids[0];
  if (!selected)
    return missing(
      title,
      source,
      "unavailable",
      "Inget oberoende publiceringskvitto för nuvarande kontobindning.",
    );
  const key =
    p === "facebook"
      ? "facebook_post_id"
      : p === "instagram"
        ? "instagram_media_id"
        : "youtube_video_id";
  const candidates = rows.filter(
    (r) =>
      r.project_id === project.id &&
      r.platform === p &&
      r[key] === selected.provider_id,
  );
  if (candidates.length !== 1)
    return missing(
      title,
      source,
      "unavailable",
      "Insikter saknas eller kan inte entydigt knytas till kvittot.",
    );
  const r = candidates[0],
    at = time(r.fetched_at, now),
    pub = time(r.published_at, now);
  if (!at || !pub || at < pub || at < bound || pub < bound)
    return missing(title, source);
  const metrics: Metric[] =
    p === "youtube"
      ? [
          {
            label: "Visningar",
            value: count(r.views) === 0 ? null : count(r.views),
          }, // legacy collector substitutes missing with zero
        ]
      : [
          { label: "Visningar", value: count(r.views) },
          { label: "Räckvidd", value: count(r.reach) },
          { label: "Gilla-markeringar", value: count(r.likes) },
          { label: "Kommentarer", value: count(r.comments) },
        ];
  return {
    title,
    source,
    state: metrics.some((m) => m.value !== null)
      ? freshness(at, now)
      : "unavailable",
    at,
    metrics,
    note: "Senast uppdaterade verifierade publiceringskvitto, inte ett konto- eller periodtotal.",
  };
}
export function stripeCard(
  rows: Row[] | null,
  id: string,
  now: number,
): SourceCard {
  const title = "Prenumerationer",
    source = "Stripe · revenue_snapshots";
  const selected = rows
    ?.filter((r) => r.project_id === id)
    .sort((a, b) =>
      String(b.snapshot_date).localeCompare(String(a.snapshot_date)),
    );
  const latest = selected?.[0];
  const valid = (r: Row) => {
    const at = time(r.captured_at, now),
      d = day(r.snapshot_date);
    return at && d === at.slice(0, 10) && r.currency === "sek" ? at : null;
  };
  const at = latest && valid(latest);
  if (!latest || !at || !selected || !uniqueDays(selected))
    return missing(title, source);
  const metric = (
    label: string,
    key: string,
    unit?: "sek",
    graph = true,
  ): Metric => {
    const read = unit ? money : count,
      value = read(latest[key]),
      points = selected
        .filter(valid)
        .flatMap((r) => {
          const d = day(r.snapshot_date),
            v = read(r[key]);
          return d && v !== null ? [{ date: d, value: v }] : [];
        })
        .reverse();
    return {
      label,
      value,
      unit,
      ...(graph && value !== null && points.length >= 2 ? { points } : {}),
    };
  };
  const metrics = [
    metric("Aktiva prenumerationer", "active_subscribers"),
    metric("Provperioder", "trialing"),
    metric("MRR", "mrr_sek", "sek"),
    metric("Intäkt denna månad", "revenue_month_sek", "sek", false),
  ];
  return {
    title,
    source,
    at,
    state: metrics.some((m) => m.value !== null)
      ? freshness(at, now)
      : "unavailable",
    metrics,
    note: "Senaste insamlade Stripe-värden; MRR är inte utbetalda pengar.",
  };
}
