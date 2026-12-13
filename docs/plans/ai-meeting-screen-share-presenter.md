# AI Meeting: the agent presents slides by screen sharing

Status: plan only, no code written. Based on a read of `src/lib/ai-meeting/*`, `src/components/ai-meeting/ai-meeting-app.tsx`, `docs/ai-persona-meeting-agent-plan.md` and Recall.ai's docs (Meeting Agent API / Output Media).

## 1. Where things stand

| Today | Evidence |
|-------|----------|
| The agent speaks (ElevenLabs voice through Recall `output_audio`) and writes in the meeting chat. Camera is a still 16:9 JPEG. | `recall.ts` `joinMeeting`, `speakAudio`; `store.ts` `speakInMeeting` |
| Presenter mode only changes the prompt and nudges every 20 s (max 3) with "go on to the next point". It has no deck and no notion of a current slide. | `brain.ts` `systemPrompt`; `store.ts` `armNudge` / `nudgeMeeting` |
| "Share screen" is a stub: type `Approval.kind: "share-screen"`, approve/deny buttons, and the "Not available yet" chips. Nothing ever creates an approval. | `types.ts:75`, `store.ts` `decideApproval`, `ai-meeting-app.tsx` (Persona page, Live tab) |
| Meeting BaaS cannot speak or send live lines, so it will not support this either. | `meeting-bot.ts` `supportsSpeech` |

What Recall offers (verified in its docs): a bot can stream a **webpage you host** as a `screenshare` (or `camera`), set in Create Bot `output_media` or later with `POST /bot/{id}/output_media/`, stopped with `DELETE` and `{ "screenshare": true }`. The page is rendered at 1280x720, 15 fps, in the bot's own browser; changing the page changes what attendees see. Zoom, Google Meet, Teams and Webex are supported. Recommended bot variant `web_4_core` (costs more per minute). The page must be on a public https address, and a short-lived token in its URL is the recommended way to protect it.

## 2. Design

```
Owner builds a deck (Slides tab)  ->  Meeting has deckId, slideIndex, sharing
Bot joins (variant web_4_core when a deck is set)
Presenter engine asks owner to approve "Share deck X"   (Approval kind share-screen, already typed)
  approve -> recall.startScreenshare(botId, stageUrl)   POST /output_media/ {screenshare:{kind:"webpage",config:{url}}}
Stage page  /ai-meeting/stage/<meetingId>/<token>   (public, signed, expiring; polls slide state each second)
Engine: narrate slide i (spoken + chat), question window, then slideIndex++ (state change only; page follows)
Leave / pause / end  -> recall.stopScreenshare + token dies with the meeting
```

1. **Deck model** (stored with the AI Meeting document, per workspace, like personas): `Deck { id, title, slides[] }`, `Slide { id, title, bullets[], image?, notes }`. `notes` is what the agent says for that slide. Images come from the existing persona media store (`media.ts`); only our own uploads or https images are allowed. Meeting gets `deckId`, `slideIndex`, `sharing`.
2. **Stage page** (new public route, `publicRoute`, 1280x720, no chrome, text rendered as React text nodes so slide text can never inject HTML). Reads state from a small signed JSON route; polling every 1 s (Next route handlers have no WebSocket). Token = meeting id + expiry signed with the existing secret (`consent.ts`, same pattern as `hookSignature`), `Cache-Control: no-store`, dead once the meeting ends.
3. **Recall client** (`recall.ts`): `startScreenshare(botId, url)`, `stopScreenshare(botId)`; `joinMeeting` takes an optional `variant` of `web_4_core`. `meeting-bot.ts`: `supportsScreenshare()` is true for Recall only; the UI says so when Meeting BaaS is active.
4. **Approval gate** (matches the plan doc, section 7.2: share screen = approve). The engine creates `Approval { kind: "share-screen", text: "Share 'Deck' (12 slides)" }`; the existing Approve/Deny buttons call `decideApproval`, which now starts the share on approve. Optional "Pre-approve sharing for this meeting" on the Schedule form. Denied = voice and chat only.
5. **Presenter engine** (`store.ts`, replaces the generic nudge for meetings with a deck): speak the slide's `notes` (or have the model rewrite them with the slide in context), wait for speech to finish (estimate from word count, about 2.6 words per second plus a pause), open a question window, answer questions, then advance. `brain.ts` `systemPrompt` gets a "Current slide" block. Only the owner (Live tab) can move slides by hand: Prev, Next, jump, Stop sharing. Attendees cannot, because meeting speech and chat are untrusted (prompt injection).
6. **UI**: Slides tab (deck list, editor, AI draft from an outline or the persona's knowledge); Schedule form picks a deck; the Live tab's "On screen now" placeholder becomes a real slide preview with the controls above; remove the "Not available yet" chips.
7. **Billing and limits**: 4-core bots cost more per minute on Recall; decide whether to pass that on in `billing.ts` (open question below). Deck limits: 60 slides, 2 MB per image, 20 MB per deck.

## 3. Phases

- **P1, working demo (about 3-4 days):** types and store for decks; deck editor (text + image slides); stage page + signed state route; Recall start/stop; approval gate; manual Prev/Next on the Live tab; narration from `notes` with manual advance. Tests as below. This is what you can demo to a customer.
- **P2, hands-free (about 3 days):** auto-advance with the speech-timed engine and question window; model drafts a deck from an outline; "go back to slide N" when an attendee asks (decided by the engine, never executed from attendee text directly); per-slide timing hints.
- **P3 (later):** import PDF/PPTX as slide images; the agent reads what an attendee shares (vision, plan phase 3b); quizzes and attendance tracking.

## 4. Files

New: `src/lib/ai-meeting/decks.ts` (model, validation, store functions), `src/lib/ai-meeting/stage.ts` (token), `src/app/ai-meeting/stage/[id]/[token]/page.tsx`, `src/app/api/ai-meeting/stage/[id]/[token]/route.ts` (public, signed), `src/app/api/ai-meeting/decks/route.ts` and `[id]/route.ts` (owner, `ownerRoute`), `src/components/ai-meeting/decks-tab.tsx`.
Changed: `types.ts` (Deck, Slide, Meeting fields), `recall.ts`, `meeting-bot.ts`, `store.ts` (engine, approval -> share), `brain.ts` (slide context), `ai-meeting-app.tsx` (tabs, Live card, Schedule), `route-coverage.test.ts` expectations if needed, `.env.example` (note on `APP_BASE_URL`).
Before writing Next.js code, read the relevant guide in `node_modules/next/dist/docs/` (project rule in `AGENTS.md`).

## 5. Tests and checks

- `recall.ts`: request bodies for start/stop screenshare and the `web_4_core` variant, with the injected `fetch` (no network).
- Stage token: valid, wrong meeting, expired, ended meeting; another workspace cannot read the state.
- Store: deck validation and limits; approval approve -> share started, deny -> not; leave/pause/end -> share stopped.
- Engine with fake timers: narrates, waits, asks, advances once; attendee text never moves a slide.
- `npx tsc --noEmit -p .`, `npx vitest run src/lib/ai-meeting`, route coverage test, then a live check: dev server behind a tunnel (`MEETING_WEBHOOK_BASE_URL`), a real Meet or Zoom call, screenshot of the shared slide.

## 6. Risks and open questions (verify before P1 is called done)

1. Whether `output_media` works at runtime on a bot created without `web_4_core`; if not, every deck meeting must be created with it (cost).
2. How Recall's webpage audio interacts with the existing silent `automatic_audio_output` + `output_audio` voice. The plan keeps using `output_audio` and does not play audio from the page; confirm there is no clash.
3. Local development: the bot's browser cannot reach `localhost`, so the stage page and its state route need a public https address (tunnel).
4. Pricing: whether to add a per-minute surcharge for sharing meetings.
5. Meeting BaaS: no support; the UI must say so instead of failing silently.
6. Recorded meetings: the shared slides become part of the recording; the existing recording notice already covers it, but confirm wording.

## 7. Status (updated 2026-12-10)

Built and covered by tests (`npx vitest run --pool=forks --no-file-parallelism --isolate=false src/lib/ai-meeting`): P1 (decks, stage page, signed state route, Recall start/stop, approval gate, slide controls), P2 (hands-free engine, per-slide timing, go back to a shown slide, AI-drafted decks), P3 text import (.pptx titles, bullets, speaker notes), slide quiz questions with graded answers (answer key per slide, results in Summaries), attendance including listen-only people (join/leave events), attendee screen-share awareness (the AI says it cannot see it).

Open, by section 6:
1. Recall page audio vs the spoken voice: only a real call shows it. If the voice is refused while sharing, the Live tab now says so (`voiceError`); the chat line still goes out.
2. A bot made without `web_4_core`: moot while deck meetings always get it; the screen share error is shown if Recall refuses.
3. PDF import: needs a package that can read PDF text (for example `pdfjs-dist`); not installed, install needs approval.
4. Reading what an attendee shares: needs a live video feed from Recall plus a vision model; not built. The AI only knows someone is sharing and says it cannot see it.
5. Pricing of the bigger bot: no surcharge added in `billing.ts`.
