/**
 * FINAL — Honest 184-Module System Map for SENTINEL.
 * Every single one of the 184 modules has an honest status:
 * - 'Working': Fully built and functional right now on free tiers / offline.
 * - 'Partial': Core functionality works with free/browser limits noted honestly.
 * - 'Needs Android': UI, opt-in switches, privacy controls & JS bridge ready; requires Android companion APK.
 * - 'Not possible free': Explicitly excluded (paid APIs, mobile UI automation, distributed cluster, or MQTT broker).
 */

export type ModuleStatus = 'Working' | 'Partial' | 'Needs Android' | 'Not possible free';

export interface SystemMapModule {
  id: number;
  category: string;
  name: string;
  status: ModuleStatus;
  note: string;
}

const RAW_MODULES: Array<[string, string, ModuleStatus, string]> = [
  // === 1. CORE UI, HUD & PERSONA (16) ===
  ['Core HUD & Persona', 'Animated Neural Core Canvas Logo', 'Working', 'Additive-glow sky-blue sphere (crimson in ULTRON), 30fps cap, pauses when hidden.'],
  ['Core HUD & Persona', 'Static SVG & PWA Core Icons', 'Working', 'Matching vector icon and generated PNGs for Android home-screen install.'],
  ['Core HUD & Persona', 'Jarvis / Ultron / Mix Mode Engine', 'Working', 'Three live style modes with palette switch; never alters permissions or safety.'],
  ['Core HUD & Persona', 'Japanese Yandere Core Persona', 'Working', 'Editable Wave 0 persona applied to every final reply including after tools/skills/agents.'],
  ['Core HUD & Persona', 'Kind Mode Distress Detector', 'Working', 'Plain warm support only for real distress/crisis; ordinary tiredness stays gently in character.'],
  ['Core HUD & Persona', 'Simulated Mood Engine', 'Working', 'Tracks Affection, Jealousy, Curiosity, Energy with time decay toward neutral.'],
  ['Core HUD & Persona', 'Compact Collapsible HUD Deck', 'Working', 'Compact top HUD with expandable mood bars and responsive hero shrink.'],
  ['Core HUD & Persona', 'Mobile-First Dark Glass UI', 'Working', 'Zero yellow/orange palette, >=44px touch targets, bottom navigation + More sheet.'],
  ['Core HUD & Persona', 'PWA Offline App Shell', 'Working', 'Service worker caches app shell and static assets for offline launch.'],
  ['Core HUD & Persona', 'Install Prompt Manager', 'Working', 'Native beforeinstallprompt handler for Android Chrome and desktop install.'],
  ['Core HUD & Persona', 'Streaming Markdown Renderer', 'Working', 'Safe React rendering for headings, lists, links, and code blocks without raw HTML injection.'],
  ['Core HUD & Persona', 'Chat History Drawer & Search', 'Working', 'Persistent conversation threads with quick switching and deletion.'],
  ['Core HUD & Persona', 'Browser Speech-to-Text (Mic)', 'Working', 'Free Web Speech API dictation right into the chat composer with voice mode commands.'],
  ['Core HUD & Persona', 'Voice Studio, Clips & Per-Mode TTS', 'Working', 'In-app recorder with trimmer, IndexedDB clip library, per-mode EN/JA TTS presets, and custom TTS provider fallback.'],
  ['Core HUD & Persona', 'Reset-to-Default Persona Control', 'Working', 'One-tap restore of default SENTINEL prompt in Persona tab.'],
  ['Core HUD & Persona', 'Persona Prompt Versioning', 'Working', 'Saves previous persona edits and lets you restore earlier prompt versions.'],

  // === 2. CORE RUNTIME & RELIABILITY — WAVE A (24) ===
  ['Core & Reliability', 'In-Process Typed Event Bus', 'Working', 'Pub/sub server event bus recording structured runtime events for monitoring.'],
  ['Core & Reliability', 'Runtime Config Manager', 'Working', 'Centralized validated runtime configuration for limits, timeouts, and toggles.'],
  ['Core & Reliability', 'Server LRU Response Cache', 'Working', 'Bounded TTL + LRU cache returning instant 0-quota answers for repeated prompts.'],
  ['Core & Reliability', 'Task Queue Engine', 'Working', 'Persistent queue storing one-shot, recurring, and trigger-based tasks.'],
  ['Core & Reliability', 'Recurring Task Scheduler', 'Working', 'Computes nextRunAt intervals and runs due tasks on /api/tick or manual run.'],
  ['Core & Reliability', 'Event & Keyword Triggers', 'Working', 'Matches trigger phrases or scheduled wakeups to queue follow-up tasks.'],
  ['Core & Reliability', 'Task Checkpoint Recorder', 'Working', 'Persists step-by-step checkpoints per task so progress survives restarts.'],
  ['Core & Reliability', 'External Wakeup Endpoint (/api/tick)', 'Working', 'Protected by constant-time TICK_SECRET for free cron hosts like cron-job.org.'],
  ['Core & Reliability', 'Exponential Backoff Retry', 'Working', 'Retries transient upstream 429/503/network errors with jittered backoff.'],
  ['Core & Reliability', 'Request Timeout Guard', 'Working', 'Enforces AbortController timeouts on outbound AI, research, and webhook calls.'],
  ['Core & Reliability', 'Per-Provider Circuit Breaker', 'Working', 'Opens on repeated provider failures and probes half-open after cooldown.'],
  ['Core & Reliability', 'Crash & Unhandled Error Recovery', 'Working', 'Captures uncaught errors into server telemetry without crashing Express routes.'],
  ['Core & Reliability', 'Server Health & Watchdog', 'Working', 'Live /api/system/health endpoint monitoring uptime, memory, latency, and breakers.'],
  ['Core & Reliability', 'Observe-Think-Act Agent Loop', 'Working', 'Multi-turn Gemini tool loop bounded by max 5 steps and 25s timeout.'],
  ['Core & Reliability', 'One-Tap Execution Stop', 'Working', 'Immediate AbortController cancellation stops streaming and active tool loops.'],
  ['Core & Reliability', 'Visible Planning Engine Card', 'Working', 'Renders step-by-step execution plans directly inside chat replies.'],
  ['Core & Reliability', 'Plan Recursion Depth Guard', 'Working', 'Strictly caps nested planning depth at level 3 to prevent runaway loops.'],
  ['Core & Reliability', 'Proactive In-App Daily Briefing', 'Working', 'On-demand in-app briefing card summarizing open reminders, notes, and due tasks.'],
  ['Core & Reliability', 'Proactive In-App Suggestions', 'Working', 'Suggests next actions inside the app only; never runs unsolicited outside actions.'],
  ['Core & Reliability', 'SSE Live Telemetry Stream', 'Working', 'Streams meta, plan updates, tool calls, tool results, chunks, and errors live.'],
  ['Core & Reliability', 'Rate-Limiting Middleware', 'Working', 'Protects auth (5/15m) and AI/tick endpoints (30/m) against abuse.'],
  ['Core & Reliability', 'Graceful Offline Degradation', 'Working', 'Detects offline state; keeps history, notes, reminders, KB, and Video Maker working.'],
  ['Core & Reliability', 'Zero-Secret Browser Boundary', 'Working', 'Session token lives only in React memory; API keys never touch the browser.'],
  ['Core & Reliability', 'Distributed Multi-Node Execution', 'Not possible free', 'Requires paid multi-region message brokers and worker clusters; excluded by design.'],

  // === 3. MEMORY & KNOWLEDGE — WAVE B (22) ===
  ['Memory & Knowledge', 'Short-Term Session Memory', 'Working', 'Active conversation window with automatic context trimming.'],
  ['Memory & Knowledge', 'Working Goal Scratchpad', 'Working', 'Tracks active plan steps and intermediate tool outputs during a turn.'],
  ['Memory & Knowledge', 'Long-Term Memory Vault', 'Working', 'Editable preference, fact, project, habit, and general memories.'],
  ['Memory & Knowledge', 'Episodic Chat Summaries', 'Working', 'Generates concise summaries of past conversations for recall across sessions.'],
  ['Memory & Knowledge', 'Semantic Concept Store', 'Working', 'Structured entity-relation concepts derived from memories and documents.'],
  ['Memory & Knowledge', 'Memory Auto-Save (Ask / Auto / Off)', 'Working', 'Defaults to Ask First with "Save this?" cards; supports Auto and Manual modes.'],
  ['Memory & Knowledge', 'Secret-Blocking Memory Guard', 'Working', 'Detects and blocks passwords, API keys, card numbers, and IDs everywhere.'],
  ['Memory & Knowledge', 'Memory Consolidation & Deduplication', 'Working', 'Merges overlapping or duplicate facts while keeping unique entries intact.'],
  ['Memory & Knowledge', 'Expiry & Forgetting Policy', 'Working', 'Configurable TTL days for auto-saved/episodic items; never deletes manual facts.'],
  ['Memory & Knowledge', 'Contextual Memory Recall', 'Working', 'Scores memories by lexical relevance, category weight, and recency per turn.'],
  ['Memory & Knowledge', 'Offline BM25 Keyword Retrieval', 'Working', 'Full Okapi BM25 ranking over memories and Knowledge Base chunks offline.'],
  ['Memory & Knowledge', 'Free Gemini Embeddings Retrieval', 'Working', 'Uses gemini-embedding-2 cosine similarity when online; falls back to BM25 seamlessly.'],
  ['Memory & Knowledge', 'Knowledge Base Document Store', 'Working', 'Add, edit, chunk, and delete reference documents with source attribution.'],
  ['Memory & Knowledge', 'RAG Context Injection with Sources', 'Working', 'Injects top KB snippets into prompts and cites document titles in answers.'],
  ['Memory & Knowledge', 'Light Knowledge Graph', 'Working', 'Extracts Subject-Relation-Object triples from KB docs & memories with live viewer.'],
  ['Memory & Knowledge', 'Model Privacy Inspector', 'Working', 'Shows the exact prompt sections, memory count, and KB chunks sent to the AI.'],
  ['Memory & Knowledge', 'Category Exclusion Switches', 'Working', 'Per-category privacy toggles preventing excluded categories from leaving the device.'],
  ['Memory & Knowledge', 'Firebase Firestore Free Cloud Sync', 'Working', 'Optional private Google sign-in sync for memories, chats, persona, and mood.'],
  ['Memory & Knowledge', 'LocalStorage Offline Persistence', 'Working', 'Instant local persistence for all v2/v3 data with zero cloud dependency.'],
  ['Memory & Knowledge', 'Notes Vault & Chat Tool', 'Working', 'Create, view, and delete notes manually or via SENTINEL tool calls.'],
  ['Memory & Knowledge', 'Reminders Vault & Chat Tool', 'Working', 'Create, complete, and delete reminders manually or via SENTINEL tool calls.'],
  ['Memory & Knowledge', 'Full Vector Database Cluster', 'Not possible free', 'Managed vector DB clusters (Pinecone/Qdrant Cloud) exceed free static limits; uses local vectors + BM25.'],

  // === 4. MODELS, LIMIT-PROOFING & LOCAL BRAIN — WAVE C (22) ===
  ['Models & Limit-Proof', 'Model Capability Registry', 'Working', 'Catalogs capabilities (tools, vision, fast, offline) and free-tier quotas per provider.'],
  ['Models & Limit-Proof', 'Task-Based Model Router', 'Working', 'Routes simple short prompts to Gemini Flash Lite and complex/tool/vision prompts to Flash.'],
  ['Models & Limit-Proof', 'Provider Load Balancing', 'Working', 'Distributes fallback attempts across healthy providers while respecting priority order.'],
  ['Models & Limit-Proof', 'Automatic 429/503 Fallback Chain', 'Working', 'Switches seamlessly to the next healthy provider on rate-limit or outage errors.'],
  ['Models & Limit-Proof', 'Free-Tier Usage Counters', 'Working', 'Tracks requests-per-minute and daily request counts against free-tier budgets.'],
  ['Models & Limit-Proof', 'Rate-Limit Cooldown Manager', 'Working', 'Marks rate-limited providers in cooldown and avoids hammering them repeatedly.'],
  ['Models & Limit-Proof', 'Limit-Proof Mode Master Switch', 'Working', 'Coordinates cache, trimming, light routing, fallback, and friendly status notices.'],
  ['Models & Limit-Proof', 'Context Trimming & Compression', 'Working', 'Automatically trims older chat turns to stay compact within free token limits.'],
  ['Models & Limit-Proof', 'Request Queue with Retry', 'Working', 'Serializes and retries bursty requests gracefully instead of failing immediately.'],
  ['Models & Limit-Proof', 'Friendly Status Messaging', 'Working', 'Translates raw 429/503/quota codes into plain-English guidance.'],
  ['Models & Limit-Proof', 'Custom OpenAI-Compatible Providers', 'Working', 'Add Groq, OpenRouter, Mistral, or Ollama endpoints with server-side encryption.'],
  ['Models & Limit-Proof', 'Fallback Priority Reordering', 'Working', 'Move providers up/down in Settings > Models to control exact fallback order.'],
  ['Models & Limit-Proof', 'Live Provider Health & Latency', 'Working', 'Displays Healthy/Cooldown/Degraded status and response latency in ms.'],
  ['Models & Limit-Proof', 'On-Device Model (Local Brain) Slot', 'Needs Android', 'Registered as manual choice & final fallback via SentinelNative.localChat; needs Android APK.'],
  ['Models & Limit-Proof', 'Local Brain Stream Dispatcher', 'Working', 'Exposes window.__sentinelLocal.dispatch(requestId, type, text) for native token streaming.'],
  ['Models & Limit-Proof', 'Local Brain Status Probe', 'Needs Android', 'Reads window.SentinelNative.localStatus() JSON; displays "Needs Android update" in web browser.'],
  ['Models & Limit-Proof', 'Paid Frontier Models (Pro/Carbon)', 'Not possible free', 'Paid-only Gemini/OpenAI/Anthropic tiers are intentionally excluded under the 100% free rule.'],
  ['Models & Limit-Proof', 'Self-Evaluation Reply Scoring', 'Working', 'Thumbs up/down and 1–5 rating stored per assistant reply.'],
  ['Models & Limit-Proof', 'Failure Analysis Notes', 'Working', 'Captures why a downvoted reply missed the mark for prompt/skill improvement.'],
  ['Models & Limit-Proof', 'Capability Gap Analyzer', 'Working', 'Aggregates low-rated replies and tool failures to surface concrete improvement gaps.'],
  ['Models & Limit-Proof', 'Repeated-Task Skill Suggester', 'Working', 'Detects recurring user tasks and drafts a Skill saved ONLY after user approval.'],
  ['Models & Limit-Proof', 'Local Ollama LAN Bridge', 'Partial', 'Supported via OLLAMA_BASE_URL or custom provider when running self-hosted on your own network.'],

  // === 5. TOOLS, SKILLS & RESEARCH (18) ===
  ['Tools & Skills', 'Safe Math Calculator Tool', 'Working', 'Recursive-descent math parser with zero eval/Function execution.'],
  ['Tools & Skills', 'Date & Time Lookup Tool', 'Working', 'Provides accurate current date, time, weekday, and timezone.'],
  ['Tools & Skills', 'Free Web Research Tool', 'Working', 'DuckDuckGo HTML search + Wikipedia API fallback returning clickable source links.'],
  ['Tools & Skills', 'Public Webpage Reader Tool', 'Working', 'Fetches, cleans, and summarizes public http/https pages inside chat or Browser tab.'],
  ['Tools & Skills', 'SSRF & DNS-Rebinding Blocker', 'Working', 'Blocks localhost, RFC1918 private networks, link-local metadata IPs, and non-http schemes.'],
  ['Tools & Skills', 'Tool Call HUD Cards', 'Working', 'Displays every invoked tool, status, summary, and clickable sources inline in chat.'],
  ['Tools & Skills', 'Skills Manager Tab', 'Working', 'Create, edit, toggle, delete, import, and export Markdown skills.'],
  ['Tools & Skills', 'AI Skill Drafter (Describe in Words)', 'Working', 'Drafts complete editable skills from a plain-English description.'],
  ['Tools & Skills', 'ZIP & GitHub Skill Importer + Scanner', 'Working', 'Unzips phone .zip or GitHub repos with SSRF guard, prompt-injection scan, and disabled scripts sandbox preview.'],
  ['Tools & Skills', 'Auto Skill Trigger Matcher', 'Working', 'Automatically applies up to 3 relevant enabled skills per turn (including pre-installed Security Analyst) and displays which ran.'],
  ['Tools & Skills', 'Pre-Installed: Script Writer Skill', 'Working', 'Built-in skill for hooks, timed scripts, visual cues, and CTAs.'],
  ['Tools & Skills', 'Pre-Installed: YouTube Packager', 'Working', 'Built-in skill for titles, SEO descriptions, tags, and thumbnail text.'],
  ['Tools & Skills', 'Pre-Installed: Social Caption Writer', 'Working', 'Built-in skill for Instagram, TikTok, Shorts, and X copy + hashtags.'],
  ['Tools & Skills', 'Pre-Installed: Research Brief Skill', 'Working', 'Built-in skill structuring sourced comparisons and key findings.'],
  ['Tools & Skills', 'Pre-Installed: Video Storyboard', 'Working', 'Built-in skill producing scene-by-scene shot lists for Video Maker.'],
  ['Tools & Skills', 'Browser Tab Page Reader', 'Working', 'Dedicated SSRF-safe URL reader with summary, key bullets, and clean excerpt.'],
  ['Tools & Skills', 'Embedded Live Web Browser', 'Needs Android', 'Shows Android update banner; full embedded WebView requires Android companion app.'],
  ['Tools & Skills', 'Paid Search APIs (SerpAPI/Tavily)', 'Not possible free', 'Paid search APIs excluded; uses free DuckDuckGo/Wikipedia search instead.'],

  // === 6. SAFETY, POLICY & SANDBOX — WAVE C (16) ===
  ['Safety & Policy', 'Owner Passcode Lock (Scrypt + HMAC)', 'Working', '12+ char passcode verified server-side with signed in-memory Bearer sessions.'],
  ['Safety & Policy', 'Session Revocation & Lock All', 'Working', 'Immediately invalidates current or all active sessions on the server.'],
  ['Safety & Policy', 'Tool & Action Policy Engine', 'Working', 'Per-tool Allow / Ask / Deny rules enforced before execution.'],
  ['Safety & Policy', 'Immutable External Approval Gate', 'Working', 'External actions can never be set to silent Allow; always require Approve/Reject.'],
  ['Safety & Policy', 'Mode-Independent Safety Anchor', 'Working', 'Persona, mood, skills, and agents can never weaken approvals or safety guards.'],
  ['Safety & Policy', 'Server Encrypted Secret Manager', 'Working', 'AES-256-GCM encrypted in-memory vault for custom provider and webhook secrets.'],
  ['Safety & Policy', 'Browser Web Worker Code Sandbox', 'Working', 'Runs JS snippets inside an isolated Web Worker with network blocked and strict timeout.'],
  ['Safety & Policy', 'Immutable Timestamped Activity Log', 'Working', 'Logs every tool call, proposed action, publish attempt, and Approve/Reject decision.'],
  ['Safety & Policy', 'Zero Website Password Storage', 'Working', 'Blocks password capture in memory/notes and forbids website credential forms.'],
  ['Safety & Policy', 'External Memory Leak Prevention', 'Working', 'Never forwards user memories, notes, or keys to external websites during research.'],
  ['Safety & Policy', 'Strict Security HTTP Headers', 'Working', 'Sets X-Content-Type-Options, Referrer-Policy, Permissions-Policy, and HSTS.'],
  ['Safety & Policy', 'Payload Size & Redirect Limits', 'Working', 'Caps request JSON bodies (128KB default), fetch pages (512KB), and validates redirects.'],
  ['Safety & Policy', 'Automated Security Self-Test Suite', 'Working', 'One-tap check verifying Auth, Approvals, SSRF block, Memory Guard, and Providers.'],
  ['Safety & Policy', 'High-Risk Feature Kill Switches', 'Working', 'Browser automation, self-upgrade, and autonomous execution stay locked OFF.'],
  ['Safety & Policy', 'Full Linux Container Code Runner', 'Not possible free', 'Arbitrary server-side Docker/VM execution is unsafe and requires paid compute; uses browser Web Worker.'],
  ['Safety & Policy', 'Autonomous Self-Modifying Code', 'Not possible free', 'Intentionally blocked for safety; code ideas stay in Evolve as copyable AI Studio prompts.'],

  // === 7. PERCEPTION (VISION & AUDIO) — WAVE D (10) ===
  ['Perception & Media', 'Image / Screenshot Upload in Chat', 'Working', 'Attach photos or screenshots right in Chat with instant thumbnail preview.'],
  ['Perception & Media', 'Multimodal Vision Analysis (Gemini)', 'Working', 'Sends validated inline image data to Gemini Flash so SENTINEL sees and explains images.'],
  ['Perception & Media', 'Image Size & MIME Validation', 'Working', 'Validates png/jpeg/webp/gif uploads and caps payload size safely before upload.'],
  ['Perception & Media', 'Audio Track Mixing (Web Audio API)', 'Working', 'Mixes uploaded voiceover or music directly into exported Studio videos offline.'],
  ['Perception & Media', 'Canvas 30fps Frame Renderer', 'Working', 'Renders HUD graphics, transitions, and text overlays locally in the browser.'],
  ['Perception & Media', 'Voice Dictation Error Recovery', 'Working', 'Surfaces clear microphone permission notices without breaking chat flow.'],
  ['Perception & Media', 'Live Camera Real-Time Video Stream', 'Partial', 'Static photo/screenshot analysis works free; continuous live video uses higher quotas.'],
  ['Perception & Media', 'Background Screen Capture OCR', 'Needs Android', 'Continuous screen reading requires Android MediaProjection permission in native APK.'],
  ['Perception & Media', 'On-Device Neural Voice (Piper ONNX)', 'Partial', 'Inspects & validates Piper .onnx + .json files locally; full browser WASM phonemizer/inference needs native Android/espeak-ng runtime — uses Voice Studio clips + system/custom TTS.'],
  ['Perception & Media', 'Paid AI Video Generation (Veo/Sora)', 'Not possible free', 'Uses free offline Canvas Video Maker plus an optional BYO external video API slot.'],

  // === 8. AGENT FORGE & MULTI-AGENT — WAVE D (12) ===
  ['Agents & Multi-Agent', 'Agent Forge Tab', 'Working', 'Create, edit, delete, and launch custom specialist assistants.'],
  ['Agents & Multi-Agent', 'AI Agent Blueprint Generator', 'Working', 'Describing an assistant in words drafts name, tagline, persona, rules, tools, and skills.'],
  ['Agents & Multi-Agent', 'Per-Agent Tool & Skill Scoping', 'Working', 'Restricts each forged agent to an explicit subset of tools and skills.'],
  ['Agents & Multi-Agent', 'Multi-Agent Supervisor Orchestrator', 'Working', 'Delegates subtasks to selected Forge agents and synthesizes the final answer in SENTINEL voice.'],
  ['Agents & Multi-Agent', 'Multi-Agent Shared Notes Scratchpad', 'Working', 'Agents exchange structured shared notes during a supervised run.'],
  ['Agents & Multi-Agent', 'Multi-Agent Depth Limit (Max 2)', 'Working', 'Strictly caps delegation depth at 2 to prevent circular agent calls.'],
  ['Agents & Multi-Agent', 'Agent Permission Ceiling', 'Working', 'No forged agent or supervisor can exceed SENTINEL policy or bypass approval cards.'],
  ['Agents & Multi-Agent', 'User-Triggered Agent Execution Only', 'Working', 'Agents only run when explicitly messaged or invoked by you.'],
  ['Agents & Multi-Agent', 'Active Agent Banner & Instant Exit', 'Working', 'Clearly indicates active agent in Chat with one-tap return to SENTINEL.'],
  ['Agents & Multi-Agent', 'Agent Conversation Isolation', 'Working', 'Tags conversations with agentId so specialist history stays organized.'],
  ['Agents & Multi-Agent', '24/7 Background Autonomous Swarm', 'Not possible free', 'Unattended continuous agent loops violate free quotas and user-approval rules.'],
  ['Agents & Multi-Agent', 'Cross-User Agent Marketplace', 'Not possible free', 'Single-owner personal assistant architecture; share agents via JSON export/import instead.'],

  // === 9. CREATOR STUDIO & PUBLISH (14) ===
  ['Creator Studio', 'Script Lab Generator', 'Working', 'Generates hooks, timed script sections, shot lists, titles, descriptions, tags, and thumbnails.'],
  ['Creator Studio', 'Script-to-Video One-Tap Handoff', 'Working', 'Populates Video Maker scenes directly from generated shot lists.'],
  ['Creator Studio', 'Script-to-Publish Package Handoff', 'Working', 'Pre-fills Publish Assistant title, caption, tags, and hashtags in one tap.'],
  ['Creator Studio', 'Offline Canvas Video Maker', 'Working', '100% free browser MediaRecorder video renderer supporting 9:16 and 16:9.'],
  ['Creator Studio', 'Scene Transitions (Fade/Slide/Zoom/Cut)', 'Working', 'Smooth animated transitions, custom background photos, and caption typography.'],
  ['Creator Studio', 'Optional External Video API Slot', 'Working', 'Disabled by default; configurable in Settings > Video API with encrypted key.'],
  ['Creator Studio', 'Publish Assistant Platform Packager', 'Working', 'Prepares post packages for YouTube, Instagram, TikTok, and X.'],
  ['Creator Studio', 'AI-Content Disclosure Reminder', 'Working', 'Toggleable disclosure note helping you comply with platform AI-labeling rules.'],
  ['Creator Studio', 'Mandatory Publish Approve/Reject Gate', 'Working', 'Requires explicit confirmation before sharing, downloading, or uploading.'],
  ['Creator Studio', 'Web Share API File & Text Sharing', 'Working', 'Uses native Android/browser share sheet when supported, else downloads + copies caption.'],
  ['Creator Studio', 'Optional Official YouTube OAuth Upload', 'Partial', 'Ready via official YouTube Data API v3 once YOUTUBE_CLIENT_ID/SECRET are set in Secrets.'],
  ['Creator Studio', 'Auto-Posting to Instagram/TikTok APIs', 'Not possible free', 'Requires approved business/partner review accounts; uses safe Share Sheet handoff instead.'],
  ['Creator Studio', 'Server-Side FFmpeg Render Farm', 'Not possible free', 'Heavy server transcoding exceeds free host CPU/RAM; renders free in browser Canvas instead.'],
  ['Creator Studio', 'Automated Social App UI Tapping', 'Not possible free', 'Explicitly forbidden by safety rules; never auto-clicks inside third-party apps.'],

  // === 10. MONITORING, VERSIONS, EVOLVE & CONNECTIVITY — WAVE D (18) ===
  ['System & Connectivity', 'Live Server Metrics Dashboard', 'Working', 'Displays uptime, request counts, error rate, avg/p95 latency, CPU, and RAM usage.'],
  ['System & Connectivity', 'Live Server Event & Error Log', 'Working', 'Inspectable stream of recent server runtime events, fallbacks, and breaker trips.'],
  ['System & Connectivity', 'Configuration & Data Snapshots', 'Working', 'Captures timestamped snapshots of persona, skills, agents, settings, policies, and memory.'],
  ['System & Connectivity', 'One-Tap Snapshot Rollback', 'Working', 'Restores a saved snapshot cleanly with automatic update log entry.'],
  ['System & Connectivity', 'Update & Change Log', 'Working', 'Chronological record of snapshots, rollbacks, maintenance runs, and self-tests.'],
  ['System & Connectivity', 'Automated Self-Test Runner', 'Working', 'Tests Auth, Approval Gate, SSRF Block, Memory Guard, and Providers on demand.'],
  ['System & Connectivity', 'Regression Check Summary', 'Working', 'Compares latest self-test run against previous baseline to flag regressions.'],
  ['System & Connectivity', 'Autonomous Maintenance (Safe Only)', 'Working', 'Runs data cleanup, memory deduplication/consolidation, expiry pruning, and self-tests only.'],
  ['System & Connectivity', 'Evolve Self-Improvement Proposals', 'Working', 'Generates safe upgrade ideas with one-tap "Copy as AI Studio prompt" (never auto-edits code).'],
  ['System & Connectivity', 'Full v3 JSON Backup Export/Import', 'Working', 'Exports and validates memories, chats, notes, reminders, skills, agents, KB, and policies.'],
  ['System & Connectivity', 'Signed Outbound Webhooks (HMAC-SHA256)', 'Working', 'Sends SSRF-checked, approval-gated JSON webhooks signed with X-Sentinel-Signature.'],
  ['System & Connectivity', 'Plugin Registry', 'Working', 'Manages enabled local capabilities, custom skills, and sandbox extensions in one catalog.'],
  ['System & Connectivity', 'Integration Registry', 'Working', 'Shows live status of Gemini, Firebase, YouTube OAuth, Custom Providers, and Webhooks.'],
  ['System & Connectivity', 'Complete 184-Module System Map', 'Working', 'Filterable honest inventory of all 184 modules with status badges and one-line explanations.'],
  ['System & Connectivity', 'README External Cron Setup Guide', 'Working', 'Step-by-step plain-English guide to configure TICK_SECRET with a free external scheduler.'],
  ['System & Connectivity', 'MQTT IoT Broker & Telemetry', 'Not possible free', 'Excluded per requirements (requires hosted MQTT broker and IoT credentials).'],
  ['System & Connectivity', 'Always-On Paid Cloud VM', 'Not possible free', 'Free hosts sleep when idle; solved via /api/tick wakeup + free external cron.'],
  ['System & Connectivity', 'Native Desktop System Tray Daemon', 'Not possible free', 'Web PWA architecture; installable as standalone desktop app without background OS daemon.'],

  // === 11. ANDROID BRIDGE & ASSISTANT MODULES — WAVE D (12) ===
  ['Android Bridge', 'Native Bridge Feature Detection', 'Working', 'Detects window.SentinelNative safely and shows "Needs Android update" in browsers.'],
  ['Android Bridge', 'Allowlisted open_app Action', 'Needs Android', 'Validates Android package IDs and launches via SentinelNative.runAction after approval.'],
  ['Android Bridge', 'Allowlisted open_url Action', 'Needs Android', 'Validates http/https URLs and opens via native bridge after explicit approval.'],
  ['Android Bridge', 'Allowlisted youtube_search Action', 'Needs Android', 'Opens YouTube app search query via native bridge after explicit approval.'],
  ['Android Bridge', 'Allowlisted whatsapp_draft Action', 'Needs Android', 'Pre-fills WhatsApp draft (never auto-sends) via native bridge after approval.'],
  ['Android Bridge', 'Allowlisted open_settings Action', 'Needs Android', 'Opens allowlisted Android settings screens (wifi, bluetooth, battery, etc.) after approval.'],
  ['Android Bridge', 'Android Notifications Module', 'Needs Android', 'Opt-in toggle & privacy disclosure ready; calls SentinelNative.getNotifications when present.'],
  ['Android Bridge', 'Android Contacts Module', 'Needs Android', 'Opt-in toggle & privacy disclosure ready; calls SentinelNative.searchContacts when present.'],
  ['Android Bridge', 'Android Calendar Module', 'Needs Android', 'Opt-in toggle & privacy disclosure ready; calls SentinelNative.listCalendar when present.'],
  ['Android Bridge', 'Android Location Module', 'Needs Android', 'Opt-in toggle & privacy disclosure ready; calls SentinelNative.getLocation when present.'],
  ['Android Bridge', 'Android App Launcher & Wake Word', 'Needs Android', 'Opt-in toggles & privacy controls ready; calls SentinelNative.* when native APK is installed.'],
  ['Android Bridge', 'Mobile UI Accessibility Automation', 'Not possible free', 'Explicitly forbidden by design and safety rules; SENTINEL never auto-taps other apps.'],
];

export const SYSTEM_MAP_MODULES: SystemMapModule[] = RAW_MODULES.map(
  ([category, name, status, note], idx) => ({
    id: idx + 1,
    category,
    name,
    status,
    note,
  })
);

export function getSystemMapCategories(): string[] {
  const seen = new Set<string>();
  const cats: string[] = [];
  for (const mod of SYSTEM_MAP_MODULES) {
    if (!seen.has(mod.category)) {
      seen.add(mod.category);
      cats.push(mod.category);
    }
  }
  return cats;
}

export function getSystemMapCounts(): Record<ModuleStatus | 'total', number> {
  const counts: Record<ModuleStatus | 'total', number> = {
    Working: 0,
    Partial: 0,
    'Needs Android': 0,
    'Not possible free': 0,
    total: SYSTEM_MAP_MODULES.length,
  };
  for (const mod of SYSTEM_MAP_MODULES) {
    counts[mod.status] += 1;
  }
  return counts;
}

