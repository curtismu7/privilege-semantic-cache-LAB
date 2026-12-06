import { describe, expect, it, vi } from "vitest";
import { fireEvent } from "@testing-library/react";
import { MODE_LINES } from "../App.jsx";
import { validateConfig } from "../../../server/src/customer.js";
import { jsonResponse } from "./harness.js";
import aboutSource from "../about/AboutDialog.jsx?raw";
import { AIRLINE, RETIRED_AIRLINE_NAMES } from "../../../server/src/brand/airlineBrand.js";
import { nav, screen, text, useLabHarness, waitFor, within } from "./util.jsx";

const h = useLabHarness();
const PAGES = ["Semantic cache", "Diagram", "Stories and talk track", "Limits (UNVERIFIED)"];

describe("shell: mode modal, mode toggle, presenter, talk track, reset", () => {
  it("opens on the MOCK modal with the lab's own words (encoder not a real embedding model, UNVERIFIED), and no simulation banner is left on any page", async () => {
    const user = await h.mount({ modal: true });
    const modal = screen.getByTestId("mode-modal");
    expect(modal).toHaveAttribute("data-mode", "mock");
    expect(modal.textContent).toContain(MODE_LINES.mock);
    expect(modal.textContent).toMatch(/NOT a real embedding model/);
    expect(modal.textContent).toMatch(/UNVERIFIED/);
    expect(modal.textContent).toMatch(/2026-11-21 release notes/);
    await user.click(screen.getByTestId("mode-modal-ok"));
    for (const p of PAGES) {
      await nav(user, p);
      expect(screen.queryByTestId("banner"), p).toBeNull();
      expect(document.querySelector("main > p.banner"), p).toBeNull();
      expect(screen.queryByTestId("mode-modal"), p).toBeNull();
    }
  });

  it("shows the mode in the header and a Mock / Real toggle: Mock pressed, Real DISABLED with the plain reason from the server", async () => {
    const user = await h.mount();
    expect(text("mode")).toBe("Mock");
    expect(screen.getByTestId("mode-mock")).toHaveAttribute("aria-pressed", "true");
    const real = screen.getByTestId("mode-real");
    // The shared control locks Real with aria-disabled (it stays focusable so its reason can be read) and ignores the press.
    expect(real).toHaveAttribute("aria-disabled", "true");
    await user.click(real);
    expect(h.lab.calls.filter((c) => c.path === "/api/mode")).toEqual([]);
    expect(text("mode")).toBe("Mock");
    const info = await h.lab.json("/api/info");
    expect(real).toHaveAttribute("title", info.realReason);
    expect(text("real-reason")).toBe(info.realReason);
    expect(info.realReason).toMatch(/needs PSC_LLM_GATEWAY_URL/);
  });

  it("the server's 409 for Real is shown as the server worded it (a stale page that still asks)", async () => {
    // a page that was told Real is available (the server still refuses it)
    const user = await h.mount({ overrides: { "/api/info": async (_init, _u, go) => { const r = await go(); return jsonResponse(200, { ...(await r.json()), realAvailable: true }); } } });
    const real = screen.getByTestId("mode-real");
    expect(real).toHaveAttribute("aria-disabled", "false");
    await user.click(real);
    await waitFor(() => expect(screen.getByTestId("mode-error-banner")).toHaveTextContent(/needs PSC_LLM_GATEWAY_URL/));
    expect(text("mode")).toBe("Mock");
    const posts = h.lab.calls.filter((c) => c.path === "/api/mode" && c.method === "POST");
    expect(posts.map((c) => c.body)).toEqual([{ source: "real" }]);
  });

  it("pressing the Mock button that is already active changes nothing: no request, no reload, the last run stays", async () => {
    const user = await h.mount();
    await user.click(await screen.findByTestId("scenario-exact-repeat-hits"));
    await screen.findByTestId("verdict");
    const calls = h.lab.calls.length;
    await user.click(screen.getByTestId("mode-mock"));
    expect(h.lab.calls.length).toBe(calls);
    expect(h.lab.calls.some((c) => c.path === "/api/mode")).toBe(false);
    expect(screen.getByTestId("verdict")).toBeInTheDocument();
    expect(window.location.hash).toBe("#cache/exact-repeat-hits");
  });

  it("a vertical change and a mode switch leave only the page in the address, so the remount does not run the scenario again", async () => {
    const user = await h.mount();
    await user.click(await screen.findByTestId("scenario-exact-repeat-hits"));
    await screen.findByTestId("verdict");
    expect(window.location.hash).toBe("#cache/exact-repeat-hits");
    await user.selectOptions(screen.getByTestId("vertical-select"), "finance");
    expect(window.location.hash).toBe("#cache");
    await new Promise((r) => setTimeout(r, 400));
    const runs = h.lab.calls.filter((c) => c.path.startsWith("/api/scenario/")).length;
    expect(runs).toBe(1);
  });

  it("presenter mode on the Cache page shows the talk-track section of the scenario that is on screen", async () => {
    const user = await h.mount();
    await user.click(await screen.findByTestId("presenter"));
    expect(screen.getByTestId("presenter-say")).toHaveTextContent(/claims taken from the 2026-11-21 release notes/);
    await user.click(screen.getByTestId("presenter")); // leave presenter, run a scenario, come back
    await user.click(await screen.findByTestId("scenario-ttl-expiry-misses"));
    await screen.findByTestId("verdict");
    await user.click(screen.getByTestId("presenter"));
    expect(screen.getByTestId("presenter-say")).toHaveTextContent(/Run the fifth scenario/);
    expect(screen.getByTestId("presenter-say")).not.toHaveTextContent(/claims taken from the 2026-11-21 release notes/);
  });

  it("names a server that is down instead of a blank page, and offers a retry", async () => {
    await h.mount({ modal: true, overrides: { "/api/info": () => jsonResponse(502, { error: "bad_gateway", message: "The lab server did not answer." }) } }).catch(() => {});
    expect(await screen.findByTestId("load-error")).toHaveTextContent(/Could not load the lab/);
    expect(screen.getByTestId("retry")).toBeInTheDocument();
    expect(screen.queryByTestId("mode-modal")).toBeNull(); // the mode is not known (the load failed): no MOCK or REAL label is claimed
  });

  it("presenter mode on the Limits page also says the 2026-11-23 deck scope-limits section", async () => {
    const user = await h.mount({ page: "limits" });
    await user.click(await screen.findByTestId("presenter"));
    expect(screen.getByTestId("presenter-say")).toHaveTextContent(/2026-11-23 deck.*English text only/s);
  });

  it("presenter mode shows the talk-track line for the page; P toggles and Escape leaves", async () => {
    const user = await h.mount();
    await user.click(screen.getByTestId("presenter"));
    expect(screen.getByTestId("presenter-say")).toHaveTextContent(/claims taken from the 2026-11-21 release notes/);
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.getByTestId("presenter")).toHaveAttribute("aria-pressed", "false"));
    fireEvent.keyDown(window, { key: "p" });
    expect(screen.getByTestId("presenter")).toHaveAttribute("aria-pressed", "true");
    await nav(user, "Diagram");
    expect(screen.getByTestId("presenter-say")).toHaveTextContent(/Everything is simulated/);
  });

  it("the talk track dialog opens with every section, filled for the vertical", async () => {
    const user = await h.mount();
    await user.click(screen.getByTestId("talk-track-toggle"));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain(`The story is told for ${AIRLINE.name}, an invented example.`);
    expect(dialog.textContent).toMatch(/A paraphrase above the strictness is a hit, and the score is shown/);
    expect(dialog.textContent).not.toMatch(/\{\{/);
  });

  it("Reset clears the last run and says what it did", async () => {
    const user = await h.mount();
    await user.click(await screen.findByTestId("scenario-exact-repeat-hits"));
    await screen.findByTestId("verdict");
    expect(window.location.hash).toBe("#cache/exact-repeat-hits");
    await user.click(screen.getByTestId("reset"));
    await waitFor(() => expect(screen.getByTestId("reset-note")).toHaveTextContent(/Reset: the key is back/));
    await screen.findByTestId("result-empty");
    // the scenario is out of the address, so the page that remounts does not run it again
    expect(window.location.hash).toBe("#cache");
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByTestId("verdict")).toBeNull();
    expect(screen.getByText("No run yet")).toBeInTheDocument();
    expect(h.lab.calls.some((c) => c.path === "/api/reset" && c.method === "POST")).toBe(true);
  });

  it("the default Semantic cache page's intro names the shared airline; another vertical's intro names its own brand", async () => {
    const user = await h.mount();
    await waitFor(() => expect(text("head-intro")).toContain(`In this story the key serves the passenger-chat assistant at ${AIRLINE.name}.`));
    for (const retired of RETIRED_AIRLINE_NAMES) expect(text("head-intro")).not.toContain(retired);
    await user.selectOptions(screen.getByTestId("vertical-select"), "finance");
    await waitFor(() => expect(text("head-intro")).toMatch(/at Fabrikam Bank\./));
    expect(text("head-intro")).not.toContain(AIRLINE.name);
    await nav(user, "Diagram");
    expect(text("head-intro")).not.toMatch(/In this story/);
  });

  it("a customer's explicit airline brand override still reaches the rendered intro", async () => {
    await h.mount({ customer: validateConfig({ cast: { brand: "Acme Air" } }) });
    await waitFor(() => expect(text("head-intro")).toContain("In this story the key serves the passenger-chat assistant at Acme Air."));
  });

  it("every page has a first-level heading and the page's own intro line", async () => {
    const user = await h.mount();
    for (const p of PAGES) { await nav(user, p); expect(screen.getByTestId("head-intro").textContent.length, p).toBeGreaterThan(30); }
    expect(document.querySelectorAll("h1")).toHaveLength(1);
  });

  it("the first story load sends no vertical, so a customer.config vertical and its cast reach the page; a later pick sends it", async () => {
    const user = await h.mount({ customer: validateConfig({ vertical: "health", cast: { brand: "Acme Test Clinic" } }) });
    const first = h.lab.calls.filter((c) => c.path === "/api/story")[0];
    expect(first.search).toBe("");
    await nav(user, "Stories and talk track");
    expect(text("stories-for")).toContain("Acme Test Clinic");
    expect(screen.getByTestId("vertical-select")).toHaveValue("health");
    await user.selectOptions(screen.getByTestId("vertical-select"), "finance");
    await waitFor(() => expect(h.lab.calls.filter((c) => c.path === "/api/story").at(-1).search).toBe("?vertical=finance"));
  });

  it("P toggles the presenter only as a plain key: not with ctrl, meta or alt, not held down, not while typing or on a button", async () => {
    await h.mount();
    const on = () => screen.getByTestId("presenter").getAttribute("aria-pressed");
    expect(on()).toBe("false");
    fireEvent.keyDown(window, { key: "p", ctrlKey: true }); fireEvent.keyDown(window, { key: "p", metaKey: true }); fireEvent.keyDown(window, { key: "p", altKey: true });
    fireEvent.keyDown(window, { key: "p", repeat: true });
    expect(on()).toBe("false");
    fireEvent.keyDown(await screen.findByTestId("prompt"), { key: "p" });
    fireEvent.keyDown(screen.getByTestId("run"), { key: "p" });
    expect(on()).toBe("false");
    fireEvent.keyDown(document.body, { key: "p" });
    expect(on()).toBe("true");
  });

  it("a multi-paragraph talk-track section is one paragraph per blank line in the presenter, the stories and the dialog text", async () => {
    const user = await h.mount();
    await user.click(screen.getByTestId("presenter"));
    expect(within(screen.getByTestId("presenter-say")).getAllByText(/./, { selector: "p" }).length).toBeGreaterThan(1);
    await nav(user, "Stories and talk track");
    expect(screen.getByTestId("talk-general").querySelectorAll("p").length).toBeGreaterThan(4);
    expect(screen.getByTestId("story-say-S01").querySelectorAll("p").length).toBeGreaterThanOrEqual(1);
  });

  it("without window.crypto the workspace id is still random (the fallback fills the bytes in place) and valid", async () => {
    const { workspaceId, forgetWorkspace, SERVER_PATTERN } = await import("../workspace.js");
    const real = Object.getOwnPropertyDescriptor(window, "crypto");
    const rnd = vi.spyOn(Math, "random").mockReturnValue(0.5);
    try {
      Object.defineProperty(window, "crypto", { value: undefined, configurable: true });
      forgetWorkspace();
      const id = workspaceId();
      expect(id).toBe("w-8080808080808080");
      expect(id).toMatch(SERVER_PATTERN);
    } finally { rnd.mockRestore(); if (real) Object.defineProperty(window, "crypto", real); forgetWorkspace(); }
  });

  it("the workspace id the page sends is accepted by the server's own pattern", async () => {
    await h.mount();
    const { SERVER_PATTERN } = await import("../workspace.js");
    expect(h.lab.ws()).toMatch(SERVER_PATTERN);
    expect(SERVER_PATTERN.source).toBe("^[a-z0-9][a-z0-9-]{0,31}$");
    expect((await h.lab.json("/api/key")).config).toBeTruthy();
  });

  it("the version button opens THIS lab's own notes, never another lab's release notes", async () => {
    const user = await h.mount();
    await user.click(screen.getByTestId("version"));
    const about = await screen.findByTestId("about-text");
    expect(document.querySelector("[data-testid='release-notes']")).toBeNull();
    for (const text of [about.textContent, document.body.textContent]) {
      expect(text).not.toMatch(/Token Workbench/);
      expect(text).not.toMatch(/JWKS|introspection|FAPI/i);
    }
    expect(about).toHaveTextContent(/Mock engine is simulated/);
    expect(about).toHaveTextContent(/not a real embedding model/);
    expect(about).toHaveTextContent(/UNVERIFIED/);
    expect(about).toHaveTextContent(/needs PSC_LLM_GATEWAY_URL/);
    const info = await h.lab.json("/api/info");
    for (const claim of info.sourced) expect(about).toHaveTextContent(claim);
    await user.click(screen.getByTestId("about-limits-link"));
    await waitFor(() => expect(window.location.hash).toBe("#limits"));
    await screen.findByTestId("limits-sourced");
  });

  it("uses the shared header: one View menu for theme and text size, the tabs again in the phone sheet, and one primary action", async () => {
    const user = await h.mount();
    expect(screen.getByTestId("mode-seg")).toBeInTheDocument();
    expect(screen.queryByTestId("mode-toggle")).toBeNull();
    for (const id of ["theme-select", "font-select", "font-stepper"]) expect(screen.queryByTestId(id)).toBeNull();
    await user.click(screen.getByTestId("view-menu"));
    expect(screen.getByTestId("view-theme-dark")).toBeInTheDocument();
    await user.click(screen.getByTestId("menu-button"));
    expect(within(screen.getByTestId("menu-sheet")).getByRole("link", { name: "Limits (UNVERIFIED)" })).toBeInTheDocument();
    await screen.findByTestId("run");
    expect(document.querySelectorAll("main button.primary")).toHaveLength(1);
    expect(screen.getByTestId("key-save")).not.toHaveClass("primary");
  });

  it("the phone menu closes when a tab is picked", async () => {
    const user = await h.mount();
    await user.click(screen.getByTestId("menu-button"));
    await user.click(within(screen.getByTestId("menu-sheet")).getByRole("link", { name: "Limits (UNVERIFIED)" }));
    expect(screen.queryByTestId("menu-sheet")).toBeNull();
    expect(await screen.findByTestId("limits-real")).toBeInTheDocument();
  });

  it("claims no mode before the server has said one, and offers no Real", async () => {
    await h.mount({ overrides: { "/api/info": async () => jsonResponse(500, { message: "down" }) }, loaded: false });
    await screen.findByTestId("load-error");
    expect(screen.getByTestId("mode-mock")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("mode-real")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("mode-real")).toHaveAttribute("aria-disabled", "true");
  });

  it("calls the gateway by its product name in the About dialog", () => {
    expect(aboutSource).not.toMatch(/LLM gateway/i);
  });
});
