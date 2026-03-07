# PRD - Cricket Match Prediction SPA

## Original Problem Statement
build a single page app to track cricket match predictions I want the following features
- on the top display the match name
- some fixed number of questions like top performer, winner , max runs, etc.
- I want a sharable link on whatsapp so that different people can participate
- on match ending I will post the actual stats and we will get the winner based on closest predictions and sharable on whatsapp

## User Choices
- Multiple matches should be supported (create/select).
- Participant identification: name only.
- Winner logic: closest prediction per question wins that question.
- WhatsApp sharing: invite link + participant submitted picks summary.
- Role UX update: shared link opens participant view; normal app opens admin view. In participant view hide create/edit/finalize and hide other matches, but keep leaderboard read-only.

## Architecture Decisions
- Frontend: React SPA with shadcn/ui components, framer-motion animations, dark neon theme.
- Backend: FastAPI + MongoDB (Motor), REST endpoints under `/api`.
- Data model: `matches` collection and `predictions` collection with normalized answer templates.
- Scoring logic: per-question closest-distance evaluation (numeric absolute diff, text exact/case-insensitive).
- Validation: strip-aware validators to reject blank/whitespace names.
- Admin access control: match creation requires backend-verified `x-admin-pin` header value from `ADMIN_PIN` env.
- Participant/Admin mode split by URL context (`?match=` => participant mode) to simplify UI and reduce page length for participants.

## Implemented
- Multi-match workflow: create match, list matches, select active match.
- Top header shows active match name and status (`open`/`finalized`).
- Fixed prediction questions per match: winner, top performer, max runs, max wickets.
- Participant flow: name + answers submission, participants list refresh in UI.
- WhatsApp share actions:
  - Floating invite link share for selected match.
  - Personal picks summary share after prediction submit.
  - Final result share action after finalization.
- Admin result flow: post actual stats and finalize match.
- Leaderboard: closest-per-question point system and winner banner.
- Added comprehensive `data-testid` attributes for interactive and critical UI elements.
- Styling system updated per design guidelines (fonts, spacing, dark tactical visual language).
- Match creation is now admin-only via PIN input in UI and backend enforcement.
- WhatsApp share flow now prefers `web.whatsapp.com`/`whatsapp://` with copy-link fallback for blocked environments.
- Admin can customize per-match questions (text/number only), with enforced range 3-10 and lock after first prediction.
- Participant view now hides admin controls (create/edit/finalize + other matches) and keeps leaderboard visible as read-only.
- Mobile participant UX fixed: removed fixed floating share bar in participant mode and moved share actions inline to prevent input/button overlap.
- Replaced external stadium background image dependency with local CSS-generated texture layers so the texture always renders even when external image hosts are blocked.
- Added subtle animated stadium light sweeps (CSS-only with reduced-motion support) for richer live-match atmosphere.

## Prioritized Backlog

### P0 (Next Must-Haves)
- Add optional prediction lock deadline timestamp per match.
- Add admin-editable fixed question template presets.
- Add participant duplicate name conflict UX (currently overwrite-by-name behavior is supported intentionally).

### P1 (High Value)
- Add lightweight admin secret key gate for finalize flow.
- Add export/shareable result card image for WhatsApp.
- Add per-question explanation panel in results (actual vs participant picks breakdown).

### P2 (Nice to Have)
- Add historical match archive filters.
- Add team/player autocomplete suggestions.
- Add tie-break rule configuration (e.g., total exact matches first).

## Next Tasks
1. Introduce match deadline and auto-close predictions.
2. Add result-card image generation for richer WhatsApp sharing.
3. Add simple admin protection for match finalization.
