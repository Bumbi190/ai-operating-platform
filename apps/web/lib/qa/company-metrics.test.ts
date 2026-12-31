import { describe, it, expect } from "vitest";
import {
  accountCard,
  latestMedia,
  stripeCard,
} from "../overview/company-metrics";
const project = { id: "a", slug: "project", name: "Project" },
  now = Date.parse("2026-12-31T12:00:00Z");
const binding = {
  projectId: "a",
  platform: "instagram",
  bindingId: "b",
  externalAccountId: "123",
  boundAt: "2026-12-20T00:00:00Z",
  verifiedAt: "2026-12-20T00:00:00Z",
  blockedAt: null,
};
const row = {
  project_id: "a",
  platform: "instagram",
  snapshot_date: "2026-12-31",
  captured_at: "2026-12-31T07:00:00Z",
  user_identity: "123",
  identity: null,
  followers: 0,
  ig_followers: "0",
  media_count: 4,
  ig_media_count: "4",
  reach: null,
  profile_views: 2,
};
describe("verified metrics", () => {
  it("shows measured zero and null independently, with history only observed points", () => {
    const past = {
      ...row,
      snapshot_date: "2026-12-29",
      captured_at: "2026-12-29T07:00:00Z",
      followers: 12,
      ig_followers: "12",
    };
    const bad = {
      ...past,
      snapshot_date: "2026-12-30",
      captured_at: "2026-12-30T07:00:00Z",
      user_identity: "wrong",
    };
    const c = accountCard(
      project,
      "instagram",
      [binding],
      [past, bad, row],
      now,
    );
    expect(c.state).toBe("fresh");
    expect(c.metrics[0]).toMatchObject({
      value: 0,
      points: [
        { date: "2026-12-29", value: 12 },
        { date: "2026-12-31", value: 0 },
      ],
    });
    expect(c.metrics[2].value).toBeNull();
  });
  it("fails closed on a mismatched latest, duplicate date, pre-binding and future rows", () => {
    for (const rows of [
      [
        { ...row, user_identity: "other" },
        {
          ...row,
          snapshot_date: "2026-12-30",
          captured_at: "2026-12-30T07:00:00Z",
        },
      ],
      [row, row],
      [
        {
          ...row,
          snapshot_date: "2026-12-19",
          captured_at: "2026-12-19T07:00:00Z",
        },
      ],
      [{ ...row, captured_at: "2026-12-31T20:00:00Z" }],
      [{ ...row, user_identity: "other", identity: "123" }],
    ]) {
      expect(
        accountCard(project, "instagram", [binding], rows, now).metrics,
      ).toEqual([]);
    }
  });
  it("uses canonical professional user_id from Instagram Login rather than an extra scoped id", () => {
    const c = accountCard(
      project,
      "instagram",
      [binding],
      [{ ...row, identity: "appScopedOther", reach: 55, profile_views: 10 }],
      now,
    );
    expect(c.metrics[0].value).toBe(0);
    expect(c.metrics[2].value).toBeNull();
    expect(c.metrics[3].value).toBeNull();
  });
  it("distinguishes blocked, disconnected, unavailable and stale", () => {
    expect(
      accountCard(
        project,
        "instagram",
        [{ ...binding, blockedAt: "2026-12-31T08:00:00Z" }],
        [row],
        now,
      ).state,
    ).toBe("blocked");
    expect(accountCard(project, "instagram", [], [row], now).state).toBe(
      "not_connected",
    );
    expect(accountCard(project, "instagram", null, [row], now).state).toBe(
      "unavailable",
    );
    expect(
      accountCard(
        project,
        "instagram",
        [binding],
        [
          {
            ...row,
            snapshot_date: "2026-12-29",
            captured_at: "2026-12-29T07:00:00Z",
          },
        ],
        now,
      ).state,
    ).toBe("stale");
  });
  it("labels YouTube viewCount as cumulative channel views; excludes wrong channel", () => {
    const yt = { ...binding, platform: "youtube" },
      y = {
        ...row,
        platform: "youtube",
        channel_identity: "123",
        reach: 55,
        yt_views: "55",
      };
    expect(
      accountCard(project, "youtube", [yt], [y], now).metrics.find(
        (m) => m.label === "Kumulativa kanalvisningar",
      )?.value,
    ).toBe(55);
    expect(
      accountCard(
        project,
        "youtube",
        [yt],
        [{ ...y, channel_identity: "other" }],
        now,
      ).metrics,
    ).toEqual([]);
  });
  it("rejects a fabricated zero from malformed raw values and hides YouTube subscriber data when flagged", () => {
    const c = accountCard(
      project,
      "instagram",
      [binding],
      [{ ...row, ig_followers: "", followers: 0 }],
      now,
    );
    expect(c.metrics[0].value).toBeNull();
    const y = accountCard(
      project,
      "youtube",
      [{ ...binding, platform: "youtube" }],
      [
        {
          ...row,
          platform: "youtube",
          channel_identity: "123",
          yt_followers: "0",
          yt_hidden: "true",
        },
      ],
      now,
    );
    expect(y.metrics[0].value).toBeNull();
  });
  it("keeps Facebook fallback page likes distinct from followers", () => {
    const fb = { ...binding, platform: "facebook" },
      f = {
        ...row,
        platform: "facebook",
        identity: "123",
        fb_likes: "10",
        followers: 10,
      };
    expect(
      accountCard(project, "facebook", [fb], [f], now).metrics.map(
        (m) => m.value,
      ),
    ).toEqual([null, 10]);
  });
  it("only publishes media metrics with the current independent receipt and matching post identity", () => {
    const receipt = {
      project_id: "a",
      binding_id: "b",
      account_id: "123",
      channel: "instagram",
      state: "published",
      provider_id: "post",
      updated_at: "2026-12-30T12:00:00Z",
    };
    const insight = {
      project_id: "a",
      platform: "instagram",
      instagram_media_id: "post",
      fetched_at: "2026-12-31T08:00:00Z",
      published_at: "2026-12-30T12:00:00Z",
      views: 0,
      reach: 3,
    };
    expect(
      latestMedia(project, "instagram", [binding], [receipt], [insight], now)
        .metrics[0].value,
    ).toBe(0);
    for (const r of [
      { ...receipt, binding_id: "previous" },
      { ...receipt, account_id: "wrong" },
      { ...receipt, project_id: "other" },
    ])
      expect(
        latestMedia(project, "instagram", [binding], [r], [insight], now)
          .metrics,
      ).toEqual([]);
    expect(
      latestMedia(
        project,
        "instagram",
        [binding],
        [receipt],
        [{ ...insight, instagram_media_id: "other" }],
        now,
      ).metrics,
    ).toEqual([]);
  });
  it("Stripe is exact project and SEK only; missing data is not zero", () => {
    const sr = {
      project_id: "a",
      snapshot_date: "2026-12-31",
      captured_at: "2026-12-31T08:00:00Z",
      currency: "sek",
      active_subscribers: 0,
      mrr_sek: 200,
    };
    expect(stripeCard([sr], "a", now).metrics.map((m) => m.value)).toEqual([
      0,
      null,
      200,
      null,
    ]);
    expect(stripeCard([{ ...sr, currency: "usd" }], "a", now).metrics).toEqual(
      [],
    );
    expect(stripeCard([sr], "wrong", now).metrics).toEqual([]);
  });
});

describe("Stripe decimal transport", () => {
  const sr = {
    project_id: "a",
    snapshot_date: "2026-12-31",
    captured_at: "2026-12-31T08:00:00Z",
    currency: "sek",
    active_subscribers: "6",
    trialing: 2,
    mrr_sek: "354.00",
    revenue_month_sek: 354,
  };
  it("accepts canonical numeric(12,2) decimal strings for money only", () => {
    const earlier = {
      ...sr,
      snapshot_date: "2026-12-30",
      captured_at: "2026-12-30T08:00:00Z",
      mrr_sek: 295.1,
    };
    const card = stripeCard([earlier, sr], "a", now);
    expect(card.metrics.map((m) => m.value)).toEqual([null, 2, 354, 354]);
    expect(card.metrics[2].points).toEqual([
      { date: "2026-12-30", value: 295.1 },
      { date: "2026-12-31", value: 354 },
    ]);
    expect(
      stripeCard(
        [{ ...sr, mrr_sek: "0.00", revenue_month_sek: "-12.50" }],
        "a",
        now,
      ).metrics.map((m) => m.value),
    ).toEqual([null, 2, 0, -12.5]);
  });
  it("does not coerce non-canonical, out-of-range or malformed values", () => {
    for (const v of [
      "",
      " ",
      "NaN",
      "Infinity",
      "1e3",
      "0x20",
      "+10",
      "001",
      "1,5",
      "10.001",
      "1.",
      "-0.00",
      "10000000000.00",
      null,
      true,
      {},
      Infinity,
    ]) {
      const card = stripeCard([{ ...sr, mrr_sek: v }], "a", now);
      expect(card.metrics[2].value).toBeNull();
    }
  });
});
