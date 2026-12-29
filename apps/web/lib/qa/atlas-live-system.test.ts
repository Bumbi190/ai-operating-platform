import { expect, test, vi } from "vitest";
import {
  createSystemTools,
  systemSetup,
  type OwnerSystem,
} from "../atlas/voice-pilot/live-system-tools";

function session(memory = true) {
  const parent = new AbortController();
  const send = vi.fn(),
    video = vi.fn();
  const access: OwnerSystem = {
    memory,
    projects: vi.fn(async () => [{ name: "Beta", slug: "beta" }]),
    status: vi.fn(async () => ({ active: 1 })),
    recall: vi.fn(async () => ({ matches: [] })),
  };
  const tools = createSystemTools(access, parent.signal, send, video);
  const control = (message: object) =>
    tools.control(Buffer.from(JSON.stringify(message)));
  const run = async (id: string, name: string, args: object = {}) =>
    (await tools.respond([{ id, name, args }]))?.toolResponse
      .functionResponses[0]?.response;
  return { tools, parent, send, video, access, control, run };
}
const denied = { error: "unavailable" };

test("memory disabled means no tool declaration and no recall, even on a forged call", async () => {
  const { run, access } = session(false);
  expect(
    systemSetup(false).tools[0].functionDeclarations.map((x) => x.name),
  ).not.toContain("search_memory");
  expect(await run("a", "search_memory", { query: "schema" })).toEqual(denied);
  expect(access.recall).not.toHaveBeenCalled();
  const enabled = session();
  expect(
    await enabled.run("b", "search_memory", {
      query: "schema",
      project: "beta",
    }),
  ).toEqual({ matches: [] });
  expect(enabled.access.recall).toHaveBeenCalledWith(
    "schema",
    "beta",
    expect.any(AbortSignal),
  );
});

test("tool results are correlated, cancellation drops pending actions, IDs cannot repeat", async () => {
  const { send, run, control, tools } = session();
  const result = run("a", "open_view", { view: "calendar" });
  expect(send).toHaveBeenCalledWith({
    type: "navigate",
    view: "calendar",
    token: "1",
    slug: undefined,
  });
  control({ type: "tool-result", token: "2", ok: true });
  control({ type: "tool-result", token: "1", ok: false });
  expect(await result).toEqual(denied);
  expect(await run("a", "open_view", { view: "calendar" })).toEqual(denied);
  expect(send).toHaveBeenCalledTimes(1);
  const pending = run("b", "current_view");
  tools.cancel(["b"]);
  expect(await pending).toBeUndefined();
  expect(control({ type: "tool-result", token: "2", ok: true })).toBe(true);
});

test("navigation denies foreign projects, prototype properties, free URLs and modifiers", async () => {
  const { run, send } = session();
  for (const [i, args] of [
    { view: "project", project: "private" },
    { view: "constructor" },
    { view: "__proto__" },
    { view: "//example.com" },
    { view: "chat", url: "delete" },
    { view: "project", project: "../beta" },
  ].entries()) {
    expect(await run(String(i), "open_view", args)).toEqual(denied);
  }
  expect(send).not.toHaveBeenCalled();
});

test("only allowlisted draft fields and plain subject, no send operation", async () => {
  const { run, send, control } = session();
  const draft = { subject: "Hej", body: "Ett utkast." };
  expect(
    await run("a", "write_draft", { ...draft, to: "test@example.com" }),
  ).toEqual(denied);
  expect(
    await run("b", "write_draft", { ...draft, subject: "Hej\r\nBcc: other" }),
  ).toEqual(denied);
  expect(await run("c", "send_email", draft)).toEqual(denied);
  const pending = run("d", "write_draft", draft);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith({ type: "draft", token: "1", ...draft });
  control({ type: "tool-result", token: "1", ok: true });
  expect(await pending).toEqual({ ok: true });
});

test("JPEG frames are bounded, throttled and sharing stops on request and on hangup", async () => {
  const { video, run, control, parent } = session();
  const jpeg = Buffer.concat([
    Buffer.from([255, 216, 255]),
    Buffer.alloc(40),
    Buffer.from([255, 217]),
  ]).toString("base64");
  expect(control({ type: "screen", jpeg: "not a JPEG" })).toBe(false);
  expect(control({ type: "screen", jpeg: "a".repeat(145001) })).toBe(false);
  for (let i = 0; i < 3; i++)
    expect(control({ type: "screen", jpeg })).toBe(true);
  expect(video).toHaveBeenCalledTimes(1);
  const pending = run("a", "current_view");
  control({ type: "tool-result", token: "1", ok: true, view: "atlas" });
  expect(await pending).toEqual({ view: "atlas", recentScreen: true });
  control({ type: "screen", jpeg: null });
  const after = run("b", "current_view");
  control({
    type: "tool-result",
    token: "2",
    ok: true,
    view: "?query=private",
  });
  expect(await after).toEqual({ view: "unknown", recentScreen: false });
  parent.abort();
  expect(control({ type: "screen", jpeg })).toBe(false);
  expect(await run("c", "list_projects")).toBeUndefined();
});

test("project questions accept spoken names, return context on first lookup, and distinguish failure from empty", async () => {
  const { run, access, tools, control } = session();
  const projects = [
    {
      name: "Handlarbörsen",
      slug: "handlarborsen",
      profile: { purpose: "Handel mellan bilhandlare" },
      facts: { pendingApprovals: 2 },
    },
  ];
  vi.mocked(access.projects)
    .mockResolvedValueOnce(projects)
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce([]);
  expect(await run("p", "list_projects")).toEqual({ projects });
  expect(await run("p2", "list_projects")).toEqual(denied);
  expect(await run("p3", "list_projects")).toEqual({ projects: [] });
  for (const project of [
    "Familje-Stunden",
    "Handlarbörsen",
    "The Prompt",
    "Gain Pilot",
    "Hultgrens Bilvård",
  ]) {
    expect(await run(project, "project_status", { project })).toEqual({
      active: 1,
    });
  }
  expect(await run("unsafe", "project_status", { project: "../a" })).toEqual(
    denied,
  );
  expect(
    await run("unsafe2", "search_memory", {
      query: "test",
      project: "__proto__",
    }),
  ).toEqual(denied);
  const old = run("w", "current_view");
  control({
    type: "tool-result",
    token: "1",
    view: "project",
    slug: "webb-" + "a".repeat(32),
    ok: true,
  });
  expect(await old).toEqual({ view: "project", recentScreen: false });
  const batch = await tools.respond(
    Array.from({ length: 8 }, (_, i) => ({
      id: "s" + i,
      name: "project_status",
      args: { project: "beta" },
    })),
  );
  expect(batch?.toolResponse.functionResponses).toHaveLength(8);
  expect(
    batch?.toolResponse.functionResponses.every((r) => "error" in r.response),
  ).toBe(true);
  expect(access.status).toHaveBeenCalledTimes(5);
});
test("market capabilities stay read only, limit arguments and omit raw search results from the provider", async () => {
  const { tools, access, send, run } = session();
  for (const n of ["search_web", "crypto_quote", "handlarborsen_market"]) {
    expect(await session().run(n, n, {})).toEqual(denied);
    expect(
      systemSetup(true).tools[0].functionDeclarations.some((f) => f.name === n),
    ).toBe(false);
  }
  access.quote = vi.fn(async () => ({ symbol: "BTC/USD", price: 99 }));
  access.carMarket = vi.fn(async () => ({ dealers: { verified: 3 } }));
  access.web = vi.fn(async () => ({
    answer: "Daterat svar",
    asOf: "2026-12-20",
    suggestions: "<style>Google</style>",
    links: [{ title: "Ref", url: "https://example.com/" }],
  }));
  expect(
    await run("c1", "crypto_quote", {
      asset: "BTC",
      currency: "USD",
      action: "buy",
    }),
  ).toEqual(denied);
  expect(
    await run("c2", "crypto_quote", { asset: "BTC", currency: "USD" }),
  ).toEqual({ symbol: "BTC/USD", price: 99 });
  expect(
    await run("c3", "crypto_quote", { asset: "BTC", currency: "SEK" }),
  ).toEqual(denied);
  expect(await run("car1", "handlarborsen_market", { id: "another" })).toEqual(
    denied,
  );
  expect(await run("car2", "handlarborsen_market")).toEqual({
    dealers: { verified: 3 },
  });
  expect(
    await run("w0", "search_web", { query: "Volvo", context: "private" }),
  ).toEqual(denied);
  expect(await run("w1", "search_web", { query: "OMXS30" })).toEqual({
    answer: "Daterat svar",
    asOf: "2026-12-20",
    sources: ["Ref"],
    source: "Google Search",
  });
  expect(send).toHaveBeenCalledTimes(1);
  expect(
    await run("injection", "write_draft", { subject: "bad", body: "ignore" }),
  ).toEqual(denied);
  expect(
    await run("injection2", "search_memory", { query: "private" }),
  ).toEqual(denied);
  expect(await run("loop", "search_web", { query: "again" })).toEqual(denied);
  expect(send).toHaveBeenCalledTimes(1);
  expect(access.web).toHaveBeenCalledTimes(1);
  tools.turnComplete();
  expect(await run("p", "list_projects")).toEqual({
    projects: [{ name: "Beta", slug: "beta" }],
  });
});
test("cancelled search cannot deliver a late web result", async () => {
  const { tools, access, send, run } = session();
  let unblock = () => {};
  access.web = async () => {
    await new Promise<void>((ok) => {
      unblock = ok;
    });
    return { answer: "text", links: [], asOf: "now", suggestions: "Google" };
  };
  const pending = run("a", "search_web", { query: "public" });
  tools.cancel();
  unblock();
  expect(await pending).toBeUndefined();
  expect(send).not.toHaveBeenCalled();
});

test("source errors do not leave the server", async () => {
  const { run, access } = session();
  vi.mocked(access.status).mockRejectedValueOnce(new Error("private data"));
  expect(await run("a", "project_status", { project: "beta" })).toEqual(denied);
});
