# Deck scope limits spec

**Status:** verified   **Owner:** curtismu7

## Goal
The lab's only source was the 2026-11-21 release notes. The 2026-11-23 deck adds scope limits for the semantic cache: equivalent English text only; tool calls, media and flagged prompts excluded. State them as a Ping claim, UNVERIFIED on our tenant, not modelled. Nothing is claimed as measured.

## Acceptance criteria
1. The banner (source line), the Mock modal line and `/api/info` name both sources (`server/test/deck-scope.test.js`, `web/src/test/modal.test.jsx`).
2. `DECK_SCOPE` (4 lines) is served as `deckScope` and shown as the Limits card `limits-deck-scope` (`web/src/test/pages.test.jsx`); the UNVERIFIED list names it.
3. README, `docs/spec.md`, `docs/talk-track.md`, `docs/safety.md` and `CLAUDE.md` list the exclusions as a deck claim, UNVERIFIED, not modelled; the content pack carries the glossary term `deck-scope-limits` (regenerated, drift test).
4. The doctor `banner` check fails unless both source dates are present.
5. A test fails on the old wording (verified by running the new tests against the pre-change source).

## Unhappy paths
- No scenario for language, tool calls or media: the engine has no such input, so one would be invented behaviour (a test pins the nine scenarios).
- No cross-user scenario; no fail-open or fail-closed claim for a Redis outage (tests pin both).
- The only flagged-prompt path stays the lab's own guard box (scenario 8), labelled as the lab's invention.

## Out of scope
Real mode, any engine change, any text copied from the deck (it is Ping-confidential and not in this repo).

## Verification
`npm test`, `npm run doctor`, `npm run content-pack`, browser check of the Limits page and the Mock modal at 1600px and 375px, dark and light.
