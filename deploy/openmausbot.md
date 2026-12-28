# Keeping the OpenMausBot browser running

> AI Audit no longer needs this. Its live browser (the GMB Everywhere sign-in, the Google profile being audited, the extension) is Cluvex's own built-in browser by default, which starts when it is first used and needs no other program. This page is for AI Meeting demos, or for AI Audit with `AI_AUDIT_BROWSER=openmausbot`.

The OpenMausBot browser is used by AI Meeting demos and by the GMB Everywhere sign-in in AI Audit. It is the OpenMausBot server with its demo browser on
port 8812 (`OMB_DEMO_BROWSER_KEY` set). Cluvex talks to it with `OPENMAUSBOT_DEMO_URL` and `OPENMAUSBOT_DEMO_KEY` (the same key on both sides, 24+ characters).

## On the computer where Cluvex runs (development, or a single server)

Nothing to do. When `OPENMAUSBOT_DEMO_URL` is this computer (`127.0.0.1` / `localhost`), Cluvex's server (`src/lib/openmausbot/supervisor.ts`):

- starts OpenMausBot when Cluvex starts (`src/instrumentation.ts`), and checks on it every minute;
- starts it again if it has stopped, and starts it on the spot when AI Meeting or the GMB Everywhere sign-in needs it;
- passes it only the settings it needs (its key and port), never Cluvex's secrets;
- starts one copy at a time and waits a few minutes before trying again after a start that crashed.

It finds OpenMausBot in the folder next to this project called `OpenMausBot` (override with `OPENMAUSBOT_DIR`) and runs
`node --experimental-strip-types server/dev-server.ts` there (Node 24 or newer, the same as `pnpm dev:server`). With no `OPENMAUSBOT_DEMO_KEY`, a key is made once
and kept in `~/.cluvex/openmausbot/demo-key` (outside the project). The log is `~/.cluvex/openmausbot/openmausbot.log`.

`OPENMAUSBOT_AUTOSTART=0` turns this off. If you also run OpenMausBot yourself (for example with `pnpm dev:server`), start it with
`OMB_DEMO_BROWSER_KEY` equal to Cluvex's `OPENMAUSBOT_DEMO_KEY`; Cluvex then finds it running and leaves it alone.

It only keeps OpenMausBot running while Cluvex runs. For a Cluvex that is off, use one of the options below.

## The GMB Everywhere extension in the AI Audit browser

`npm run omb:extension` downloads the **GMB Everywhere - GBP Audit for Local SEO** extension (Chrome Web Store id `oibcaeeplepnjfjhokfcabnaafodppik`, by Upwards Company Inc.) from the Chrome Web Store's
update service, checks it, unpacks it into `~/.cluvex/openmausbot/extensions/gmb-everywhere` and removes the one thing that gets in the way of an unattended browser: the first-run
welcome tab it opens and makes the active page. Nothing else in it is changed. `npm run omb:extension:status` shows what is installed.

Cluvex then starts OpenMausBot with `OMB_DEMO_BROWSER_EXTENSIONS=ai-audit-|<folder>`, so the extension loads **only** in the AI Audit browser (sessions whose id starts with `ai-audit-`), never in AI Meeting
demos. Its overlay (Basic, Website, AI, Rank Check, Review, Post, Category Finder) then shows on Google Maps profiles in the live panel. The extension only has the `storage` permission and runs on Google's own sites;
its servers are `app.gmbeverywhere.com` and `data.gmbeverywhere.com`. Run the command again to update it. The browser profile is not kept between sessions, so signing in to the extension itself does not persist.

## On a server (production)

Run OpenMausBot as its own service that restarts by itself, and point Cluvex at it. Cluvex never starts a server that is not on its own computer.

Docker Compose, next to the Cluvex service (build the image from the OpenMausBot checkout):

```yaml
  openmausbot:
    build: ../OpenMausBot
    restart: unless-stopped          # always running: comes back after a crash or a reboot
    shm_size: 1gb                    # Chromium needs it
    environment:
      OMB_DEMO_BROWSER_KEY: ${OPENMAUSBOT_DEMO_KEY}
      OMB_DEMO_BROWSER_HOST: 0.0.0.0 # reachable by the other containers only; do not publish the port
      OMB_DEMO_BROWSER_PORT: "8812"
    healthcheck:
      test: ["CMD-SHELL", "node -e \"fetch('http://127.0.0.1:8812/demo-browser/v1/status',{headers:{authorization:'Bearer '+process.env.OMB_DEMO_BROWSER_KEY}}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))\""]
      interval: 30s
      retries: 3
```

and in Cluvex's environment: `OPENMAUSBOT_DEMO_URL=http://openmausbot:8812`, `OPENMAUSBOT_DEMO_KEY=<the same key>`, and `APP_ORIGIN=https://your-domain` (GMB Everywhere sends the OpenMausBot browser back to
`$APP_ORIGIN/gmb-everywhere/done`). Not tested here: the OpenMausBot branch with the demo browser (`demo-browser-api`) has to be committed and built into that image first.

Without Docker: run it under a process manager that restarts it, for example `pm2 start "node --experimental-strip-types server/dev-server.ts" --name openmausbot --cwd /path/to/OpenMausBot`
with `OMB_DEMO_BROWSER_KEY` set, then `pm2 save` and `pm2 startup`.

## Checking on it

- AI Audit shows the state in the GMB Everywhere card ("The OpenMausBot browser is starting...").
- `curl -H "authorization: Bearer $OPENMAUSBOT_DEMO_KEY" http://127.0.0.1:8812/demo-browser/v1/status` answers `{"ok":true,...}` when it is up.
