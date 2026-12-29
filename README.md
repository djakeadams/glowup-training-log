# Glow Up Training Log

A single-file, Fitbod-style tracker for coach-built programs. No accounts, no backend, no dependencies.
Programs are JSON; sessions are logged on the device; everything exports.

## Run it
**Replit:** create a new Repl → upload these files (keep the `data/` folder) → Run. The `.replit` file serves it as a static site. Use Deploy → Static for a permanent URL.

**AWS (S3 + CloudFront):** `aws s3 sync . s3://YOUR-BUCKET --exclude ".git/*"` → enable static website hosting or put CloudFront in front. Or drop the folder into `/var/www/html` on your EC2 box behind nginx.

**Anywhere else:** any static host works (Netlify, GitHub Pages, Vercel). `python3 -m http.server` works locally.

**On your phone:** open the URL in Safari → Share → *Add to Home Screen*. It installs as an app and works offline in the gym.

## Files
- `index.html` — UI and styles
- `app.js` — all logic (program model, session logging, progression, charts, scoreboard, import/export)
- `data/program_v4.json` — the bundled program (Winter 2027 v4, Golf-First). `data/program_v3.json` is kept and selectable.
- Sessions carry a `category` (lift, golf-strength, golf-mobility, cardio, rest). A program may define `addons` (e.g. a mobility block) that can be run alone or added to any session; a day with `addon: "<id>"` starts with it by default.
- `sw.js`, `manifest.webmanifest`, `icon.png` — offline + home-screen install

## Program format
`data/program_v3.json` is the reference. Each day has blocks (`warmup`, `focus`, `superset`, `core`, `cooldown`, `cardio`, `mobility`); each exercise has sets, a rep range (`repMin`/`repMax`), rest, a `start` weight and an `increment`.
The app also imports the coach CSV format (`Week,Day,Date,Session,Slot,Exercise,Sets,Reps,Rest,Notes`) — week 1 rows define the template; "Start NNN" in Notes sets the start weight.

## Versions
- v1.0 — tracker, progression, scoreboard
- v1.1 — rest-timer ding + 3-2-1 blips, screen wake lock, per-exercise How-to buttons (`video` on an exercise or `videos` map on the program)
- v1.2 — session categories, add-on mobility blocks, grouped picker, golf-strength/mobility counts on the scoreboard

## Progression logic (double progression)
When every working set of an exercise hits the top of its rep range, the next session suggests `+increment`. Miss the rep floor and it suggests holding (and dropping 10% if it happens twice). Estimated 1RM (Epley) is tracked per exercise; the Progress tab plots it.

## Data
Stored in the browser's localStorage under `gu_training_log_v1`. **Program → Export backup** before switching phones or clearing the browser. The data model is documented at the top of `app.js` and is designed to move to a database unchanged when a multi-user version is built.

## Roadmap (client version)
Accounts + coach view + cloud storage. Because client training logs will sit next to health data, that version belongs on infrastructure that will sign a BAA (AWS RDS/Cognito), not on a consumer app builder.

---
Educational coaching content only — not medical advice; not intended to diagnose, treat, cure, or prevent disease. Consult a licensed clinician before starting or changing any medication, supplement, or peptide protocol.
