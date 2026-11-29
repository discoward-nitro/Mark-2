# SENTINEL — Personal AI Assistant PWA (All-in-One Edition)

SENTINEL is a mobile-first, installable Progressive Web App (PWA) designed to run on Android phones and desktops using **100% free tiers only**.

## What Is Included

- **Wave 0 — Neural Core HUD & Persona**: Animated additive-glow sky-blue Core canvas logo (switches to crimson in ULTRON mode, zero yellow/orange, 30fps cap, pauses when hidden), matching static SVG/PNG PWA icons, three live modes (**MIX / JARVIS / ULTRON**), editable yandere persona with **Reset to default**, **Prompt Versioning**, simulated mood bars, and automatic kind-mode switch for real distress.
- **Wave A — Core Runtime, Autonomy & Reliability**: Typed server event bus, LRU response cache, per-provider circuit breaker, exponential backoff retry, request timeout guard, bounded Observe→Think→Act tool loop (max 5 steps / 25s + Stop button), visible step-by-step execution plans in chat, persistent task queue, recurring scheduler, keyword triggers, checkpoints, in-app daily briefing, and `/api/tick` external wakeup endpoint.
- **Wave B — Memory, Knowledge Base (RAG) & Privacy**: Ask-first / Auto / Off memory vault with secret blocker, offline Okapi BM25 search + optional free Gemini Embeddings (`gemini-embedding-2`) cosine retrieval, Knowledge Base document chunker with source citations, light Knowledge Graph viewer, Episodic chat summaries, consolidation & deduplication, auto-expiry settings, per-category privacy exclusions, and a **Privacy Payload Inspector** on chat replies.
- **Wave C — Vision, Policy, Sandbox, Multi-Agent & Limit-Proofing**: Photo/screenshot uploads analyzed by Gemini Vision, per-tool **Allow / Ask / Deny** Policy Engine (external actions locked to mandatory Approve/Reject), prompt-injection sanitizer on web research, isolated Web Worker JavaScript **Code Sandbox** (zero DOM/network access + 2.5s timeout), **Multi-Agent Supervisor** (max depth 2, SENTINEL persona synthesis), **Limit-Proof Mode** (light-model routing, context trimming, usage counters, cooldowns, Local Brain Android bridge slot), reply thumbs-up/down self-evaluation, and **Repeated-Task Skill Suggester**.
- **Wave D — Android Bridge, Signed Webhooks, Snapshots, Health & 184-Module System Map**: Opt-in Android native bridge modules (`window.SentinelNative`), HMAC-SHA256 signed outbound webhooks (SSRF-checked, encrypted secret, mandatory Approve/Reject test gate), local **Snapshots & One-Tap Rollback**, live `/api/system/health` monitor, **Autonomous Safe Maintenance** & **Self-Test Runner**, **Creator Studio** (Script Lab, offline Canvas Video Maker, Publish Assistant), and the honest **184-Module System Map**.

---

## Environment Variables & Where to Get Free Keys

Copy `.env.example` to `.env` (for local runs) or add these in your host's **Secrets / Environment Variables** panel:

| Variable | Required? | Where to get it (100% Free) |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | **Yes** | Free API key from [Google AI Studio](https://aistudio.google.com/apikey) |
| `OWNER_PASSCODE_HASH` | **Recommended** | Run `npm run hash-passcode` locally and paste the `scrypt$...` output (or set `OWNER_PASSCODE` with a 12+ character passphrase). |
| `SESSION_SECRET` | **Recommended** | Any random 32+ character string (keeps sessions valid until server restart). |
| `TICK_SECRET` | Optional | Any random secret string to protect `POST /api/tick` when using a free external cron service. |
| `GROQ_API_KEY` | Optional fallback | Free tier key from [Groq Console](https://console.groq.com/keys) |
| `OPENROUTER_API_KEY` | Optional fallback | Free tier key from [OpenRouter](https://openrouter.ai/keys) (`:free` models) |
| `OLLAMA_BASE_URL` | Optional local | Run [Ollama](https://ollama.com) on your PC (`http://127.0.0.1:11434`) |
| `YOUTUBE_CLIENT_ID` / `YOUTUBE_CLIENT_SECRET` | Optional upload | Official Google Cloud YouTube Data API v3 OAuth credentials |

---

## How to Set Up Free Scheduled Wakeups (`/api/tick`)

Free cloud hosts sleep when you are not using the app. To run your scheduled SENTINEL tasks on time for free:

1. Generate a random secret (at least 16 characters) and add it to your host's Environment Variables as:
   ```
   TICK_SECRET=your-long-random-secret-here
   ```
2. Create a free account on **[cron-job.org](https://cron-job.org)** (or GitHub Actions scheduled workflow).
3. Add a new cron job pointing to:
   - **URL**: `https://YOUR-SENTINEL-URL/api/tick`
   - **Method**: `POST`
   - **Header**: `X-Tick-Secret: your-long-random-secret-here`
   - **Schedule**: Every 15 or 30 minutes.
4. Any due tasks marked **Requires approval** will pause safely in `Awaiting approval` until you open **Ops Hub → Tasks** and approve them.

---

## How to Run Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser. To build for production:

```bash
npm run build
npm start
```
