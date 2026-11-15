# Platform cron

Several things are time-based and must not depend on someone having the console open. One schedule calls
`POST /api/cron/tick` every minute, which runs, each step isolated from the others:

1. Content Studio: due publish jobs, reconciler, per-portal metrics / learnings / auto-research
2. Billing jobs: renewal reminders (30/7/1 days), freeze after grace, auto-renew
3. Booking: 24-hour reminders queued, then queued booking emails sent
4. Portal messages: queued emails sent through InsForge (WhatsApp / in-app are still simulated)
5. Link in Bio custom domains: daily DNS re-checks (3 misses in a row = lapsed, 7-day grace), HTTPS polling and retries (the heavy part runs about every 15 minutes)

It requires `Authorization: Bearer $CRON_SECRET` and refuses to run (503) if `CRON_SECRET` is not set.
Response is 200 when every step succeeded, 207 with a `failed` list otherwise. `/api/cron/content-studio` still
exists for running only the Content Studio step.

Emails: sent via InsForge's email API when `INSFORGE_URL` / `INSFORGE_API_KEY` are set; failed sends are retried
by later ticks, up to 3 attempts, then marked failed (visible in the booking email log and the portal notification log).

## One-time setup (after the app is live at https://cluvex.in)

1. Put the same random value in two places:
   - the app's environment as `CRON_SECRET`
   - InsForge: `npx -y @insforge/cli secrets add CRON_SECRET "<value>"`
2. Create the schedule (every minute, matching the in-app 60 s ticker):

```bash
npx -y @insforge/cli schedules create \
  --name "Platform tick" \
  --cron "* * * * *" \
  --url "https://cluvex.in/api/cron/tick" \
  --method POST \
  --headers '{"Authorization": "Bearer ${{secrets.CRON_SECRET}}"}'
```

3. Check it: `npx -y @insforge/cli schedules logs <id>` should show HTTP 200 responses.

Safe to call more often than needed: publish jobs carry idempotency keys, billing jobs are idempotent, and email sends are claimed so overlapping ticks never double-send.

The schedule already exists (ID dae72ac3-6d6d-4d0b-9c47-9b337f871817, named "Platform tick") and `CRON_SECRET` is stored in InsForge; what remains is setting `CRON_SECRET` on the host.
