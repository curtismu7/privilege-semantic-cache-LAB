import { describe, expect, it } from "vitest";
import { screen, useLabHarness, waitFor } from "./util.jsx";

// The header's Shelf link (owner, 2026-12-03): TopMenu's shelf prop asks this lab's GET /api/shelf, which answers from SHELF_URL.
// The final-UI conversion (#13) dropped it without any test noticing.
const h = useLabHarness();

describe("Shelf link", () => {
  it("shows in the header and opens the Demo Shelf from SHELF_URL", async () => {
    await h.mount({ env: { SHELF_URL: "https://shelf.example:8443/demo-shelf/" } });
    const link = await screen.findByTestId("shelf-link");
    expect(link).toHaveAttribute("href", "https://shelf.example:8443/demo-shelf");
    expect(link).toHaveAttribute("target", "_blank");
    expect(h.lab.calls.filter((c) => c.path === "/api/shelf")).toHaveLength(1);
  });

  it("without SHELF_URL there is no link, never a broken one", async () => {
    await h.mount({ env: {} });
    await waitFor(() => expect(h.lab.calls.some((c) => c.path === "/api/shelf")).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("shelf-link")).toBeNull();
  });
});
