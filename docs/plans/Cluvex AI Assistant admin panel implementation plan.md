# Cluvex AI Assistant admin panel implementation plan

28 Dec 2026 · @Tanmoy Mondal

This plan adds three missing pieces: an admin view for plan limits and usage, streaming replies, and server-side voice input. Build metering first, because the other two add model and speech cost that needs a cap.

Assumption: the assistant already takes text, calls tools and uses browser voice. The Cluvex code has not been reviewed, so table, route and file names here are proposals.

## What RevenYou does

Observed on revenyou.in/dashboard (assistant name: Blue) from the screen and the browser code. No message was sent, so reply timing and server-side enforcement were not tested.

| Area | Observed | Use in Cluvex |
| --- | --- | --- |
| Backend | Convex functions: assistant plan and usage, voice speak, chats list, get, save, remove | Map each to a Cluvex API route |
| Daily limit | Badge shows 5/10 left today, turns red below 3, and the page blocks sending at 0 | Same badge, but enforce on the server |
| Reply flow | One request returns a reply and an action (ask, edit or run); the browser then runs the tool and shows step labels. No token streaming found | Stream the reply and the steps |
| Voice input | Browser speech recognition only, stops after 2.5 seconds of silence; otherwise asks the user to use Chrome | Server fallback goes beyond RevenYou |
| Voice output | Server returns MP3; browser voice is the fallback | Keep this two-level pattern |
| Languages | Hindi (hi-IN) and English (en-IN) toggle | Same toggle |
| Tools | Find leads, AI audit, WhatsApp messages, sales pipeline, daily summary, plus builder tools | Reuse existing Cluvex apps |
| Admin side | Not visible from this account | The admin design below is new |

Build from this behaviour only. Do not copy their code, name, text or artwork.

## Plan limits and metering

A limit is resolved in this order: reseller override, then plan limit, then global default.

| Table | Key fields |
| --- | --- |
| ai\_plan\_limits | plan\_id, daily\_messages, monthly\_messages, daily\_stt\_seconds, daily\_tts\_chars, enabled |
| ai\_limit\_overrides | reseller\_id, same limit fields, expires\_at, reason, set\_by |
| ai\_usage\_events | request\_id (unique), reseller\_id, kind (chat, stt, tts, tool), status, tokens, audio\_seconds, chars, model, est\_cost\_inr, latency\_ms, created\_at |
| ai\_usage\_daily | reseller\_id, usage\_date, totals per kind, est\_cost\_inr |
| ai\_admin\_audit | admin\_id, action, before, after, created\_at |

Rules:

1. Reserve quota in one atomic database step before calling a model, so two tabs cannot both use the last message.
2. Mark the event committed on success. Refund it if the provider fails before any output.
3. Reset daily counts at midnight Asia/Kolkata.
4. Return HTTP 429 with limit, used and reset time when quota is finished.
5. Trim chat history on the server so one long chat cannot inflate cost.

Proposed starting limits, to be changed from the panel: free trial 10 messages a day (what the RevenYou account shows), paid 50 a day.

## Admin panel

Add an AI Assistant section to the existing Admin Dashboard, admin-only, with the same 3-minute idle sign-out.

| Screen | Contents |
| --- | --- |
| Overview | Messages today and this month, active resellers, estimated cost, error rate, how many hit their limit |
| Plan limits | One editable row per plan, with an on/off switch |
| Reseller usage | Search, filter by plan and date, used against limit, cost, last active, CSV export |
| Reseller detail | Daily chart, tool breakdown, set or remove an override, pause access |
| Settings | Global on/off switch, default limits, chat model, speech providers, monthly cost alert |
| Audit log | Every limit or setting change, with old and new values |

Routes, all under /api/admin/ai-assistant:

- GET and PUT /limits
- GET, PUT and DELETE /overrides/:resellerId
- GET /usage/summary, /usage/resellers, /usage/resellers/:id, /usage/export
- GET and PUT /settings
- GET /audit

The usage screens show counts and cost only, not chat text.

## Streaming replies

Use one POST /api/assistant/chat route that answers with server-sent events. The browser reads it with fetch and a stream reader, since EventSource cannot send a POST.

| Event | Payload |
| --- | --- |
| meta | request\_id, remaining quota |
| delta | next piece of reply text |
| action | tool name and inputs |
| step | progress label while a tool runs |
| done | final result, token usage |
| error | code and a safe message |

- Define the Cluvex tools as model tools, so reply text streams as text and the action arrives as a structured tool call.
- Check the tool inputs on the server before running anything. Ask for confirmation before anything is sent to a customer.
- Add a Stop button. Cancelling must also abort the model request, and tokens already produced still count.
- Send a heartbeat every 15 seconds and set Cache-Control: no-cache, no-transform. Test through Cloudflare and Caddy on cluvex.in, not only on localhost.
- Speak the reply sentence by sentence, so audio starts before the full text is done.

## Server-side voice input

1. If the browser has speech recognition, keep using it.
2. If it is missing or fails to start, record with MediaRecorder (WebM/Opus, or MP4 on Safari).
3. Stop after 2.5 seconds of silence or at 60 seconds.
4. Upload to POST /api/assistant/transcribe. Require sign-in, check file type and size (10 MB cap), and check the speech quota.
5. The server sends the audio to a speech-to-text provider and returns the text.
6. Show the text in the input box for review, then send it as a normal message.

Keep provider keys on the server and delete audio after transcription. Ask for microphone permission only when the user taps the mic, and tell users audio goes to a third-party service (needed for European users).

Choose the provider by testing about 30 real Hinglish, Hindi and English clips on accuracy, delay and cost. Candidates: Sarvam AI, Deepgram, OpenAI and Google Speech-to-Text.

## Build order and done criteria

| Phase | Work | Done when |
| --- | --- | --- |
| 0. Code check | Find the current chat route, auth, plan records and database | Names in this plan match the code |
| 1. Metering | Tables, limit resolver, atomic reserve and refund | Parallel requests cannot exceed a limit |
| 2. Admin panel | Routes and screens, audit log | A limit change applies on the next message; non-admins get 401 or 403 |
| 3. Streaming | Event route, client reader, Stop button | Text appears progressively on cluvex.in; cancel stops the model call |
| 4. Voice fallback | Recorder, transcribe route, provider | Voice works in Firefox and on an iPhone |

Release streaming and voice fallback behind separate on/off switches, so either can be turned off without a deploy.

## Decisions to confirm

| Question | Default used here |
| --- | --- |
| Which plans get the assistant? | All, with a lower trial limit |
| Count messages or tokens against the limit? | Messages for users, tokens and cost for admin |
| Can resellers buy extra messages? | No, admin override only |
| Do tool runs use a separate allowance? | No, existing credit rules for each tool still apply |
