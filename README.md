# Doodh Hisaab

**A milk ledger the doodhwala runs by voice.** Every morning a doorstep milkman (doodhwala) hears small changes at the door: "aaj do liter", "kal se teen din band", "aadha liter extra". His hands hold the can and the measure, so the change waits in his head until month end, and the bill comes out wrong.

With Doodh Hisaab he presses one button and says the change in Hindi or Hinglish. The app:
- saves it to the right home and date
- reads it back in his ear in 8 words or fewer ("Flat 12, aaj do liter. Likh liya.")
- asks when it isn't sure ("Kaunse Gupta ji: B-wing ya 7 number?", "Aane wala kal ya beeta hua kal?")
- lets him undo with "galat"
- sends the family a WhatsApp confirmation (simulated here)
- builds a day-by-day month bill

Built for the Scaler × Wispr Flow "India Runs on Voice" hackathon, Round 2. Theme: Livelihoods and small business.

## Run it (one command, no keys)

```bash
docker compose up
```

Then open **http://localhost:3000** in **Chrome** (or Edge).

- Use `localhost`. Browsers allow the microphone only on `localhost` or HTTPS, so `http://0.0.0.0:3000` or a LAN IP will block the mic. The app shows a banner if that happens.
- **No `.env` file and no API keys are needed.** The built-in Hinglish parser does the understanding, and the browser's own speech-to-text (Chrome, hi-IN) does the listening. Features that need a key say **"key not set"**.
- Can't use the mic? The **text box** and the **test chips** go through exactly the same path.
- If port 3000 is taken, change the left side of `ports:` in `docker-compose.yml` (e.g. `"3005:3000"`) and open that port.

## Try it

Hold the big button (or the Space bar), speak, and let go. Or tap the chips in order:

1. **Aaj kaun band hai?** Who is off today, and how much milk to carry.
2. **Flat 12, aaj do liter.** Saved and read back. The family message waits 30 s for an undo.
3. **Galat.** Undoes the last entry, and the message is never sent.
4. **Gupta ji, kal se teen din band.** There are two Gupta families, so it asks. Answer **B-wing wale**.
5. **Flat 12 kal dedh liter.** "Kal" can mean yesterday or tomorrow, so it asks.
6. **Noisy mic: Flat 12 or 21?** Simulates a mishearing. It asks instead of guessing.
7. In the WhatsApp panel, tap **Family: galat**. On the next press, the milkman first hears that the family disputed the entry.
8. **Mahine ka bill banao** → **Haan.** Day-by-day bills go to every family.

The demo date is pinned to **28 Nov 2026**, so everyone sees the same data as the demo video. Change it at the top, or click **Use today**.

## How it works

```
Mic ──► speech-to-text ──► Hinglish parser ──► confidence checks ──► save / ask ──► read-back
        (browser hi-IN, or      (core/, no AI)      (home gap, "kal",        │
         Sarvam → OpenAI                            > 5 L guard)             └──► family WhatsApp (after the undo window)
         if keys are set)
```

- **`core/`: the domain logic, with no AI and no I/O.** It reads Roman and Devanagari, and Hindi number words (paav, aadha, dedh, paune do, dhai, saadhe teen). It has four modes: set, add/kam, skip, resume. The **"kal" rule** reads kal as yesterday with past verbs and tomorrow with future or command verbs, and asks when it can't tell. **Fuzzy home matching** saves only when the top home scores ≥ 0.85 and the runner-up < 0.5; otherwise it asks. Undo, family alerts and month bills live here too.
- **`server/`: Express.** It serves the screen and a small JSON API, and **keeps keys on the server**. `/api/status` only ever says `ready` or `key not set`.
- **`public/`: the demo screen.** Push-to-talk, read-back with the browser's hi-IN voice, banners for a blocked mic or no sound, the WhatsApp outbox and the bill. No build step.
- **AI is optional at both ends.** With keys set, speech-to-text tries **Sarvam** (`saaras:v4`, code-mixed mode, home names as key terms), then **OpenAI**. If the parser can't read a sentence and an OpenAI key is set, a model **rewrites** it into the parser's grammar. The parser then runs again and the app asks "Sahi hai?" before saving. The model never writes to the ledger.

## Optional: your own keys

```bash
cp .env.example .env    # then replace the placeholders
docker compose up --build
```

| Variable | Used for |
|---|---|
| `SARVAM_API_KEY`, `SARVAM_STT_MODEL` | Speech-to-text (first choice) |
| `OPENAI_API_KEY`, `OPENAI_STT_MODEL` | Speech-to-text (second choice) |
| `OPENAI_PARSE_MODEL` | Rewrite fallback when the parser can't read a sentence |
| `DEMO_DATE` | `YYYY-MM-DD`, or `real` for today's date in India |
| `UNDO_WINDOW_SEC` | Seconds before a family message is "sent" (default 30) |
| `TRUST_PROXY` | Reverse-proxy hops to trust for the client IP in the rate limit (default 1; 0 if the app faces the internet directly) |

Never commit `.env`; it is in `.gitignore`. If you host this publicly with a key, set a billing cap with the provider. The server also limits each IP to 30 speech or rewrite calls per 10 minutes.

## Live link (HTTPS, for phones)

**https://doodh-hisaab.onrender.com** — same build as this repo. Open it on a phone, allow the mic, tap the button and speak.

Phone browsers only allow the mic on HTTPS, so the field test uses a hosted copy. [`render.yaml`](render.yaml) is a Render Blueprint for it: Render → **New → Blueprint** → this repo. The live copy runs with:

- `PER_VISITOR=1`: every visitor gets their own demo ledger, so judges never see or reset each other's entries. Open `/?room=some-name` on two phones to share one ledger (e.g. the milkman's and yours, including the phrase log).
- `DEMO_DATE=2026-11-28`: the same seed data and "aaj" for everyone.
- `/?view=doodhwala` is the milkman's screen: Hindi only, one big button (tap to start and tap again to stop, or hold), what was heard, the reply, the answer buttons and a big "गलत" button. It keeps the phone screen on. For a field test, give him `/?room=milkman&view=doodhwala` and open `/?room=milkman` yourself to watch the full screen, the parse and the phrase log.
- **His own homes:** in the full view, "Homes on this route → Edit homes" replaces the 10 demo homes with the milkman's real ones (place, name, usual amount, liter or packet, price). The parser then understands their numbers and names in Roman or Devanagari (अग्रवाल matches "Agarwal"; add another spelling after "/" for rare names, e.g. "Rao / राव"). Two homes with one name get a qualifier, so it asks "Kaunse Gupta ji: A-wing ya 14 number?". "Reset demo" keeps his homes; "Back to demo homes" brings the sample back.
- The free plan sleeps after 15 idle minutes, which would wipe the in-memory ledgers. With `KEEP_AWAKE=1` the server calls its own public URL every 10 minutes, so it never goes idle and no phone needs to stay open. As a second guard, both phones keep a copy of his homes and put them back after any restart (a deploy, say); entries made before a restart are lost.
- First-time visitors get a short, skippable tour of the screen ("How it works (tour)" in the header reopens it).
- Keys are optional and entered only in the Render dashboard. With none, the browser's own speech-to-text is used. With a key, `DAILY_SPEND_LIMIT` (default 300 calls per day) caps the spend on top of the per-IP limit.
- Live ledgers are kept in memory, so a restart (a deploy) starts everyone fresh. `KEEP_AWAKE=1` stops the free plan from sleeping, so there is no one-minute cold start.

## Tests

```bash
npm install
npm test
```

115 tests cover:
- 58 phrases (Roman, Devanagari, English) with the expected parse and spoken reply, including regressions from review #1
- 16 multi-step dialogs
- bill totals, and the ≤ 8-word read-back rule
- an API test that boots the server with no keys and runs the whole flow over HTTP
- the live-link mode: a separate ledger per visitor, room links, and the daily voice cap

The phrases are listed in [PLAN.md](PLAN.md) §5.11.

### Secret scanning

```bash
scripts/gitleaks.sh          # gitleaks over the full git history and the tracked files (uses Docker if gitleaks isn't installed)
scripts/check-secrets.sh --all
```

A pre-commit hook runs `scripts/check-secrets.sh --staged`, and GitHub Actions runs the tests and gitleaks on every push.

## What's simulated or left out

- WhatsApp sending is simulated. The outbox shows what would be sent.
- There is no login, no offline queue and no neckband button yet. See the roadmap in PLAN.md.
- Demo homes, names and phone numbers are made up.
