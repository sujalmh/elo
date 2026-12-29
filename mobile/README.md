# Elo — phone-first Expo app

Elo's mobile app: your daily proof, rated. Built with **Expo SDK 58**, **Expo Router**, and **TypeScript**, carrying the Painted League design language (indigo / cream / marigold / vermilion / leaf / ink, Fraunces + Instrument Sans, hard ink borders and shadows, calm single-primary screens).

This is a standalone project inside the repo (`mobile/` has its own `package.json` and `tsconfig.json`; the root Next.js `tsconfig.json` excludes `mobile/`, so the web app and Vercel build are unaffected). It is **not** a web wrapper and does not import web code at runtime.

---

## Run it

### Prerequisites

- Node 20+ and npm (tested on Node 26, npm 11)
- For the iOS Simulator: macOS with Xcode and a simulator (e.g. iPhone 17 Pro, iOS 26.2)
- To run on a real phone: **Expo Go** from the App Store / Play Store (SDK 58 compatible)
- No Expo account, EAS account, or native build is required for Expo Go.

### Install and start

```sh
cd mobile
npm install
npx expo start
```

`mobile/.npmrc` sets `legacy-peer-deps=true` so both `npm install` and `npm ci` resolve Expo Router's optional web peer ranges cleanly on npm 11 without extra flags.

Then either:

- press **`i`** to open the app in the iOS Simulator (Expo Go), or
- scan the QR code from the terminal with **Expo Go** on a physical phone on the same network, or
- press **`a`** for an Android emulator.

One-liner for the iOS Simulator:

```sh
cd mobile && npm install && npx expo start --ios
```

The app signs in against the live API by default — there are no baked-in fixtures and no demo fallback.

### Metro on the Windows PC + Mac Simulator fallback

When all bundling runs on the Windows PC and the MacBook is only an emulator (no repo checkout, npm, or Metro on the Mac):

On the PC (repo root):

```powershell
cd mobile
npm install
$env:REACT_NATIVE_PACKAGER_HOSTNAME='192.168.0.114'   # PC LAN IP; substitute your current one if different
npx expo start --lan --port 8081
```

Confirm the dev server is reachable on the LAN from the PC:

```powershell
curl http://192.168.0.114:8081/status   # -> packager-status:running
```

On the MacBook (simulator + Expo Go SDK 58 only):

```sh
curl -sS http://192.168.0.114:8081/status   # must return packager-status:running first
xcrun simctl boot "iPhone 17 Pro"            # or your own fresh simulator
xcrun simctl openurl booted exp://192.168.0.114:8081
```

Expo Go opens the project served by the PC. The app uses the production API by default (`https://elo-lyart-ten.vercel.app`); `EXPO_PUBLIC_API_URL=http://localhost:3117` works only while the backend's local Next server is running (otherwise use prod). If the simulator cannot reach `192.168.0.114:8081`, allow Node.js through Windows Defender Firewall on the private network or use the PC's current LAN IP — do not start Metro on the Mac as a first response. When Device hub + Agent device access is enabled, the same simulator can be driven from the PC session (`device_list` → `device_open` → bound `agent-device` commands).

### Environment variables

Expo inlines `EXPO_PUBLIC_*` variables at bundle time. Copy `mobile/.env.example` to `mobile/.env.local` if you need overrides (both are git-ignored except the example).

| Variable | Default | Purpose |
| --- | --- | --- |
| `EXPO_PUBLIC_API_URL` | `https://elo-lyart-ten.vercel.app` | API origin. Point at a local Next.js server with `EXPO_PUBLIC_API_URL=http://localhost:3117` (or `http://<your-lan-ip>:3117` from a phone) when testing backend changes. |
| `EXPO_PUBLIC_GOOGLE_AUTH_URL` | same as `EXPO_PUBLIC_API_URL` | Web origin hosting the public `/auth/mobile` Google handoff page. Override only when the handoff page runs on a different origin than the API (e.g. an HTTPS/LAN web URL). Local testing can also just set `EXPO_PUBLIC_API_URL=http://localhost:3117` while the Next dev server is running. |
| `EXPO_PUBLIC_MOCK_API` | `0` (off) | **Dev-only pre-seam fixture adapter.** Set to `1` only to preview screens before a local API is reachable. Strictly opt-in: when unset/`0`, every call goes to the real bearer API and a mock failure never falls back to fake data. Never enable for QA or demos. |

No secrets live in the app. Tokens are issued by `/api/auth/login` / `/api/auth/signup` with `client: "mobile"` (or by the browser Google handoff via `/api/auth/mobile/exchange`) and stored in `expo-secure-store` (Keychain / Android Keystore).

---

## What works (P0 scope)

- **Auth** — email + password sign in / sign up (consent + 18+ confirmation) **and Continue with Google** (browser handoff reusing the web Firebase Google sign-in; see below), bearer tokens in SecureStore, automatic single-flight refresh on 401 (always replaces both access + refresh tokens), mobile logout revoke, session expiry returns to sign-in.
- **Crew gate** — create a Crew (copy invite code + invite link) or join by code; already-crewed and post-onboarding states redirect automatically.
- **Onboarding** — pick skills (quick picks incl. **Reading**, or type your own), set a starting level, edit each skill's own days / minutes / time schedule, choose the **App language**, then Start practising. Per-skill schedules are persisted via onboarding + `PATCH /api/plan`.
- **Languages** — one **App language** setting (profile `ollieLang`) for English + 10 Indian languages (Hindi, Bengali, Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, Telugu). Static JSON dictionaries localize the mobile UI with no runtime translate API calls, and the same language is Ollie's fallback. Ollie's chat replies dynamically follow the language of the latest learner message (shared backend); TTS uses the detected language.
- **Today** — greeting, season pips + streak, one horizontal skills strip (daily Elo strip with signed changes, weekly minutes/target, Elo delta, status; tap to switch focus), a single primary action card for every server CTA state (start, rest, resume, awaiting answer, see card, bonus, waiting for Crewmate, technical retry, re-record), **Today's activities** (skill + Crew group sessions with Do it now / Do it later / Not today / Show up / Not coming, call indicators + toggle, Plan link), recent practice.
- **Practice → proof loop** — log minutes, note and an optional photo (`expo-image-picker` with HEIC/size guards) via `POST /api/checkins` + multipart photo; record a voice proof with `expo-audio` (AAC `.m4a`, 10–28s full/bonus, 8–15s rescue, auto-stop, take playback) or type ≥20 words; upload to `/api/proofs`; Ollie asks a follow-up (text + native script + audio playback) answered by voice (10–20s), typed (≥8 words) or skipped; receipt with score medallion, Proof 5 tiles, feedback, Hear Ollie (TTS), tracker strip, and **Share Proof Card** (quote picker or custom line, skill visibility toggle, painted card preview with daily Elo strip, GitHub repo QR and elo wordmark, native share + copy link/text). Needs-a-Crewmate receipts can be refreshed after a Crew-mate vouches.
- **Skills** — shelf with focus/proof badges, weekly progress and Elo stats; add-skill sheet (quick picks + custom); skill detail with current focus picker from the ladder, Elo rating + Global ladder sheet, stats strip, plan editor, full 5-level ladder, practice log (tap scored days to reopen cards), notebook, 2-minute version, and a Reading summary when the skill is Reading.
- **Reading** — inside the Reading skill: current book with progress, 7-day pace stats, log reading session (pages/minutes/note advances progress), edit progress / mark finished, Open Library search + manual add, shelf, recent sessions. Reading proofs go through the normal practice → proof flow.
- **Crew** — Crew streak card, group activities (plan a Crew session: day/time/duration, call reminder + 0/10/30 min lead, respond, call toggle), today's board (ranked, baselines, rescues, pending, rest), season league, and Crew feed with Cheer plus **Vouch / Flag** so a mobile Crew-mate can resolve a `needs_witness` proof.
- **You** — edit display name + App language, phone number + call consent + call reminders toggle with callable status, Reading visibility (Crew-visible and public Proof Card opt-in), sign out, and delete account with typed `DELETE` confirmation.
- **Navigation** — bottom dock: **Today · Crew · raised Log · Skills · You**.

### Google sign-in (browser handoff)

No Google Cloud console project, native Google SDK or Expo dev-build config is needed — the app reuses the existing web Firebase Google flow:

1. Sign-in / Sign-up show **Continue with Google** above an "or use email" divider (email/password stays unchanged).
2. The app generates a random `state` nonce and opens `<web origin>/auth/mobile?redirect=<redirectUri>&state=<nonce>` with `expo-web-browser` `openAuthSessionAsync` (Safari view on iOS, Chrome Custom Tabs on Android) where `redirectUri = makeRedirectUri({ scheme: 'elo', path: 'auth-callback' })` (`expo-auth-session`, JS-only) → `elo://auth-callback` in the standalone APK, `exp://<metro-host>/--/auth-callback` in Expo Go. A tiny `auth-callback` route catches the deep link so Expo Router never shows an unmatched screen while the tokens are stored.
3. The public web page (`app/(public)/auth/mobile/page.tsx`) validates the allow-listed redirect (`elo://`, `exp://`, `http://localhost`, `https://elo-lyart-ten.vercel.app`; look-alike hosts are rejected) and state, shows a minimal Painted-League card with **Continue with Google**, and uses the existing web Firebase helper (`signInWithGooglePopup`, with its `signInWithRedirect` fallback on the HTTPS prod origin) + `/api/auth/google` cookie bridge + `googleMessages` copy.
4. The page calls `POST /api/auth/mobile/exchange` (browser cookie session only, same-origin, no body, never a Bearer header) to mint `MobileSessionTokens`, then redirects the browser to `redirectUri?access_token=…&refresh_token=…&expires_at=…&expires_in=…&token_type=bearer&state=…` via `window.location.replace` (with an "Open Elo" fallback button if the scheme launch is blocked).
5. The app verifies `state === nonce`, parses the tokens from the query string or fragment, stores them with `persistTokens` in SecureStore, loads bootstrap and lands on Crew gate / onboarding / Today exactly like an email login. Cancelling or dismissing the browser does nothing; errors show `Google sign-in didn't work just now. Try again, or use email and password.` inline.

**Limitations / notes**

- `/auth/mobile` must be deployed on the web origin (production `https://elo-lyart-ten.vercel.app`) — before the web deploy the Custom Tab shows a 404 and cancelling returns quietly. `EXPO_PUBLIC_GOOGLE_AUTH_URL` (or `EXPO_PUBLIC_API_URL`) can point at a local Next.js server for development.
- The standalone APK needs `expo-web-browser` in its native build (added via `expo-web-browser` plugin in `app.json`); Expo Go already bundles it. `expo-auth-session` is JS-only (used only for `makeRedirectUri`).
- A Google account is required for the full flow (the popup/redirect itself needs real Google credentials); the cancel path and invalid-link state can be tested without one.
- The web page itself has no cookie requirement to render; the exchange step needs the Google cookie session just created in the same browser session.
- Still **not** implemented: native Google SDK sign-in (no one-tap / Play Services credential picker), remote push notifications, widgets, offline mode, App Store / Play submission, full-duplex voice streaming.

---

## QA flow (manual / Expo Go)

Use a throwaway account and delete it from **You → Delete account** afterwards.

1. **Sign up** on a fresh account (or sign in with an existing one) → lands on Crew gate if you have no Crew. Also try **Continue with Google** on Sign in / Sign up: cancelling the browser sheet should keep you on the screen with no error; a real Google account should return to the app already signed in (gate / onboarding / Today).
2. **Create a Crew** (copy code/link) — or join with a code. Continue.
3. **Onboarding**: add skills (e.g. Guitar + Reading), edit one skill's days/minutes/time, pick the App language (the UI switches immediately; switch back in You), Start practising.
   - Note: new skills default to Mon–Fri. If you onboard on a Saturday/Sunday, Today is a scheduled rest day ("Enjoy your rest day" + bonus practice). Toggle Sunday on for a skill while onboarding to exercise a full scheduled proof on the same day.
4. **Today**: check the skills strip (tap another skill to switch focus), the action card, and Today's activities (+ Plan creates a skill activity; respond Do it now / later / not today).
5. **Log practice**: minutes + note + optional photo from the library → Save and start proof.
6. **Recorder**: tap record, allow microphone, speak 10–15s, stop, play back, Send to Ollie. Also try **Type it instead** with ≥20 words.
7. **Ollie asks**: play the question, answer by voice or typed (≥8 words), or Skip. Send → receipt.
8. **Receipt**: score or Needs a Crewmate; Proof 5; Ollie note + Hear Ollie; Share Proof Card → choose a quote / write a line → Create & share → native share sheet / Copy link / Copy share text.
   - A proof may legitimately land on **Needs a Crewmate** when Ollie is unsure. A second Crew member (who has submitted today's proof to unlock their feed) can **Vouch** in the Crew feed; then Refresh card on the receipt shows the score.
9. **Skills** → open a skill: Change focus, Edit plan, View global ladder, ladder, practice log, notebook. On Reading: Open Reading → search/add a book, log pages, edit progress.
10. **Crew**: plan a group activity, respond Show up / Do it later / Not coming, check board/league/feed, Cheer/Vouch.
11. **You**: edit profile + App language, save phone + consent + reminders (use a test number; calls stay off unless explicitly configured on the server), toggle reading visibility, sign out/in, delete account.

### Run the static gates

```sh
cd mobile
npx tsc --noEmit                 # TypeScript
npx @expo/agent-cli typecheck    # Expo project typecheck
npx @expo/agent-cli lint         # ESLint (react-hooks + expo config)
npx expo export --platform ios   # Metro production bundle check
```

Root repo (web + shared backend) stays unaffected: `bun run verify` from the repo root.

---

## Architecture

```
mobile/
  app.json                  Expo config (name Elo, scheme elo, plugins: expo-router/audio/font/sharing/secure-store/splash/web-browser)
  src/
    app/                    Expo Router routes (thin screens)
      _layout.tsx           fonts + splash + AuthProvider + root stack + signed-out redirect
      (tabs)/_layout.tsx    session/crew/onboarding guards + custom painted Dock
      (tabs)/index.tsx      Today
      (tabs)/crew.tsx       Crew overview + group activities + feed (Cheer/Vouch/Flag)
      (tabs)/skills.tsx     Skills shelf + add-skill sheet
      (tabs)/you.tsx        Profile, calling, reading visibility, sign out, delete account
      sign-in.tsx / sign-up.tsx  Email/password + Continue with Google (browser handoff)
      auth-callback.tsx     Deep-link landing for the Google handoff redirect
      gate.tsx              Crew gate
      onboarding.tsx        Skills + per-skill schedule + App language
    i18n/                   Language metadata, static dictionaries, translator, I18nProvider, Text/TextInput wrapper
      log.tsx               Practice log + photo picker
      recorder.tsx          Voice (expo-audio) / typed proof recorder + upload
      ollie/[proofId].tsx   Ollie asks: audio question + voice/typed/skip answer
      receipt/[proofId].tsx Score card, Proof 5, feedback, Hear Ollie, Share Proof Card
      skill/[id].tsx        Skill detail: focus, Elo ladder, plan, ladder, log, notebook, Reading summary
      reading/[skillId].tsx Reading books: search/add, log sessions, progress, shelf
      activity-new.tsx      Plan skill or Crew activity sheet
    api/
      contracts.ts          Copy of the shared seam (lib/contracts.ts + mobile auth additions)
      client.ts             API base, bearer/refresh client, error envelope, uploads
      tokens.ts             expo-secure-store token persistence
      endpoints.ts          Typed endpoint wrappers used by screens
      mock.ts               DEV-ONLY fixtures, reached only when EXPO_PUBLIC_MOCK_API=1
    state/auth.tsx          Session restore, bootstrap/refresh, sign in/up/out (+ Google token handoff), delete account
    components/             Painted UI kit (Card, Btn, Chip, Sheet, ProofTiles, OwlMark…), Dock, ActivityCard, PlanEditor, GoogleAuthBlock
    lib/format.ts           Schedule/format helpers, plan input builders, labels, idempotency key
    lib/googleAuth.ts       Browser-handoff Google sign-in: auth session, state nonce, callback token parsing
    theme/tokens.ts         Painted League colors, fonts, radii, hard shadows
    theme/skillTheme.ts     Skill theme/icon mapping
```

### API contract notes

- Base URL: `EXPO_PUBLIC_API_URL` (default `https://elo-lyart-ten.vercel.app`).
- Auth: `POST /api/auth/signup` / `/api/auth/login` with `client: "mobile"` → `signed_in` response with `accessToken`, `refreshToken`, `expiresAt` (Unix ms), `expiresIn` plus profile/crew/needsOnboarding. `POST /api/auth/mobile/refresh` rotates both tokens; `POST /api/auth/mobile/logout` revokes best-effort. Every other request sends `Authorization: Bearer <accessToken>`.
- Google handoff: the web `/auth/mobile` page calls `POST /api/auth/mobile/exchange` with the browser cookie session only (same-origin, no body, no Bearer header) → `MobileSessionTokens { tokenType: 'bearer', accessToken, refreshToken, expiresAt, expiresIn }`; the app reads them from `elo://auth-callback` / `exp://…/--/auth-callback`, verifies the `state` nonce and stores them like a normal login. Web source lives in `app/(public)/auth/mobile/page.tsx`, `components/auth/MobileAuthHandoff.tsx`, `lib/domain/mobileAuthHandoff.ts`.
- 401 → refresh once → retry once; refresh 401 → tokens cleared → sign-in screen.
- Multipart fields: `audio` (`audio/mp4` `.m4a` recording from expo-audio), `photo` (jpeg/png/webp ≤4 MB), `proofCheckinId`, `discardProofId` (re-record after rejection), `typedText`, `durationMs`. `Idempotency-Key` is sent on proof submit/answer.
- Errors use the standard envelope `{ error: { code, message, requestId? } }`; screens surface the server's message where helpful.
- `src/api/contracts.ts` mirrors the shared contract in `lib/contracts.ts` (including the mobile session seam). If the root seam changes, update the copy here too.

### Design system

- Palette: indigo `#1e2a78`, cream `#fbf1de`, paper `#f3e4cb`, marigold `#f6a723`, vermilion `#e4472b`, leaf `#1e7a52`, ink `#1b1a2f`, plus soft tints for cards/pills.
- Type: **Fraunces** (display/headlines/score numerals) + **Instrument Sans** (UI/body), loaded via `@expo-google-fonts/fraunces` and `@expo-google-fonts/instrument-sans`.
- Cards have 2px ink borders and hard offset ink shadows (`boxShadow`), buttons press with a 2px offset, the dock has a raised vermilion Log token, and the Owl is an original geometric SVG mark (no AI-generated faces).

---

## Live verification

The mobile API client was exercised end-to-end against the real bearer backend (local `http://localhost:3117`, commit `c80cedb`):

- Single-user smoke: **38/38 PASS** — mobile signup + token refresh, bootstrap, Crew create, onboarding with per-skill schedules, add skill, select skill, check-in + multipart photo, check-in context, typed proof → Ollie question → answer → receipt, Crew overview, activities create/respond/patch, contact consent + callable flag, Open Library search (8 results), Reading manual/search add + session + progress + privacy, leaderboard, skill overview, logout/refresh revocation, account delete cleanup.
- Two-user smoke: **13/13 PASS** — A proof lands `needs_witness` → B joins Crew, onboards, submits proof → B vouches for A (`resolved: true`, `proofStatus: scored`) → A receipt shows score (3.3), Proof 5 tiles, feedback and 3 share-quote candidates → A creates a Share Card (preview score matches) → public `/share/<cardId>` page returns 200 → receipt reload carries the card → B cheers A (count 1). Both throwaway accounts deleted via `/api/account/delete`.

Re-run against **production** `https://elo-lyart-ten.vercel.app` (mobile commit `7cbc673`): single-user **38/38 PASS** and two-user **13/13 PASS** — including Ollie follow-up question → typed answer → `needs_witness` receipt, Crew vouch resolving to a scored receipt (1.7) with Proof 5 + 3 quote candidates, Share Card creation (`/share/<cardId>` page 200), receipt reload carrying the existing card, and Crew cheer count 1. All throwaway accounts were deleted via the real `/api/account/delete` endpoint. The PC Metro dev bundle for iOS was also requested over the LAN URL and compiled (HTTP 200, 1480 modules, `iOS Bundled`).

### Device screenshots (Expo Go iOS Simulator)

_To be filled in after the Mac iOS Simulator pass: commands used + screenshot paths + pass/fail notes._

Suggested capture command once running on a simulator:

```sh
xcrun simctl io <UDID> screenshot /tmp/elo-mobile-qa/01-today.png
```

---

## Troubleshooting

- **Expo Go says the SDK is unsupported** — update Expo Go from the store; the project uses SDK 58 (`expo ~58.1.5`). `npx @expo/agent-cli status` reports Expo Go compatibility.
- **`Error: Cannot find module 'expo-router/entry'`** — run `npm install` inside `mobile/`.
- **Old bundle after changing env vars** — env vars are inlined at bundle time; restart `npx expo start` (clear cache with `npx expo start -c` if needed).
- **Microphone/photo permissions on a simulator** — first use triggers the iOS permission dialog; if denied, re-enable under Settings → Expo Go, or use the typed/without-photo fallbacks.
- **Session expired** — the app returns to sign-in automatically; sign in again.
- **Calls won't trigger** — calls require a valid E.164 phone, consent, and "Call reminders on" in You, plus server-side `SARVAM_VOICE_CALLS_ENABLED=1`; the app shows the backend's reason (no consent / outside 8:00–21:30 IST window / callback limit).
