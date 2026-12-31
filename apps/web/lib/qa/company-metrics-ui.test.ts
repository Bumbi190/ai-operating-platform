import { describe, it, expect } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CompanyMetricsPanel } from "@/components/platform/overview/CompanyMetricsPanel";
import { OverviewDashboard } from "@/components/platform/overview/OverviewDashboard";
import { ProjectStatistics } from "@/components/platform/overview/ProjectStatistics";
import { overviewFixture } from "../../e2e/atlas-overview-messenger-model";
import type { BusinessResult } from "@/lib/overview/company-metrics-reader";
(globalThis as any).React = React;
const source = {
  title: "Facebook",
  source: "Kontosnapshot",
  state: "fresh" as const,
  at: "2026-12-31T08:00:00Z",
  metrics: [
    {
      label: "Sidföljare",
      value: 0,
      points: [
        { date: "2026-12-29", value: 4 },
        { date: "2026-12-31", value: 0 },
      ],
    },
    { label: "Räckvidd", value: null },
  ],
};
const fixture: BusinessResult = {
  state: "complete",
  companies: [
    {
      id: "p",
      slug: "test-project",
      name: "Testverksamhet",
      social: [source],
      website: {
        title: "Webbtrafik",
        source: "PostHog",
        state: "not_connected",
        at: null,
        metrics: [],
      },
    },
  ],
};
describe("company metrics visual entry points", () => {
  it("renders actual dashboard and distinguishes data from missing in source cards", () => {
    const html = renderToStaticMarkup(
      React.createElement(OverviewDashboard, {
        model: overviewFixture(),
        business: React.createElement(CompanyMetricsPanel, { result: fixture }),
      }),
    );
    expect(html).toContain("Testverksamhet");
    expect(html).toContain("Ej ansluten");
    expect(html).toContain("LinkedIn, TikTok");
    expect(html).toContain("Sidföljare");
    expect(html).toContain("2026-12-29");
    expect(html).not.toContain("2026-12-30");
    expect(html).toContain("—");
    expect(html).toContain(">0</dd>");
    expect(html).toContain("/projects/test-project/statistics");
  });
  it("renders same business source panel in project statistics route UI", () => {
    const stats = {
      name: "Testverksamhet",
      slug: "test-project",
      dates: ["2026-12-31"],
      period: 7,
      costs: null,
      running: null,
      agents: null,
    } as const;
    const html = renderToStaticMarkup(
      React.createElement(ProjectStatistics, {
        stats: stats as any,
        business: React.createElement(CompanyMetricsPanel, {
          result: fixture,
          single: true,
        }),
      }),
    );
    expect(html).toContain("Verksamhetsstatistik");
    expect(html).toContain("Kontosnapshot");
    expect(html).toContain("Senaste insamlade");
  });
  it("renders a source-specific link instead of pretending VIMELO has new central metrics", () => {
    const result: BusinessResult = {
      ...fixture,
      companies: [
        {
          ...fixture.companies[0],
          name: "VIMELO",
          business: {
            title: "Säljstatistik",
            source: "VIMELO",
            state: "unavailable",
            at: null,
            metrics: [],
            href: "/projects/vimelo",
            hrefLabel: "Öppna VIMELO:s säljöversikt ↗",
          },
        },
      ],
    };
    const html = renderToStaticMarkup(
      React.createElement(CompanyMetricsPanel, { result, single: true }),
    );
    expect(html).toContain('href="/projects/vimelo"');
    expect(html).toContain("Öppna VIMELO:s säljöversikt");
  });
  it("shows no fabricated card for failed source registry", () => {
    const html = renderToStaticMarkup(
      React.createElement(CompanyMetricsPanel, {
        result: { state: "unavailable", companies: [] },
      }),
    );
    expect(html).toContain("kunde inte verifieras");
    expect(html).not.toContain(">0</dd>");
  });
});
