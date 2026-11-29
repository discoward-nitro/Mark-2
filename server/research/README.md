# Phase 2 Structural Design: Web Research (Pending Phase 1 Confirmation)

Phase 2 is intentionally kept **OFF** behind `PHASE_FEATURE_FLAGS.webResearch = false` until Phase 1 is tested and confirmed.

## Planned Architecture

1. **SSRF Protection (`server/research/ssrfGuard.ts`)** — *Already scaffolded*
   - Enforces `http:` / `https:` schemes only.
   - Blocks `localhost`, `.local`, `.internal`, cloud metadata (`169.254.169.254`), loopback (`127.0.0.0/8`, `::1`), and private LAN ranges (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `fc00::/7`, `fe80::/10`).
   - Phase 2 will add DNS resolution verification (`dns.lookup`) right before `fetch()` to defeat DNS rebinding.
2. **Search + Page Reader (`server/research/researchService.ts`)**
   - Uses free search grounding / public web fetches with strict timeout (8s) and byte limit (250 KB per page).
   - Strips scripts/styles into clean text before passing excerpts to the AI router.
3. **Compare & Summarize (`POST /api/research/query`)**
   - Protected by `requireOwnerSession` and rate limiting.
   - Returns a structured `ResearchReport` (`shared/phases.ts`) listing key agreements, differences across sources, and clickable verified `http/https` source links.
