# AI Persona Meeting Agent: Implementation Plan

Goal: an AI agent that joins business meetings, training sessions and video calls as a **consented persona** (a specific person's voice, face, mannerisms and knowledge), understands the conversation and the shared context, and talks and reacts in real time. Sold as a Tool Library app inside Cluvex, per reseller workspace, metered with Build Credits.

Date of this plan: 2026-12-08. Vendor facts below come from public docs and articles read on that date; re-check pricing and limits before committing.

---

## 0. Decisions up front

| # | Decision | Why |
|---|----------|-----|
| D1 | **Personas are consent-gated.** Only (a) the account holder's own likeness/voice, (b) a person who has given verified, revocable consent, or (c) an original/fictional character. No celebrities, politicians, or any real person without consent. | Legal (see section 9), vendor terms (HeyGen needs a consent video, ElevenLabs professional clones need verification) and fraud risk. This is also the feature that lets you sell to enterprises. |
| D2 | **Always disclosed.** The agent joins with a visible name such as "Priya (AI)" plus a spoken one-line intro. Not configurable off. | EU AI Act Art. 50 applies since 2 Aug 2026 (AI interaction + deepfake disclosure, fines up to EUR 15M or 3% of turnover). India's IT Rules amendment on synthetic media took effect 20 Feb 2026. You operate in both markets. |
| D3 | **Compose, don't build models.** Orchestrate: meeting-bot API + realtime voice/LLM + voice clone + hosted real-time avatar. Do not train lip-sync or diffusion models in v1. | Solo/small team; time-to-market. Every layer sits behind an adapter so any vendor can be swapped. |
| D4 | **Realtime worker is a separate service**, not inside Next.js. Cluvex keeps control plane, UI, billing, consent, storage. | Next route handlers are wrong for long-lived WebSocket/WebRTC media. Cluvex already uses this pattern for Dograh (voice) and Open-Higgsfield (video). |
| D5 | **Reuse the Agent Center runtime** (`src/lib/agents/*`) for the persona's brain. | You already have prompt assembly (role, guardrails, SOPs, memory), approval tiers (`gateAction`), run logging and caps. Do not write a second agent system. |
| D6 | **Recommended v1 stack:** Recall.ai Output Media (meeting join) + LiveKit Agents (realtime pipeline) + a hosted avatar plugin (HeyGen LiveAvatar / Tavus / Anam, whichever wins your bake-off) + ElevenLabs or Cartesia voice. Fallback: Dograh (already in your repo) for audio-only personas. | Recall's Output Media streams a web page as the bot's camera and plays audio into Zoom, Meet, Teams and Webex; LiveKit published a Recall integration (Nov 2026) with avatar plugins. |

---

## 1. What the codebase already gives you

Findings from `E:\Adoll\cluvexfunnel` (Next.js 16, React 19, InsForge backend, Node 22):

| Area | Where | Reuse |
|------|-------|-------|
| Voice agent product | `src/lib/ai-voice/{dograh,supervisor,account}.ts`, `src/app/api/ai-voice/{session,status}`, `src/components/ai-voice/ai-voice-shell.tsx`; Dograh repo at `E:\Adoll\dograh-voice-agent` | Pattern for a supervised sibling service, SSO cookie hand-off, status checks, framed UI. Dograh handles telephony voice agents, not video. |
| Provider keys | `src/lib/voice-keys/{catalog,store,sip-store}.ts`, `/api/voice-keys/*` | Per-workspace encrypted provider credentials with verify/test. Add Recall, avatar and meeting-platform providers here. |
| AI video | `src/lib/ai-video/*`, `open-higgsfield/`, `FAL_KEY` | Pre-rendered video only; useful for avatar training clips and intro videos. Not real-time. |
| Agent Center | `src/lib/agents/{runtime,store,policy,duties,tools,tool-defs,types}.ts` | `resolveAgent(slug)`, `assemblePrompt`, `gateAction`, `recordAgentRun`, connectors (MCP/app/plugin tools), approval tiers, memory files, caps. This is the brain. |
| Credits and quotas | `src/lib/credits/{meter,store}.ts`, `src/lib/workspace-quota.ts` | `metered(ws, tool, run, {units})` charges before work and refunds on failure; `DEFAULT_PRICES` map; per-plan quotas. Needs a per-minute variant (see 6.4). |
| Multi-tenancy | `ownerRoute`, `publicRoute`, `workspaceDoc`, `ambientDoc`, `docIO` | Mandatory wrappers; `route-coverage.test.ts` enforces them. |
| Scheduling | `src/lib/cron/tick.ts`, `/api/cron/tick` | Upcoming-meeting dispatch, retries, cleanup. |
| STT | `STT_BASE_URL`, `WHISPER_*` env | Batch transcription for post-meeting summaries. Live STT should come from the realtime provider. |
| Catalogue and nav | `src/lib/tool-library/catalogue.ts` (group `voice`), `src/lib/nav/registry.ts` | Add the app card and sidebar entry. |
| Webinars | `src/lib/webinars/*` | Model for scripted/timed sessions; reuse for "training" mode scripts. |
| Deploy | `Dockerfile` (single Next image), `deploy/docker/docker-compose.prod.yml`, Jenkins CD | Add one more service for the worker. |
| Providers | env: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `OMNIROUTE_*`, `FAL_KEY` | LLM choice already abstracted (`src/lib/agents/provider.ts`, `model.ts`). |

Gaps (nothing exists today): WebRTC/LiveKit, meeting-platform integration, avatar rendering, voice cloning flow, consent records, live-session state, per-minute metering, a public "room" page for Recall to stream.

---

## 2. Architecture

```
                         Cluvex (Next.js 16)  CONTROL PLANE
 Owner UI /ai-meeting-agent  --  personas, consent, knowledge, meetings, transcripts, billing
        |                              |                                |
        | (ownerRoute)                 | (cron tick)                    | (signed webhooks)
        v                              v                                v
  /api/ai-persona/*          dispatch upcoming meetings         /api/webhooks/recall
        |                                                                ^
        |  create session + short-lived token                            |
        v                                                                |
 +-------------------+     join bot (meeting_url, output_media)    +-----+----------+
 | Session service   | -----------------------------------------> |  Recall.ai bot |
 | (persona-worker)  |                                            |  in Zoom/Meet/ |
 |  LiveKit Agent    | <---- participant audio + transcript ----  |  Teams/Webex   |
 |  per session      |                                            +-----+----------+
 |                   |  agent audio + avatar video                       ^
 |  STT -> Brain ->  | ----> avatar vendor (lip-sync, expression) -------+
 |  TTS(clone) ->    |        rendered into /pm/[sessionId] web page,
 |  Avatar           |        which Recall streams as camera + mic
 +---------+---------+
           | tool calls / memory / approvals
           v
   Cluvex Agent runtime (resolveAgent, gateAction, recordAgentRun) + InsForge storage
```

Key points:
- **Meeting join**: Recall.ai bot per meeting. `output_media.camera = { kind: "webpage", url: "https://<cluvex>/pm/<sessionId>?t=<token>" }`. That web page connects to the LiveKit room, renders the avatar video, and plays the agent audio; Recall captures and pushes it into the call. Recall's real-time transcript websocket also gives you who-said-what.
- **Realtime loop** (LiveKit Agents): VAD/turn detection, streaming STT, LLM, streaming TTS (cloned voice), avatar plugin. One agent process per live session.
- **Brain** = Cluvex Agent Center agent (slug `persona-<id>`) so guardrails, SOPs, memory and approval tiers apply unchanged.
- **Zoom-native option later**: Zoom RTMS and Recall "Direct Connect" for lower latency on Zoom.

### 2.1 Latency budget (target p50 under 1.5 s from end of user speech to avatar mouth moving)

| Stage | Budget |
|-------|--------|
| End-of-turn detection | 200-400 ms |
| Streaming STT final | 100-200 ms |
| LLM first token (small/fast model, cached persona prompt) | 300-500 ms |
| TTS first audio chunk | 150-300 ms |
| Avatar first frame (vendors quote roughly 300 ms) | 300 ms |
| Meeting-bot hop (Recall to platform) | 100-300 ms |

Rules: stream everything; use a fast model for conversational turns and escalate to a stronger model only for tool/RAG answers (play a short filler like "let me check that" while it runs); allow barge-in (user interrupts and the agent stops within 300 ms).

---

## 3. Persona model: "any personality, voice, movement, gesture"

A **Persona** is a bundle of five layers. Each layer has a v1 implementation and a later upgrade.

| Layer | v1 | Later |
|-------|----|-------|
| **Identity and style** (how they talk, opinions, vocabulary, decision rules) | Structured profile + 20-50 sample utterances/emails/transcripts the owner uploads; distilled into the agent's Role/Instructions; style check (reuse the pattern in `src/lib/social/*/voice/{learn,check}`) | Fine-tuned or few-shot style adapters per persona; automatic drift evals |
| **Knowledge** | Uploaded docs, URLs, past meeting transcripts into per-persona retrieval store; Agent Center "memory files" for facts | Live CRM/Drive/Calendar connectors through the existing Connectors (MCP/app tools) |
| **Voice** | Vendor voice clone from 1-3 min (instant) or 30+ min (professional) of consented audio; verification step; language list | Multilingual, emotion/pace control, own TTS (e.g. open-source) for cost |
| **Face and look** | Vendor avatar from a consented 2-min video or photo (HeyGen, Tavus, Anam style flows); background/outfit presets | 3D/Gaussian avatars; custom render stack |
| **Movement and gesture** | Vendor-driven: idle micro-motion, blinking, head nods, listening vs speaking states, emotion tags from the LLM (`[smile]`, `[nod]`, `[concern]`) mapped to vendor expression controls | Half/full-body avatars, pointing at shared slides, scripted gesture library, open-source stack (MuseTalk/LivePortrait-class) on your own GPUs |

Honest scope note: today's real-time avatars give convincing face, lip-sync, head movement and expression. Rich full-body gestures on demand are limited and vendor-specific; plan them as Phase 5 and validate in the bake-off (task P0.2) before promising them to customers.

**Persona types** (enforced in the data model):
1. `self`: the signed-in account holder. Consent captured by a live liveness check plus recorded statement.
2. `authorized`: another real person. Requires their own consent flow (emailed link, recorded statement, ID/liveness check), can be revoked at any time, which disables the persona immediately.
3. `fictional`: original characters and brand mascots the workspace owns. No resemblance checks beyond a content filter.

Blocked: any persona whose name/face/voice matches a public figure (name denylist and vendor face-match where available), anyone under 18, any request that asks the agent to claim to be human or to be the real person.

---

## 4. Understanding context

Four context sources, assembled into the prompt each turn by `assemblePrompt`:

1. **Meeting brief** (before the call): purpose, agenda, attendees, goal, "must say / must not say", allowed commitments. Created in the UI or pulled from the calendar invite.
2. **Live conversation**: rolling transcript with speaker labels from Recall's real-time transcript; short-term window plus a running summary (summarize every N turns to keep latency flat).
3. **Shared content**: when someone shares a screen or slides, grab periodic frames (Recall video stream) and describe them with a vision model; store as "on screen now" context. Phase 3.
4. **Persona knowledge and memory**: retrieval over uploaded docs and past meetings; durable facts written to the persona's memory file through the existing Agent Center memory mechanism, not an ad-hoc store.

Behaviours the brain must handle (each gets an eval, see section 10):
- Turn-taking: don't answer when addressed to someone else; answer when addressed by name; wait on pauses; polite interruption handling.
- Role awareness: facilitator, presenter, trainer, participant, note-taker (modes in section 5).
- Uncertainty: "I don't have that in front of me, I'll follow up in writing" instead of inventing figures.
- Commitments: any promise, price, date, or contract language is a **gated action** (see 7.2); the agent defers to the human.

---

## 5. Meeting modes

| Mode | Behaviour | Notes |
|------|-----------|-------|
| **Attend and answer** (business meetings) | Listens, speaks when addressed or when the brief says to, follows agenda, posts summary and action items afterwards | Default; Phase 2 |
| **Presenter / trainer** | Walks through a scripted deck or curriculum, shares slides (rendered into the Recall camera page or Recall screenshare), pauses for questions, quizzes attendees, tracks who answered | Phase 3; reuse webinar timeline model in `src/lib/webinars/shared.ts` |
| **Interviewer / role-play** (sales, support, language practice) | Plays a defined scenario, scores the human participant against a rubric, produces feedback report | Phase 4 |
| **Silent note-taker with on-demand voice** | Listens by default; speaks only when summoned by name or chat command | Lowest risk; good first customer demo |

Chat integration: the bot can also read and post meeting chat (links, summaries). Posting chat messages goes through `gateAction`.

---

## 6. Components to build in this repo

### 6.1 Data model (documents via `workspaceDoc`/`ambientDoc`, InsForge tables for relational parts)

```
persona            id, workspaceId, kind(self|authorized|fictional), name, status(draft|pending_consent|active|suspended|revoked),
                   agentSlug, voiceRef{vendor,id,verifiedAt}, avatarRef{vendor,id,verifiedAt}, languages[], style{...}, createdBy, createdAt
consent_record     id, personaId, subjectName, subjectEmail, method(liveness|link|signed), statementMediaKey, livenessResult,
                   scope{voice,face,topics,platforms,expiresAt}, grantedAt, revokedAt, ipHash
persona_knowledge  id, personaId, kind(doc|url|transcript), storageKey, textChunks[], embeddingRef, addedAt
meeting_session    id, personaId, platform, meetingUrl, mode, brief{...}, recallBotId, livekitRoom, state(scheduled|joining|live|ended|failed),
                   startedAt, endedAt, minutesBilled, creditKey
session_event      sessionId, t, type(utterance|tool|gate|disclosure|error), speaker, text, meta   (transcript + audit trail)
session_artifact   sessionId, kind(summary|actions|recording|report), storageKey
```

Private media (consent statements, recordings) go to the private files store (`src/lib/files/private-store`, `PRIVATE_FILE_RETENTION_DAYS`, `FILES_ENC_KEY`), never the public uploads bucket.

### 6.2 Server code (new `src/lib/ai-persona/`)

| File | Responsibility |
|------|----------------|
| `types.ts`, `store.ts` | Types above; CRUD with workspace scoping |
| `consent.ts` | Consent flow state machine, link tokens, revoke, expiry; refuses activation without a valid record |
| `voice.ts` | Vendor adapter interface `VoiceProvider { createClone, verify, ttsStream, delete }` + ElevenLabs/Cartesia implementations; reads keys via `voice-keys/store` |
| `avatar.ts` | `AvatarProvider { createAvatar, startSession, sendAudio, setExpression, stop }` + first vendor implementation chosen in P0.2 |
| `brain.ts` | Wraps `resolveAgent`, `assemblePrompt`, `recordAgentRun`; builds turn context (brief + rolling summary + retrieval + screen description) |
| `retrieval.ts` | Chunk/embed/search persona knowledge |
| `meeting.ts` | Create session, mint tokens, start/stop, state machine, dispatch from cron |
| `recall.ts` | Recall API client: create bot, set `output_media`, leave call, fetch transcript; webhook signature verification |
| `billing.ts` | Per-minute metering wrapper (6.4) |
| `disclosure.ts` | Builds the bot display name, spoken intro, periodic reminder text, chat notice; used by `meeting.ts` |
| `supervisor.ts`, `worker.ts` | Same shape as `ai-voice/supervisor.ts`: health check + local auto-start of the worker in dev |

### 6.3 API routes (`src/app/api/ai-persona/...`, all `ownerRoute` unless noted)

```
POST/GET   /api/ai-persona/personas                 create / list
GET/PATCH/DELETE /api/ai-persona/personas/[id]
POST       /api/ai-persona/personas/[id]/voice      upload samples, create clone
POST       /api/ai-persona/personas/[id]/avatar     upload consented video/photo
POST/GET   /api/ai-persona/personas/[id]/knowledge
POST       /api/ai-persona/personas/[id]/consent    start consent flow
POST       /api/ai-persona/personas/[id]/revoke
GET        /api/ai-persona/consent/[token]          publicRoute: subject-facing consent page API (rate limited)
POST/GET   /api/ai-persona/meetings                 schedule / list
POST       /api/ai-persona/meetings/[id]/start|stop|say   (say = operator-injected line)
GET        /api/ai-persona/meetings/[id]/transcript|artifacts
POST       /api/ai-persona/live/[id]/token          internal: worker token mint (HMAC, short TTL)
POST       /api/webhooks/recall                     publicRoute: signature-verified bot events
GET        /api/ai-persona/status                   worker + vendor health (like /api/ai-voice/status)
```

Add each new route to whatever `route-coverage.test.ts` expects and keep `ownerRoute`/`publicRoute` wrappers.

### 6.4 Per-minute billing

`metered()` charges once before the work. A meeting is long-running, so add `meteredSession` in `src/lib/credits/meter.ts`:
1. Pre-authorize N minutes (default 15) with `charge(...)` using key `persona-minute:<sessionId>`.
2. Worker heartbeats every 60 s to `meeting.ts`, which charges the next minute; if the balance hits zero the agent says a short wrap-up line and leaves.
3. On early end, `refund` unused minutes. On failure before join, refund all.
4. Add prices to `DEFAULT_PRICES`: `persona-minute`, `persona-voice-clone`, `persona-avatar-create`, `persona-knowledge-index`. Add quota rows (concurrent sessions, minutes/day) to the plan presets in `src/lib/admin/access.ts`.
5. Set credit prices from measured vendor cost per minute (avatar + STT + LLM + TTS + Recall) with margin; gather real numbers in P0.

### 6.5 UI (`src/app/(console)/ai-meeting-agent/*`, `src/components/ai-persona/*`)

- **Personas**: list, create wizard (type, style questionnaire, voice upload, avatar upload, knowledge upload, consent step, test call).
- **Test room**: talk to the persona in the browser (LiveKit room) before sending it to a real meeting; shows latency, transcript, expression events.
- **Meetings**: schedule (paste meeting URL or connect calendar), brief editor, mode, live view (transcript, "say this", pause/kick), post-meeting summary and action items.
- **Consent**: public page for the subject (record statement, liveness), status badges, revoke button.
- **Compliance**: disclosure preview, audit log export.
- Public room page `src/app/pm/[sessionId]/page.tsx`: minimal, no chrome, renders avatar video and plays audio; token-gated; this is what Recall streams. Add to the allowed paths in `src/proxy.ts`.
- Use existing CSS variables (`--accent`, `--bg-panel`) per `CLAUDE.md`; gate browser-only state behind a mounted flag.
- Catalogue: add `{ key: "ai-meeting-agent", group: "voice", ... }` to `src/lib/tool-library/catalogue.ts` and an app entry in `src/lib/nav/registry.ts`.

### 6.6 Worker service (`persona-worker/` new top-level folder, or separate repo like `dograh-voice-agent`)

- LiveKit Agents (Python, which has the widest plugin coverage; Node also exists) with: STT plugin, LLM via your existing OmniRoute/Anthropic/OpenAI keys, TTS plugin (cloned voice), avatar plugin.
- Fetches persona config + a scoped token from Cluvex; calls back `brain.ts` for gated actions and memory writes.
- Dockerfile + entry in `deploy/docker/docker-compose.prod.yml`; Jenkins stage to build it; env vars in `.env.example` and `deploy/production.env.example`.
- Needs LiveKit server (LiveKit Cloud to start; self-host later).

### 6.7 Provider keys (extend `src/lib/voice-keys/catalog.ts`)

Add providers: `recall`, `livekit` (url, api key, secret), one avatar vendor (`heygen-liveavatar` | `tavus` | `anam`), `cartesia` (if used). Keep per-workspace BYO-key option, plus a platform-level key mode for resellers who resell the credit pricing.

---

## 7. Safety, consent and control

### 7.1 Consent and identity
- Capture: recorded statement ("I, <name>, authorize ..."), liveness check, scope (voice/face, topics, platforms, expiry), stored encrypted.
- Vendor-side verification must pass before a clone/avatar becomes `active`.
- Revocation: immediate; kills live sessions, deletes vendor voice/avatar, tombstones the persona.
- Quarterly re-consent reminder for `authorized` personas.

### 7.2 Gated actions (use `gateAction` tiers)
| Action | Default tier |
|--------|--------------|
| Answer from approved knowledge | auto |
| Post chat message / share link | auto with log |
| Share screen / open document | approve |
| State price, discount, date, legal/contractual or financial commitment | **blocked live: defer to human**, log as follow-up |
| Send email or create CRM/task after the call | approve |
| Say anything outside the brief's allowed topics | refuse politely + log |

### 7.3 Operator controls
Live "pause agent", "take over" (mutes agent, human speaks), "kill session"; auto-leave on silence or if asked "are you a human?" and the brief forbids answering (the agent must answer honestly that it is an AI).

### 7.4 Abuse prevention
Rate limit persona creation; block personas whose name/voice matches denylist; per-workspace caps; reseller KYC already exists (`src/lib/kyc`), require it before enabling `authorized` personas; audit everything via `recordAudit`.

---

## 8. Phased delivery (solo developer assumption; adjust if you add people)

| Phase | Weeks | Deliverable | Exit criteria |
|-------|-------|-------------|---------------|
| **P0 Spikes** | 1-2 | (1) Recall bot joins a Google Meet and streams a test web page with audio; (2) avatar vendor bake-off (2-3 vendors) on your own persona clip: latency, lip-sync, expression control, price per minute, regional latency from India/EU; (3) LiveKit agent talking in browser with cloned voice; (4) measure end-to-end latency | Written go/no-go and chosen vendors; real cost per minute known |
| **P1 Personas and test room** | 3-5 | Data model, consent flow, voice clone + avatar creation, knowledge upload and retrieval, brain wired to Agent Center, browser test room, credits per minute, provider keys, catalogue card | A persona can be created, consented, and chatted with in the browser at p50 under 2 s |
| **P2 Meeting join (audio + avatar)** | 6-8 | Recall integration, `/pm/[id]` room page, schedule/start/stop, disclosure, live transcript, post-meeting summary and action items, cron dispatch, webhooks, operator controls | Persona attends a real Meet and Teams call, answers questions, discloses itself, bills per minute |
| **P3 Context and training mode** | 9-11 | Screen-share vision context, rolling summaries, deck/curriculum presenter mode, quizzes and attendance tracking, chat posting, Zoom support, Webex | Runs a 30-minute scripted training with Q&A without human help |
| **P4 Role-play and analytics** | 12-13 | Interviewer/sales role-play with rubric scoring, session analytics, exports, reseller white-label settings | Feedback report generated per participant |
| **P5 Advanced presence** | 14+ | Full/half-body avatars and gesture library, multilingual live translation, optional self-hosted lip-sync on GPU for cost, Zoom RTMS direct connect | Cost per minute reduced; new gesture set validated |
| **Hardening (continuous)** | | Load tests (concurrent sessions), failover between vendors, red-team on impersonation, privacy review | See section 10 |

Realistic total to a sellable v1 (end of P2): roughly 8 weeks of focused work, assuming vendor bake-off confirms the stack.

---

## 9. Legal and compliance checklist (not legal advice; get counsel before launch)

- **EU AI Act Art. 50** (applies since 2 Aug 2026): disclose AI interaction; deepfake disclosure covers AI-generated audio/video resembling a real person even without intent to deceive; machine-readable marking for generated content has a transition to 2 Dec 2026 for systems already on the market. As an operator selling to EU customers you are likely both provider and deployer. Build disclosure and marking in from day one.
- **India IT Rules amendment (synthetically generated information)**, effective 20 Feb 2026: labelling and metadata duties for intermediaries and synthetic content; covers voice clones and face-swaps. Keep labels and metadata on any recordings you store or export.
- **Recording and consent to be recorded**: announce recording, store consent per attendee jurisdiction (two-party consent states, GDPR, India DPDP Act). Recall can send a consent chat message.
- **Biometric data** (face/voice): treat as sensitive; encrypt, minimize, retention limits, deletion on revoke (GDPR Art. 9 in the EU; DPDP in India).
- **Platform terms**: Zoom/Meet/Teams bot policies. Bots joining as a labeled participant are the supported route; impersonating a real user's account or virtual-camera tricks can breach terms and are not in this plan.
- **Vendor terms**: each voice/avatar vendor has its own consent and acceptable-use rules; mirror them in your onboarding.
- Update your own Terms/Privacy, add an AI-use disclosure for resellers' end customers.

---

## 10. Testing and evaluation

- **Unit (Vitest)**: consent state machine, revoke, token minting, billing minute accounting and refunds, disclosure builder, gate decisions, webhook signature checks. Follow the `__tests__` convention in each `lib/` folder.
- **Route coverage**: new routes pass `route-coverage.test.ts`.
- **Contract tests**: each vendor adapter against recorded fixtures; one live smoke test per vendor in CI (nightly).
- **Conversation evals**: scripted multi-speaker transcripts scoring turn-taking (should/shouldn't speak), grounding (no invented numbers), refusal of out-of-scope commitments, persona style similarity, honest "I am an AI" answers. Run on every prompt/model change.
- **Latency SLOs**: p50 under 1.5 s, p95 under 3 s end-to-end; alert on regression.
- **Load**: N concurrent sessions per worker; define cap per plan.
- **Red team**: attempts to make a persona claim to be human, to impersonate without consent, to leak other workspaces' knowledge, prompt injection through meeting chat or shared slides (treat all meeting content as untrusted data).
- **Manual**: real calls on Meet, Teams, Zoom with 3+ participants, noisy audio, accents, Hinglish/Indian-English and EU languages.
- Before finishing any change: `npx tsc --noEmit -p .` and relevant `npx vitest run <path>`; UI checked in the dev server (per `CLAUDE.md`).

---

## 11. Cost and unit economics (fill in during P0)

Per live minute = Recall bot + avatar vendor + STT + LLM tokens + TTS + LiveKit bandwidth/agent compute. Avatar rendering is normally the largest line. Gather actual numbers in P0, then:
- set `persona-minute` credits so margin holds at the highest-cost vendor path;
- cap concurrency per plan; offer an audio-only (no avatar) tier at a fraction of the price using Dograh-style voice;
- consider caching persona prompts and using a small model for chit-chat turns;
- long term, self-hosted lip-sync on rented GPUs becomes cheaper above a usage threshold (P5).

---

## 12. Risks and mitigations

| Risk | Mitigation |
|------|-----------|
| Avatar vendors' latency/quality differ by region | P0 bake-off from India and EU; adapter interface to switch |
| Misuse for fraud or impersonation | D1/D2, consent records, KYC gating, audit, vendor-side verification, kill switch |
| Meeting platforms change bot rules | Recall abstracts platforms; keep a fallback to audio-only join |
| Agent says something wrong or commits the business | Gated actions, brief-bounded topics, human take-over, post-call review queue |
| Long sessions: cost runaway | Per-minute metering, hard caps, auto-leave on zero credits or idle |
| Next.js not suited to realtime | Separate worker (D4) |
| Biometric data breach | Encryption at rest (`FILES_ENC_KEY`), minimal retention, per-workspace isolation, delete on revoke |
| Scope creep ("any movement and gesture") | Gesture roadmap only after P0 proves what vendors support |

---

## 13. Open questions for you

1. Primary customer: resellers who deploy personas for their clients (fits Cluvex), or end businesses directly?
2. First persona type to ship: the customer's own digital twin, or a fictional branded trainer/sales rep (fastest and lowest consent burden)?
3. Platforms required first: Google Meet, Zoom, Teams?
4. Languages: English only at launch, or Hindi/Hinglish and European languages from day one?
5. Budget ceiling per live minute, and willingness to pay vendor costs up front vs BYO keys?
6. Hosting: LiveKit Cloud and Recall cloud to start (fastest), or self-hosted from the beginning?

## 14. Immediate next steps (this week)

1. Create Recall.ai and LiveKit Cloud test accounts; add the keys to `.env.local` (never commit).
2. Run P0.1: bot joins a Meet and streams a blank page with a tone.
3. Pick 2-3 avatar vendors; record one consented 2-minute clip of yourself; run the bake-off.
4. Add `persona-minute` and related prices to `DEFAULT_PRICES` and the catalogue card as "Coming soon".
5. Create the Agent Center agent template for personas (role, guardrails, "never commit, always disclose" global policy) so every persona inherits it.
