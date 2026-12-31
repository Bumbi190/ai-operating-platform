import { EventEmitter } from "node:events";
import { expect, test, vi } from "vitest";
import type { WebSocket as BrowserSocket } from "ws";
import { serveOwnerGeminiVoice } from "../atlas/voice-pilot/owner-gemini-stream";

const upstream = vi.hoisted(() => ({ socket: undefined as any }));
vi.mock("ws", async () => {
  const { EventEmitter } = await import("node:events");
  return { default: class extends EventEmitter {
    readyState = 1;
    bufferedAmount = 0;
    send = vi.fn();
    terminate = vi.fn();
    constructor() { super(); upstream.socket = this; }
  } };
});

async function captureSetup(model: "gemini-3.8-live" | "gemini-3.1-flash-live-preview", route: "system" | "trial" | "project" | "standard"="system") {
  const browser = Object.assign(new EventEmitter(), { readyState: 1, send: vi.fn(), close: vi.fn() });
  const stop = new AbortController();
  const promise = serveOwnerGeminiVoice(browser as unknown as BrowserSocket, "synthetic-test-key", route==="system"||route==="trial"?null:Date.now()+30000, stop.signal, {
    model, phone: route!=="standard", singleTrial: route==="system"||route==="trial",
    read: route==="project"?async()=>null:undefined,
    system: route==="system"?{
      memory: false, projects: async () => [{ name: "GainPilot", slug: "gainpilot" }],
      status: async () => ({ status: "test" }), recall: async () => null,
    }:undefined,
  });
  const socket = upstream.socket;
  socket.emit("open");
  try { return JSON.parse(socket.send.mock.calls[0][0]).setup; }
  finally { stop.abort(); await promise; }
}

test("Gemini 3.8 uses the supported Swedish language conditioning and explicitly stays in Swedish", async () => {
  const setup = await captureSetup("gemini-3.8-live");
  expect(setup.generationConfig.speechConfig).toMatchObject({
    languageCode: "sv",
    voiceConfig: { prebuiltVoiceConfig: { voiceName: "Charon" } },
  });
  expect(setup.systemInstruction.parts[0].text).toContain("Svara alltid på svenska");
  expect(setup.tools[0].functionDeclarations.map((x: any) => x.name)).toContain("open_view");
});

test("older model does not receive an unverified languageCode", async () => {
  const setup = await captureSetup("gemini-3.1-flash-live-preview");
  expect(setup.generationConfig.speechConfig).not.toHaveProperty("languageCode");
});

test("owner commands distinguish opening a project from reporting it, and do not invent permission denials", async () => {
  const setup = await captureSetup("gemini-3.8-live");
  const instruction = setup.systemInstruction.parts[0].text;
  expect(instruction).toContain('”visa GainPilot”');
  expect(instruction).toContain('open_view');
  expect(instruction).toContain('”hur går Familje-Stunden?”');
  expect(instruction).toContain('project_status');
  expect(instruction).toContain('unavailable betyder inte automatiskt att behörighet saknas');
});

const sharedSwedish="Svara alltid på svenska med naturligt svenskt uttal. Byt inte språk när du hör bakgrundsljud, främmande ord eller läser en engelsk källa; förklara på svenska."
for(const route of ["trial","project","standard","system"] as const){
 test(route+" has identical Swedish instruction for both models, without changing model or tool access",async()=>{
  for(const model of ["gemini-3.8-live","gemini-3.1-flash-live-preview"] as const){
   const setup=await captureSetup(model,route)
   expect(setup.model).toBe("models/"+model)
   expect(setup.systemInstruction.parts[0].text).toContain(sharedSwedish)
   expect(setup.generationConfig.speechConfig.languageCode).toBe(model==="gemini-3.8-live"?"sv":undefined)
   expect(!!setup.tools).toBe(route==="project"||route==="system")
  }
 })
}
