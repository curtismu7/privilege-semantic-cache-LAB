# Final UI conversion: privilege-semantic-cache-LAB

Date: 2026-12-03   Standard: `AI-DEMO-Standalone/docs/specs/2026-11-29-final-ui-standard.md` @ `fb333137372702654011ee57968d940eff2fac78`
Classification: agent run **none** (no agent) · business story **yes** · Story **no** · take/e2e **no**
State at the end: **NOT COMPLETE: parked items below**

- [x] **2 Palette and shared packages**: top-menu, mode-modal, floating-dialog, diagram-kit, gateway-trace, run-observability, json and standalone-ui.css copied byte for byte and re-pinned. One exception: `web/src/diagram-kit/diagramKit.test.js` keeps its earlier pinned revision, because the current one imports `agent-run`, which this lab does not have. The optional log readers of run-observability are not vendored (the lab reads no logs).
- [x] **3 Header**: shared TopMenu with the tabs in its nav slot and in the phone sheet; the lab's own ModeToggle removed; one View menu. One row at 1600 and 1280 (53px), 900 (62px) and 375 (57px); a long name clamps to two lines. When the bar is narrower than 1600px the tabs read Cache, Diagram, Stories, Limits (full names kept for assistive technology). From 600 to 899px the tabs take a second row and the bar wraps rather than scroll sideways (about 93 to 125px tall, three rows at some widths and text sizes); with Large text it can also wrap between 900 and about 1280px. The phone menu closes when a tab is picked.
- [x] **4 Mode modal**: shared ModeModal; lines unchanged in meaning. Real is offered only with its settings; the Real path is tested against a fake gateway on loopback (`server/test/real.test.js`, `web/src/test/real.test.jsx`).
- [x] **5 Agent run**: N/A, no agent.
- [x] **6 Story**: N/A, no Story mode.
- [x] **7 Ping names**: "LLM gateway" is now "AI Gateway" in page text, run observability, README, talk track, safety note and content pack. The diagram's two box labels are parked.
- [x] **8 Airline default**: `airlines`, AirGuard Airlines on a fresh run (unchanged).
- [x] **9 Take and e2e**: N/A, none.
- [x] **10 Docs**: README, CLAUDE.md, content pack, shelf entry text.
- [x] **Look rules**: one primary button per view (Save the key is no longer primary; in Real the Ask button is the only one), selection neutral, no lab side stripes, 13px floor in lab CSS, no uppercase or tracked card labels, in lab-owned CSS red fills only the primary button (the 3px brand rule under the header stays, standard §5; one shared exception is parked).

- [x] **11 Verification**: server 206, web 217, scripts 37; build, doctor, content pack, `check-ui-standard.sh` and pins pass; `check-css.sh` and `check-ui-patterns` as under Expected notices. Every vendored file matches the shared copy byte for byte, except the declared test.
- [x] **Browser**: isolated Mock server; 1600, 1280, 900 and 375 wide in light and dark; header measured at 16 widths from 375 to 1600 at Small, Medium and Large text with no sideways scroll or off-screen control; axe: no serious or critical finding with menus closed.
- [x] **Independent review**: one separate reviewer on head `3f3b45f`; its must-fix findings (tablet side scroll, phone menu staying open, a missed product name, overclaims here) are fixed after that head.

## Parked

1. **Diagram box labels** "Gateway" and "Gateway returns the answer" (and the group and edge text): `server/diagrams/semantic-cache.json` is a byte copy from diagram-studio; rename it there, re-export and re-pin.
2. **Shared defect, worked around in `web/src/app.css`:** `shared/standalone-ui.css` `button[aria-disabled="true"]` makes the locked Real button unreadable in the light theme on the dark bar. Fix it in the shared sheet, then delete the lab rule.
3. **Shared CSS this lab cannot change:** `run-observability.css` has side stripes, 12px text and uppercase tracked labels (rules S1, T5, step 2f), and `gateway-trace.css` fills its step-number circles red.
4. **Shared panel wording:** the run-observability panel says "agent gateway" and shows an "Agent gateway" layer; the standard retires that label, and this lab has no such hop.
5. **Shared header:** with the phone menu open, axe reports `label-content-name-mismatch` on the A− and A+ buttons, and the Help link there is unpadded.

## Expected notices

`check-ui-patterns`: P9 on Stories and Limits (read-only pages with no primary action); P9 on Cache is a static reading (the Mock run button is primary only in Mock, the Ask button only in Real; the browser showed exactly one); S1/T5 from parked item 3.
`check-css.sh` exits 1 only for the italic rule in the shared `run-observability.css` (line 86), which is byte-identical to the shared file.
