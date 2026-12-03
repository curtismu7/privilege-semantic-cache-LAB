import http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { fireEvent } from "@testing-library/react";
import { MODE_LINES } from "../App.jsx";
import { nav, screen, text, useLabHarness, waitFor, within } from "./util.jsx";

// A fake gateway on a loopback port, reached through the server's test-only argument (the real URL policy still refuses http and loopback).
const SENTINEL = "web-test-sentinel-5c2e8a91";
const fakes = [];
async function fake(handler) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => { seen.push({ url: req.url, body: JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") }); const o = handler(seen.length); res.writeHead(o.status ?? 200, o.headers ?? {}); res.end(o.body ?? ""); });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  fakes.push(server);
  return { url: `http://127.0.0.1:${server.address().port}`, seen };
}
const answer = (t, headers = {}) => ({ status: 200, headers: { "content-type": "application/json", "x-request-id": "req-9", ...headers }, body: JSON.stringify({ model: "fake-model", content: [{ type: "text", text: t }], usage: { input_tokens: 5, output_tokens: 3 } }) });
afterEach(async () => { while (fakes.length) { const s = fakes.pop(); s.closeAllConnections(); await new Promise((r) => s.close(r)); } });

const h = useLabHarness();
const realLab = async (gw, extra = {}) => h.mount({ env: { PSC_LLM_GATEWAY_URL: gw.url, PSC_LLM_VIRTUAL_KEY: SENTINEL }, gatewayTestOverride: { allowLoopbackHttp: true }, ...extra });

describe("Real mode: the Ask-through-the-gateway panel", () => {
  it("opens in Real when configured: the REAL modal says what Real shows and that the Mock engine stays simulated; the panel and the Mock-engine label are on the Cache page", async () => {
    const gw = await fake(() => answer("x"));
    await realLab(gw, { modal: true });
    const modal = screen.getByTestId("mode-modal");
    expect(modal).toHaveAttribute("data-mode", "real");
    expect(modal.textContent).toContain(MODE_LINES.real);
    expect(modal.textContent).toMatch(/UNVERIFIED on our tenant/);
    expect(modal.textContent).toMatch(/never calls a call a hit or a miss/);
    expect(text("mode")).toBe("Real");
    expect(screen.getByTestId("mode-real")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("mode-real")).toHaveAttribute("aria-disabled", "false");
    await screen.findByTestId("real-panel");
    expect(screen.getByTestId("mock-engine-note")).toHaveTextContent(/never call the gateway/);
    expect(screen.getByTestId("run")).toHaveTextContent("Run on the Mock engine");
    expect(JSON.stringify(h.lab.calls)).not.toContain(SENTINEL);
  });

  it("choosing Real sends real: the request that leaves the page is POST /api/real/ask; the result shows status, time, answer, usage and only the allowlisted headers; no HIT or MISS chip; the 'did not say' sentence", async () => {
    const gw = await fake((n) => answer(`Answer ${n}.`, { "x-secret-thing": "no" }));
    const user = await realLab(gw);
    await screen.findByTestId("real-panel");
    expect(screen.getByTestId("real-first").value).toMatch(/capital of Spain/);
    await user.click(screen.getByTestId("real-ask"));
    await screen.findByTestId("real-result");
    const asks = h.lab.calls.filter((c) => c.path === "/api/real/ask");
    expect(asks).toHaveLength(1);
    expect(asks[0].method).toBe("POST");
    expect(Object.keys(asks[0].body).sort()).toEqual(["first", "second"]);
    expect(gw.seen.map((s) => s.url)).toEqual(["/llm/anthropic/v1/messages", "/llm/anthropic/v1/messages"]);
    expect(text("real-call-1-status")).toBe("200");
    expect(text("real-call-1-latency")).toMatch(/^\d[\d,]* ms/);
    expect(text("real-call-1-text")).toBe("Answer 1.");
    expect(text("real-call-2-text")).toBe("Answer 2.");
    expect(text("real-call-1-usage")).toMatch(/input_tokens 5, output_tokens 3/);
    expect(text("real-call-1-headers")).toMatch(/x-request-id: req-9/);
    expect(text("real-call-1-headers")).not.toMatch(/x-secret-thing/);
    expect(text("real-delta")).toMatch(/^[+-]?[\d,]+ ms/);
    expect(text("real-identical")).toBe("no");
    expect(screen.getByTestId("real-said")).toHaveAttribute("data-said", "no");
    expect(text("real-did-not-say")).toMatch(/did not say whether this was served from cache. Latency and identical text are hints, not proof/);
    const region = screen.getByTestId("real-result");
    expect(within(region).queryByText(/^(HIT|MISS)$/)).toBeNull();
    expect(region.textContent).not.toMatch(/\b(HIT|MISS)\b/);
    await waitFor(() => expect(text("real-counters")).toMatch(/Calls this minute: 2 of 10\. Calls in the last 24 hours: 2 of 100/));
    expect(document.body.textContent).not.toContain(SENTINEL);
  });

  it("a cache header that says hit or miss is quoted verbatim as the gateway's own words, with the Ping-claim label, and still no label from the lab", async () => {
    const gw = await fake((n) => answer("Same.", { "x-fake-cache": n === 1 ? "MISS" : "HIT" }));
    const user = await realLab(gw);
    await screen.findByTestId("real-panel");
    await user.click(screen.getByTestId("real-ask"));
    await screen.findByTestId("real-result");
    const said = screen.getByTestId("real-said");
    expect(said).toHaveAttribute("data-said", "yes");
    expect(said.textContent).toMatch(/the response carried x-fake-cache: MISS/);
    expect(said.textContent).toMatch(/the response carried x-fake-cache: HIT/);
    expect(said.textContent).toMatch(/not a label from this lab/);
    expect(said.textContent).toMatch(/Ping claim, UNVERIFIED on our tenant/);
    expect(screen.queryByTestId("real-did-not-say")).toBeNull();
    expect(text("real-identical")).toBe("yes");
  });

  it("when only one call carries a cache header, the other call says in words that the gateway did not say", async () => {
    const gw = await fake((n) => answer("Same.", n === 1 ? { "x-fake-cache": "MISS" } : {}));
    const user = await realLab(gw);
    await screen.findByTestId("real-panel");
    await user.click(screen.getByTestId("real-ask"));
    await screen.findByTestId("real-result");
    expect(text("real-said-1")).toMatch(/the response carried x-fake-cache: MISS/);
    expect(text("real-said-2")).toBe("Call 2: the gateway did not say whether this was served from cache.");
  });

  it("in Real every Mock-engine card says so: the key, the scenario, the usage, the similarity view and the controls", async () => {
    const gw = await fake(() => answer("x"));
    const user = await realLab(gw);
    await screen.findByTestId("real-panel");
    await user.click(await screen.findByTestId("scenario-exact-repeat-hits"));
    await screen.findByTestId("scenario-usage");
    for (const id of ["verdict", "scenario-usage", "usage", "similarity-view", "controls"]) expect(screen.getByTestId(id).textContent, id).toMatch(/Mock engine/i);
    expect(screen.getByTestId("controls")).toHaveTextContent(/Mock engine: lab controls/);
  });

  it("a 401 shows the rejection in words, never the key, a banner that stays, Real still on, and the second prompt not sent", async () => {
    const gw = await fake(() => ({ status: 401, headers: { "content-type": "application/json" }, body: JSON.stringify({ error: { message: `bad key ${SENTINEL}` } }) }));
    const user = await realLab(gw);
    await screen.findByTestId("real-panel");
    await user.click(screen.getByTestId("real-ask"));
    const err = await screen.findByTestId("real-call-1-error");
    expect(err).toHaveAttribute("role", "alert");
    expect(err.textContent).toMatch(/gateway rejected the key \(HTTP 401\)/);
    expect(screen.getByTestId("real-call-2-notsent")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("real-key-rejected")).toHaveTextContent(/rejected the key \(HTTP 401\)/));
    expect(text("mode")).toBe("Real");
    expect(document.body.textContent).not.toContain(SENTINEL);
    expect(gw.seen).toHaveLength(1);
  });

  it("a long prompt is refused on the page before anything is sent, an empty one disables Ask, and a long answer is shown trimmed", async () => {
    const gw = await fake(() => answer("w".repeat(900)));
    const user = await realLab(gw);
    await screen.findByTestId("real-panel");
    fireEvent.change(screen.getByTestId("real-first"), { target: { value: "q".repeat(2001) } });
    expect(screen.getByTestId("real-too-long")).toHaveTextContent(/at most 2000 characters/);
    expect(screen.getByTestId("real-ask")).toBeDisabled();
    fireEvent.change(screen.getByTestId("real-first"), { target: { value: "" } });
    expect(screen.getByTestId("real-ask")).toBeDisabled();
    fireEvent.change(screen.getByTestId("real-first"), { target: { value: "A longer typed question\nwith a second line, and <b>markup</b>" } });
    await user.click(screen.getByTestId("real-ask"));
    await screen.findByTestId("real-result");
    expect(text("real-call-1-text")).toHaveLength(600);
    expect(screen.getByTestId("real-call-1")).toHaveTextContent(/the first 600 of 900 characters/);
    expect(screen.getByTestId("real-call-1-prompt").innerHTML).toMatch(/&lt;b&gt;markup&lt;\/b&gt;/);
    expect(gw.seen[0].body.messages[0].content).toMatch(/markup/);
  });

  it("switches both ways without a restart: Mock hides the panel and the labels and reloads the data; Real brings them back; the Mock engine runs in both", async () => {
    const gw = await fake(() => answer("x"));
    const user = await realLab(gw);
    await screen.findByTestId("real-panel");
    await user.click(screen.getByTestId("mode-mock"));
    await waitFor(() => expect(text("mode")).toBe("Mock"));
    expect(screen.queryByTestId("real-panel")).toBeNull();
    expect(screen.queryByTestId("mock-engine-note")).toBeNull();
    expect(await screen.findByTestId("run")).toHaveTextContent("Run on this key");
    expect(screen.getByTestId("mode-real")).toHaveAttribute("aria-disabled", "false");
    await user.click(screen.getByTestId("run"));
    await screen.findByTestId("verdict");
    await user.click(screen.getByTestId("mode-real"));
    await waitFor(() => expect(text("mode")).toBe("Real"));
    await screen.findByTestId("real-panel");
    await screen.findByTestId("run");
    const modeCalls = h.lab.calls.map((c, i) => [c, i]).filter(([c]) => c.path === "/api/mode");
    expect(modeCalls.map(([c]) => c.body)).toEqual([{ source: "mock" }, { source: "real" }]);
    for (const [, i] of modeCalls) expect(h.lab.calls.slice(i).some((c) => c.path === "/api/info"), "the data reloads after a switch").toBe(true);
    await user.click(screen.getByTestId("run"));
    await screen.findByTestId("verdict");
    expect(text("verdict")).toMatch(/Mock engine: your run on the live key/);
    expect(gw.seen).toHaveLength(0);
  });

  it("without the settings: Real is disabled with the plain reason that names them, there is no panel, and the Limits page says what Real shows, does not show and its caps", async () => {
    const user = await h.mount();
    expect(screen.getByTestId("mode-real")).toHaveAttribute("aria-disabled", "true");
    expect(text("real-reason")).toMatch(/needs PSC_LLM_GATEWAY_URL .* and PSC_LLM_VIRTUAL_KEY/);
    expect(screen.queryByTestId("real-panel")).toBeNull();
    await nav(user, "Limits (UNVERIFIED)");
    await screen.findByTestId("limits-real");
    expect(text("limits-real-reason")).toMatch(/needs PSC_LLM_GATEWAY_URL/);
    expect(text("limits-real-shows")).toMatch(/HTTP status/);
    expect(text("limits-real-not")).toMatch(/did not say whether this was served from cache|Whether a call was served from the gateway/);
    expect(text("limits-real-caps")).toMatch(/10 gateway calls per minute and 100 per rolling 24 hours/);
    expect(text("limits-real")).toMatch(/Ping claim, UNVERIFIED on our tenant/);
    expect(text("limits-real-observed")).toMatch(/2026-12-03.*not Ping's/);
    expect(text("limits-real-observed")).toMatch(/wrong answer/);
    expect(text("limits-real")).not.toMatch(/not known to us/);
  });

  it("in Real, no text beside the page says the lab is Mock only or that nothing leaves the machine", async () => {
    const gw = await fake(() => answer("x"));
    const user = await realLab(gw);
    await screen.findByTestId("real-panel");
    // Exactly one primary in Real: the Ask button. The Mock engine's Run and the key's Save are ordinary buttons.
    await screen.findByTestId("run");
    expect([...document.querySelectorAll("main button.primary")].map((b) => b.dataset.testid)).toEqual(["real-ask"]);
    for (const label of ["Semantic cache", "Diagram", "Stories and talk track", "Limits (UNVERIFIED)"]) {
      await nav(user, label);
      await waitFor(() => expect(screen.getByTestId("mode")).toBeInTheDocument());
      expect(document.querySelector("main").textContent, label).not.toMatch(/Mock only|nothing leaves this machine|Real mode is not built/i);
    }
  });
});
