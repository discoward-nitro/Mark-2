# SENTINEL — Personal AI Assistant PWA (Phase 1)

SENTINEL is a mobile-first, installable Progressive Web App (PWA) designed to run smoothly on Android phones and desktops using **free tiers only**.

## What Is Included in Phase 1

- **Streaming Chat + History Drawer**: Real-time replies with search, conversation switching, and offline reading of saved history.
- **Voice Support**: Tap the microphone button to speak (browser Speech-to-Text) and tap **Listen** (or enable auto-speak in Settings) to hear replies read aloud.
- **Customizable Persona (`shared/persona.ts` + Persona screen)**: Japanese yandere anime assistant personality kept separate from core logic—devoted, dramatic, playfully jealous, honest about mistakes, and automatically calm and kind when you are stressed or dealing with serious topics. Toggle ON/OFF anytime.
- **Private Memory Vault**: Automatically learns helpful facts and preferences, lets you view/edit/delete each one, blocks passwords/API keys/payment cards/government IDs automatically, syncs to Firebase Firestore free tier (or works offline in local storage), and supports JSON Export/Import.
- **Automatic Free-Tier Provider Fallback**: Primary calls use Gemini free-tier models (`gemini-4-hydrogen`, falling back to `gemini-3.1-flash-lite` on 429/503), with built-in server slots for optional free Groq, OpenRouter, or local Ollama models.
- **Security From Day 1**: 12+ character owner passcode (hashed with `scrypt`), HMAC-signed in-memory session tokens, real server-side session revocation on sign-out, login rate limiting, 64 KB request size limit, security headers, and all risky/future features locked OFF by default.

---

## Environment Variables & Where to Get Free Keys

Copy `.env.example` to `.env` (for local runs) or add these in your host's **Secrets / Environment Variables** panel:

| Variable | Required? | Where to get it (100% Free) |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | **Yes** | Free API key from [Google AI Studio](https://aistudio.google.com/apikey) |
| `OWNER_PASSCODE_HASH` | **Recommended** | Run `npm run hash-passcode` locally and paste the `scrypt$...` output (or set `OWNER_PASSCODE` with a 12+ character passphrase). If left empty, SENTINEL shows a one-time First-Run Setup screen. |
| `SESSION_SECRET` | **Recommended** | Any random 32+ character string (keeps sessions valid until server restart). |
| `GROQ_API_KEY` | Optional fallback | Free tier key from [Groq Console](https://console.groq.com/keys) |
| `OPENROUTER_API_KEY` | Optional fallback | Free tier key from [OpenRouter](https://openrouter.ai/keys) (uses `:free` models) |
| `OLLAMA_BASE_URL` | Optional local | Run [Ollama](https://ollama.com) on your own PC (e.g. `http://127.0.0.1:11434`) |

---

## How to Run Locally (Beginner Steps)

1. Install **Node.js 22+** from [nodejs.org](https://nodejs.org).
2. Open a terminal inside this project folder and install packages:
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env` and paste your `GEMINI_API_KEY`.
4. (Optional) Generate a hashed owner passcode:
   ```bash
   npm run hash-passcode
   ```
   Copy the `OWNER_PASSCODE_HASH="..."` line into your `.env` file.
5. Start SENTINEL:
   ```bash
   npm run dev
   ```
6. Open `http://localhost:3000` in your browser.

---

## How to Deploy for Free

### Option A: AI Studio Share / Cloud Run
1. Open **Settings > Secrets** and add `GEMINI_API_KEY`, `OWNER_PASSCODE_HASH` (or `OWNER_PASSCODE`), and `SESSION_SECRET`.
2. Deploy or open the Shared App URL on your Android phone in Chrome.
3. Tap **Install app** inside SENTINEL's Settings tab (or Chrome's menu → **Install app**).

### Option B: Render.com Free Web Service
1. Push this project to a private GitHub repository (make sure `.env` is NOT committed—`.gitignore` already excludes it).
2. Create a free account on [Render.com](https://render.com) → **New Web Service** → connect your repo.
3. Set:
   - **Build Command**: `npm install && npm run build`
   - **Start Command**: `npm start`
   - **Instance Type**: **Free**
4. Under **Environment Variables**, add `GEMINI_API_KEY`, `OWNER_PASSCODE_HASH` (or `OWNER_PASSCODE`), and `SESSION_SECRET`.
5. Click **Create Web Service** and open your `https://....onrender.com` URL on your Android phone.

---

## 5 Things to Test on Your Android Phone (Phase 1 Checklist)

1. **Passcode Lock & Sign-Out**: Create/enter your 12+ character passcode, unlock SENTINEL, then go to **Settings → Sign out and lock** to confirm it locks immediately.
2. **Install to Home Screen (PWA)**: Open SENTINEL in Chrome on Android and tap **Install app** (in Settings or Chrome's `⋮` menu). Launch it from your home screen and verify it opens full-screen without the browser bar.
3. **Persona + Serious Mode**: Send a casual message (e.g., *"Roast my habit of staying up late"*) to see SENTINEL's playful yandere style, then send *"I'm actually really stressed about an exam tomorrow"* to confirm she drops the act and speaks calmly and kindly.
4. **Memory Vault & Secret Blocker**: Tell her a preference (e.g., *"I drink oat milk lattes"*) and verify it appears in the **Memory** tab. Then try adding `my password is mysecretpassword123` in Memory and confirm it is blocked!
5. **Voice + Offline Check**: Tap the microphone button to dictate a message, tap **Listen** on her reply to hear TTS, then turn on Airplane Mode briefly to confirm you can still open the app, read chat history, edit memories, and export a JSON backup.
