# Doodh Hisaab: Round 2 build plan

*Doodh Hisaab is the product name. `milk-ledger/` is the local folder; the GitHub repo is `doodh-hisaab`.*

**Status (27 Nov, evening):** CP0–CP3 done ahead of schedule.
- The private repo is up.
- `docker compose up` from a fresh GitHub clone with no `.env` is healthy on :3000.
- 115 tests pass (after the review #1 fixes in §10.4 and the live-link mode).
- The zero-key flow works with chips and typed text.
- The full-history secret scan is clean.

**Keys tested (27 Nov):**
- **Sarvam** (`saaras:v4`, codemix, keyterms) transcribed all 5 test clips correctly in 0.2–0.6 s, e.g. "Gupta जी, कल से 3 दिन बंद", and the parser handled every one.
- **The OpenAI fallback** (Sarvam forced to fail) works. `gpt-4o-transcribe` with `language=hi` and a Hinglish prompt got every clip right in about 1 s. `gpt-4o-mini-transcribe` and `gpt-transcribe` misheard "बारह" and "Gupta", so the default is now `gpt-4o-transcribe`.
- **The AI rewrite** (`gpt-6-luna` through the Responses API) needs `reasoning.effort: none`; with it, it read misheard names 5 out of 5 times and still answered NONE for off-topic sentences.
- **The browser's recording path** (recorder → 16 kHz WAV → Sarvam) works.
- **No key leaks** in API responses, static files, logs, the saved state, the Docker image or git history.

Still unverified: a live mic in a real Chrome window, and the hi-IN voice on other machines.
**Deadline:** 30 Nov 2026, 11:59 pm IST. **Target:** submitted by 11:00 am on 30 Nov.
**Inputs:** `../Round2_Brief.md`, `../Round2_Build_Notes.md`, `../Round1_Summary.md`, `../Masterclass_Round2_Extracts/01_Round2_Actionable_Playbook.md`. These stay outside the repo.

> This file will be in the public repo. Keep it free of personal details and keys.

---

## 0. Decisions at a glance

- **Stack:** Node 24 + Express 5 on the server. Plain HTML, CSS and JS modules in the browser, with no build step. Node's built-in test runner. One runtime dependency (Express).
- **The core is a deterministic Hinglish parser in code** (`core/`). AI is optional at both ends: speech-to-text (Sarvam → OpenAI → browser Web Speech) and a last-resort LLM rephrase that runs only when the parser fails and a key is set.
- **One core flow, end to end, with zero keys:** push-to-talk → parse → spoken read-back or a question → undo → the "To send" list (he checks it at home, then sends each family its WhatsApp with one tap) → morning list → month bill.
- **The server holds all state:** in memory, plus a JSON snapshot. The seed loads on first start.
- **The demo date is pinned to 28 Nov 2026 by default**, so judges see the same state as the video. It can be changed on screen or set to the real IST date.

**Environment check (27 Nov):** Docker Desktop is installed (Docker 29.9.3, Compose v5.7.0), but the daemon isn't running; start Docker Desktop. The build notes say Docker isn't installed, which is out of date. Node 24.4, git and gh are present. gitleaks is not installed. The parent folder isn't a git repo, which is good: the repo will be `milk-ledger/` only.

---

## 1. The one core flow (what the judges must see work)

1. Before the route: *"Aaj kaun band hai?"* → *"Aaj teen ghar band: Gupta ji B-wing, B-204, Flat 9. Kul saadhe nau liter."*
2. At a door: *"Flat 12, aaj do liter"* → *"Flat 12, aaj do liter. Likh liya."*, and the family's message goes on the **To send** list. Nothing is sent by itself.
3. When the app isn't sure: *"Gupta ji, kal se teen din band"* → *"Kaunse Gupta ji: B-wing ya 7 number?"* → *"B-wing wale"* → saved.
4. A mistake: *"galat"* → *"Pichhli entry hata di."*, and it drops out of the unsent message.
5. At home: he opens the To send list (one message per home that changed, e.g. *"Namaste Sharma ji. Flat 12, 28 Nov: 2 liter. Galat ho to reply kijiye. — Doodh Hisaab"*), fixes anything misheard by voice ("galat", or the corrected entry), then taps **Send on WhatsApp** for each. If an entry he already sent turns out wrong, "galat" puts a correction on the list.
6. Month end: *"Mahine ka bill banao"* → *"Das ghar ke bill, kul 20,962 rupaye. Bhejne ke liye taiyaar karun?"* → *"haan"* → one day-by-day bill per home on the To send list, each sent with one tap.

### 1.1 Decided 29 Nov: he sends WhatsApp himself (no Business API)

Speech-to-text can mishear; the milkman remembers what was said at the door. So the app never messages a family by itself. He reviews the day's changes when he gets home, fixes anything wrong by voice, and only then taps to send. Each "Send on WhatsApp" button is a click-to-chat link, `https://wa.me/<91XXXXXXXXXX>?text=<message>` (or `https://wa.me/?text=…` for a home with no number, which opens WhatsApp's contact picker). WhatsApp opens with the text filled in and he presses send.

- **Why:** nothing wrong reaches a family; manual is better than automatic here, and it costs nothing (no WhatsApp Business API, no per-message fee, no business account, which he doesn't have).
- **One message per home** that changed since its last send, in the Hinglish style, ending "— Doodh Hisaab". A sent entry that he later undoes adds a correction to that home's next message. "Mark not sent" undoes a slip.
- **Numbers:** an optional WhatsApp number per home in Edit homes, accepted as typed ("98765 43210", "+91-98765-43210", "098765…"), stored as 91XXXXXXXXXX, rejected with a row error if it isn't a 10-digit Indian mobile, never logged.
- **Families reply to him on WhatsApp directly**, so the simulated family sahi/galat buttons, the next-press alert, the 30-second undo-window auto-send, "Send now" and `UNDO_WINDOW_SEC` were removed.
- **The official WhatsApp Business API** (automatic sending, delivery receipts, template approval, per-message cost) stays a Round 3 option.

All of this works from the mic, the typed text box or the one-tap test chips, with no `.env` and no keys.

---

## 2. Ground rules

- **The repo root is `milk-ledger/`.** Never commit the Round 1 files, the masterclass video, transcripts, slides or any milkman recordings.
- **GitHub:** the repo starts **private**. Commit #1 is `.gitignore` only, with `.env` as its first line. It goes **public on 29–30 Nov**, after a secret scan of the full history. **Ask the owner** before creating the repo, before making it public, and before touching anything outside this folder.
- **Two agents, one folder:** only the coding agent edits code. The reviewer agent writes findings only to `milk-ledger/REVIEW.md` and never edits source. The reviewer always reviews a **committed SHA** at a checkpoint, never files that are half written.
- **Commit small and often between 27 and 30 Nov.** The history shows the code was written during the hackathon (the brief asks for about 300+ lines of our own code).
- **No login wall, no analytics, no hidden caps.** The 8-second recording limit shows as a visible countdown, following the masterclass lesson about hidden caps.
- **UI text is in English for the judges; spoken replies are in Hinglish (Devanagari for the hi-IN voice).** Every on-screen reply shows Roman Hinglish, with an English gloss on hover or in small text.

---

## 3. Tech stack and why

| Choice | Why | Rejected |
|---|---|---|
| **Node 24 (LTS) + Express 5** | One language for the server, the parser and the tests. Multi-arch official image. No native modules, so `docker compose up` builds the same way on Intel and Apple Silicon. Node 24 matches the local machine. | Next.js: build step, slower image, looks like a starter template. Python + FastAPI: fine, but that means two languages and two toolchains. |
| **Plain HTML/CSS/JS modules** | No bundler, nothing to break at build time, fast to change. Output is rendered with `textContent` only, so no XSS from transcripts. | React/Vite: more moving parts for one screen. |
| **State in memory + `data/state.json`** | No database or native driver, nothing to migrate. Reset is one call. No Docker volume needed. State survives a container restart and resets on `docker compose down`. | SQLite (`better-sqlite3` needs native builds), localStorage (state split across tabs, and server-side parsing needs it anyway). |
| **`node --test`** | Built in, no Jest. Table-driven tests read the fixtures in §5.11 directly. | Jest/Vitest: extra dependencies. |
| **Server-side STT proxy** | Keys never reach the browser. `/api/status` reports only "ready" or "key not set". | Calling Sarvam or OpenAI from the browser would leak keys. |

### How the Docker rules are met

```yaml
# docker-compose.yml (sketch)
services:
  app:
    build: .
    ports:
      - "3000:3000"
    environment:
      SARVAM_API_KEY: ${SARVAM_API_KEY:-}
      OPENAI_API_KEY: ${OPENAI_API_KEY:-}
      SARVAM_STT_MODEL: ${SARVAM_STT_MODEL:-}
      OPENAI_STT_MODEL: ${OPENAI_STT_MODEL:-}
      OPENAI_PARSE_MODEL: ${OPENAI_PARSE_MODEL:-}
      DEMO_DATE: ${DEMO_DATE:-2026-11-28}
    restart: unless-stopped
```

- **No `env_file:`.** Compose fails when an `env_file` is missing. `${VAR:-}` reads `.env` if it exists, and otherwise the value is empty with no warning.
- **Dockerfile:** `node:24-alpine`, `npm ci --omit=dev` from a committed `package-lock.json`, `mkdir /app/data && chown node`, `USER node`, `EXPOSE 3000`, and a `HEALTHCHECK` that fetches `/api/health` with Node's own `fetch` (no curl needed).
- **The server listens on `0.0.0.0:3000`** inside the container. If it listens on `127.0.0.1`, the judge sees nothing.
- **Placeholder detection:** a key counts as set only if it is non-empty and not a placeholder (`your-…`, `<…>`, `changeme`, `xxx…`). A judge who copies `.env.example` to `.env` still sees "key not set" instead of 401 errors.
- **Dates never depend on the container's TZ.** All date math uses `Intl` with `timeZone: 'Asia/Kolkata'`, because at 5 am IST it is still the previous day in UTC.
- `.env.example` lists every variable with placeholders and the comment "The app runs without this file."

---

## 4. Architecture

```
 Browser (Chrome, http://localhost:3000)              Node server (container :3000)
┌─────────────────────────────────────┐             ┌─────────────────────────────────────────┐
│ Push-to-talk (hold button or Space) │             │ GET  /api/status  "ready"|"key not set" │
│  ├ browser mode: Web Speech hi-IN ──┼── text ────▶│ POST /api/utterance                      │
│  └ server mode: mic → 16 kHz WAV ───┼── audio ───▶│ POST /api/stt ─▶ Sarvam ─▶ OpenAI ─▶ 502  │
│ Text box / test chips ──────────────┼── text ────▶│          │ text                          │
│ speechSynthesis hi-IN ◀─────────────┼── reply ────│ core/: normalize → parse → match → dialog│
│ Banners · homes · to send · bill ◀──┼── state ────│        → ledger → replies                │
└─────────────────────────────────────┘             │ LLM rephrase (only if parse = unknown    │
                                                    │   and a key is set) → parse again        │
                                                    │ store: memory + data/state.json + seed   │
                                                    └─────────────────────────────────────────┘
```

### File layout

```
milk-ledger/
├── .gitignore            # commit #1: .env first, then node_modules/, data/, *.webm, *.wav, *.mp4, .DS_Store
├── .dockerignore         # .git, .env, node_modules, test, data
├── .env.example          # placeholders only
├── docker-compose.yml
├── Dockerfile
├── package.json          # "start": "node server/index.js", "test": "node --test"
├── package-lock.json
├── README.md             # one command, open http://localhost:3000, works with zero keys
├── PLAN.md               # this file (coding agent)
├── REVIEW.md             # reviewer agent only
├── scripts/
│   └── check-secrets.sh  # used by the pre-commit hook and before going public
├── core/                 # pure functions, no I/O, fully unit-tested
│   ├── lexicon.js        # every word list, in Roman and Devanagari
│   ├── normalize.js      # script/digit folding, tokenizing, tagging
│   ├── numbers.js        # quantity parsing, and liters → Hindi words for read-back
│   ├── dates.js          # IST today, the "kal" rule, ranges
│   ├── match.js          # fuzzy home matching, confidence gap, n-best
│   ├── parser.js         # utterance (+ alternatives) → ParseResult
│   ├── dialog.js         # pending questions, undo, guards, bill confirmation
│   ├── whatsapp.js       # To send list: one message per home, corrections, wa.me links, numbers
│   ├── ledger.js         # events → quantity per home per day (replay)
│   ├── bill.js           # month bill, day-by-day, WhatsApp text
│   ├── replies.js        # Roman + Devanagari templates
│   └── seed.js           # 10 homes and their history
├── server/
│   ├── index.js          # Express app, routes, static files, body limits
│   ├── config.js         # env reading, placeholder detection, key status (never values)
│   ├── store.js          # state, JSON snapshot, reset, demo date
│   ├── llm-fallback.js   # rephrase → parser (never writes to the ledger itself)
│   └── stt/
│       ├── index.js      # chain: Sarvam → OpenAI → 503/502
│       ├── sarvam.js
│       └── openai.js
├── public/
│   ├── index.html
│   ├── styles.css
│   ├── app.js            # render state, chips, text box, To send list, bill
│   ├── voice.js          # push-to-talk, Web Speech, recorder, beeps, no-audio check, banners
│   └── speak.js          # speechSynthesis hi-IN with fallbacks
└── test/
    ├── fixtures/phrases.jsonl   # §5.11, used as is
    ├── fixtures/dialogs.jsonl   # §5.12
    ├── parser.test.js · match.test.js · dates.test.js
    ├── dialog.test.js · ledger.test.js · bill.test.js
    ├── replies.test.js          # entry read-backs ≤ 8 words
    └── api.test.js              # boots with no env: /api/status = "key not set", main page 200
```

Estimated size: core about 1,200 lines, server about 350, front end about 600, tests about 500. That is far above the ~300-line rule.

### API

| Route | Does |
|---|---|
| `GET /api/health` | `{ok:true}` |
| `GET /api/status` | `{stt:{sarvam,openai}, llm:{openai}, demoDate, version}`. The values are only `"ready"`, `"key not set"` or `"error: <short reason>"`. |
| `GET /api/state` | Homes, today's quantities, recent events, the To send list (`toSend`, each with its wa.me `link` and `sig`), recently sent (`sent`), pending items |
| `POST /api/utterance` | `{text, alternatives?, confidence?, source:"voice"\|"text"\|"chip"}` → `{parse, reply:{roman, deva}, state}` |
| `POST /api/stt` | 16 kHz mono WAV (≤ 1 MB) → `{text, provider}` · `503 {error:"no_server_stt", sarvam:"key not set", openai:"key not set"}` · `502 {error:"stt_failed", tried:[…]}` |
| `POST /api/send/mark` | `{key, sig}`: he tapped "Send on WhatsApp". Marks that message sent. `409 changed` if the text changed since (another phone added an entry) |
| `POST /api/send/unmark` | `{id}`: "Mark not sent", the message goes back on the list |
| `GET /api/homes` · `POST /api/homes` | His own homes (rows with an optional `whatsapp` number); `{homes:null}` goes back to the demo homes |
| `POST /api/demo/reset` · `POST /api/demo/date` | Reseed · set the demo date (`"real"` = today in IST) |
| `GET /api/log` | Utterance log as JSON (text only, no audio), used to turn real milkman phrases into test fixtures |

### Data model

```
Home    { id, label, name, qualifier?, callBy, usual, unit:'liter'|'packet', packetLiters?,
          price, priceUnit:'liter'|'packet', aliases[], whatsapp: '91XXXXXXXXXX'|null }
Event   { id, homeId, mode:'set'|'add'|'skip'|'resume', liters?, from, to|null,
          createdAt, source, transcript, undoneAt?, sentIn?, correctionSentIn? }
Bill    { homeId, upTo, sentIn? }                  // prepared on "haan", sent by him
Sent    { id, key, kind:'change'|'correction'|'bill', homeId, text, sentAt, eventIds[], correctionIds[] }
Dialog  { pending?: {kind, draft, options, attempts}, lastEventId?, parked[] }
```

The **To send** list is not stored: it is worked out from the ledger each time (`core/whatsapp.js`). A home's change message holds its entries that are not undone and not yet sent (an entry replaced by a later set or "band" for the same days is left out), plus a correction for any entry that was sent and then undone. Marking a message sent stamps its entries with `sentIn`; "Mark not sent" clears the stamps.

```
```

**Ledger replay** (quantity for a home on a date): start from `home.usual`, then apply every event that covers that date and hasn't been undone, in creation order:
- `set`: q = liters
- `add`: q = max(0, q + liters). Negative values come from "kam".
- `skip`: q = 0
- `resume`: q = the usual quantity on that date. That is the latest open-ended `set` that started on or before the date, or else `home.usual`.

The latest entry wins, and extras stack. A range covers a date if `from ≤ date` and (`to` is null or `date ≤ to`). All quantities are stored in liters. Packet homes are shown and billed in packets.

---

## 5. The deterministic Hinglish parser

### 5.1 Pipeline

```
text (+ STT alternatives, confidence)
  → normalize   NFC, lowercase, Devanagari digits ०-९ → 0-9, nukta folding, strip punctuation
                (keep "." in numbers and "-" inside "b-204"), split "2l" → "2 l" and "b204" → "b 204"
  → tag         longest match first (trigram → bigram → word) against the lexicon, in both scripts
  → slots       home mention · quantity · mode · date word · duration · verb markers (order-free)
  → resolve     dates (the "kal" rule) · home (fuzzy + confidence gap) · liters (packet conversion)
  → validate    guards (§5.8)
  → ParseResult (§5.10)
```

**Slot extraction ignores word order.** Hinglish order varies ("aaj Flat 12 ko do liter", "do liter Flat 12 ko"), so the parser spots tagged words instead of following a fixed sentence pattern. The grammar below defines the closed vocabulary and the slot shapes.

### 5.2 Grammar (closed vocabulary, order-free slots)

```
utterance    := undo | morning | bill | answer | entry | other
undo         := UNDO_WORD                         (only when there is no home mention)
morning      := "aaj" ["kaun"|"kaun kaun"] "band" ["hai"] | "aaj ki list" | "kitna doodh chahiye"
bill         := ["mahine ka"] ("bill"|"hisaab") ["banao"|"bana do"|"bhejo"]
answer       := YES | NO | ORDINAL | home_mention | qualifier | KAL_ANSWER | quantity
                (only while a question is open, matched against that question's options)
entry        := home_mention + any of { date [ "se" ], duration, quantity [ADD|SUB], SKIP, RESUME }
home_mention := FLATWORD number | WING number | number "number" ["wale"]
              | NAME [HONORIFIC] [qualifier]
qualifier    := WING "wing" ["wale"] | number "number" ["wale"]
quantity     := (NUM | FRACTION | ("paune"|"sava"|"saadhe") NUM | DIGITS) [UNIT]
date         := "aaj" | "kal" | "parson" | "aaj se"
duration     := NUM "din" | "roz" | "rozana" | "har din" | "daily"
```

### 5.3 Lexicon (Roman variants / Devanagari)

**Number words**

| Value | Roman | Devanagari |
|---|---|---|
| 1 | ek, ik, one | एक |
| 2 | do, doh, two | दो |
| 3 | teen, tin, three | तीन |
| 4 | char, chaar, four | चार |
| 5 | paanch, panch, five | पांच, पाँच |
| 6 | chhe, chhah, chah, six | छह, छः, छे |
| 7 | saat, sat, seven | सात |
| 8 | aath, ath, eight | आठ |
| 9 | nau, nine | नौ |
| 10 | das, dus, ten | दस |
| 11–30 | gyarah, barah … ikkis … tees, eleven … thirty | ग्यारह, बारह … इक्कीस … तीस |

Words for 11–30 exist mainly for flat numbers in answers ("barah" → 12, "ikkis" → 21). Digits are always accepted, including decimals ("1.5").

**Fractions**

| Value | Roman | Devanagari |
|---|---|---|
| 0.25 | paav, pav, pao, quarter | पाव |
| 0.5 | aadha, adha, aadhi, half | आधा, आधी |
| 0.75 | paun, pauna | पौना |
| 1.5 | dedh, derh | डेढ़, डेढ |
| 2.5 | dhai, dhaai, adhai | ढाई |
| N − 0.25 | paune N, pone N ("paune do" = 1.75) | पौने N |
| N + 0.25 | sava N, sawa N ("sava" alone = 1.25) | सवा N |
| N + 0.5 | saadhe N, sadhe N (N ≥ 3) | साढ़े N |

**Units:** liter, litre, liters, ltr, lit, l, लीटर, लिटर → `liter`. packet, pkt, paket, thaili, theli, पैकेट, थैली → `packet` (a packet is 0.5 L unless set per home).

**The "do" rule.** "do" means 2 or "give", so:
- It is a **verb** when it follows de, kar, bhej or rakh ("de do").
- It is the **number 2** when it is followed by a unit, extra, aur or packet, or when it comes after paune, sava or saadhe.
- Otherwise, it is the number 2 only if the sentence has no other quantity ("flat 12 aaj do").

**A number without a unit** is counted in the home's own unit: liters, or packets for a packet home.

**Self-correction:** in "X nahi, Y" the later quantity wins ("das nahi, do liter" → 2).

### 5.4 Modes: set, add, skip, resume

| Mode | Trigger words | Meaning |
|---|---|---|
| `skip` | band, bandh, nahi chahiye, mat dena, mat do, chhutti, off, cancel (only with a home); बंद, नहीं चाहिए, मत देना, छुट्टी, कैंसल; "nahi liya/aaya" with a past date | quantity 0 for the range |
| `resume` | phir se chalu, fir se, chalu, shuru, wapas shuru, resume, start; चालू, शुरू, फिर से | ends an open-ended skip |
| `add` | extra, aur, zyada, jyada, plus; एक्स्ट्रा, और, ज़्यादा | adds liters on top |
| `add` (negative) | kam; कम | subtracts. The read-back states the resulting amount. |
| `set` | a quantity with none of the above | replaces the day's quantity |

Precedence: undo (no home) → skip → resume → add/kam → set.
Range: a date with "se" and no duration is **open-ended** (`to: null`). "N din" sets `to = from + N − 1`. "roz", "rozana" and "har din" with a quantity are an open-ended `set`, which changes his usual quantity from that date. No date word means today.

### 5.5 Dates and the "kal" rule

Today comes from the demo date, or from the real date in `Asia/Kolkata`. "aaj" = today. "kal" = ±1 day. "parson" = ±2 days.

- **Past markers:** tha, thi, the, liya, diya, gaya, gayi, hua, hui, aaya, mila; था, थी, थे, लिया, दिया, गया, गई, हुआ, आया, मिला
- **Future or command markers:** dena, de dena, dijiye, de do, denge, chahiye, rakhna, rakhiye, karna, kar dena, rahega, rahegi, hoga, lenge, lena, mat, bhejna, cancel (with a home); देना, दीजिए, दे दो, चाहिए, रखना, रहेगा, होगा, लेंगे, मत

```
if the date word is kal or parson:
    past   = any past marker
    future = any future/command marker
    if past and not future:                    go back (−1 / −2)
    elif future and not past:                  go forward (+1 / +2)
    elif ("se" or a duration) and not past:    go forward   # "kal se teen din band" = from tomorrow
    else:                                      needs: which_kal → "Aane wala kal ya beeta hua kal?"
```

Answers to that question: aane wala, agla, aane wale, आने वाला → forward. beeta hua, bita, pichhla, gaya hua, बीता हुआ, पिछला → back.

Limits: dates up to 7 days back and 31 days ahead. Anything outside that is refused with a short help message.

**Read-back dates:** "aaj" for today, "kal" **only for tomorrow**, and "27 Nov" style for every other date, so a past "kal" is never ambiguous in the reply.

### 5.6 Home matching with a confidence gap

Each home has keys: its **number** (with wing letter, e.g. `12`, `b204`), its **name** (folded), its **aliases** (Roman and Devanagari, from the seed) and an optional **qualifier** ("B-wing wale", "7 number wale").

**Name folding:** lowercase, strip honorifics (ji, sahab, saab, madam, aunty, uncle, bhaiya, जी, साहब), aa→a, ee→i, oo→u, w→v, ph→f, z→j, collapse doubled letters, drop a trailing h. Devanagari names match through the seed aliases.

**Score per home** (clipped to 0–1):

| Evidence | Score |
|---|---|
| Number exact, with the wing letter if one was said | **1.0** |
| Number exact, no wing letter said (unique number, e.g. "204") | 0.9 |
| Name exact after folding, or an alias | 0.9 |
| Name near match (Jaro-Winkler ≥ 0.93) | 0.7 |
| Digits transposed (12 ↔ 21) | 0.4 |
| One digit off (13 vs 12 or 15) | 0.3 |
| Name and number both point at this home | +0.1 |
| A qualifier said that matches this home / contradicts it | +0.1 / −0.5 |

A home's score is the highest evidence score, plus or minus the adjustments.

**STT alternatives (n-best):** for each home, sum the score from each alternative weighted by that alternative's normalized confidence. If confidence is missing, the top alternative gets 0.7 and the rest share 0.3.

**The decision (Round 1 thresholds):**
- **Save** if the top score is ≥ **0.85** and the second is < **0.5**.
- **Ask** if the top score is ≥ 0.5 but the gap fails. With two candidates: "Flat 12 ya 21?" With same-name homes, use their qualifiers: "Kaunse Gupta ji: B-wing ya 7 number?" With one candidate: "Flat 12? Haan ya nahi?"
- **Unknown home** if the top score is < 0.5: "Flat 13 list mein nahi hai." Nothing is saved.

**Twin rule (voice only):** if the matched home has a confusable twin (digits transposed) and the STT confidence is below **0.7**, ask "Flat 12 ya 21?" even when the text matched exactly. Chrome often returns only one alternative, so this rule is what catches "12" vs "21" in street noise. Server STT gives no confidence score, so the rule doesn't apply there. His evening check of the To send list, before anything reaches the family, is the safety net in that case. Every threshold lives in one config object, to be tuned after the milkman test.

**Checks built into the tests:**
- "Sharma ji" must not ask about Verma ji (Jaro-Winkler ≈ 0.82, which is below the near-match tier).
- "Flat 12" typed must save without asking (Flat 21 scores 0.4).
- "Flat 13" must be unknown (both 12 and 15 score 0.3).

### 5.7 Answering a question

While a question is open, the next utterance is first matched against **that question's options only**. Accepted answers: an option number ("12", "barah", "बारह"), a qualifier ("B-wing wale"), an ordinal (pehla, pehle wala, first, पहला; doosra, dusra, second, दूसरा), yes or no (haan, ha, haanji, ji, sahi, theek, pakka, bhejo, ok, हाँ, जी, सही, पक्का / nahi, na, no, नहीं, ना), a kal answer, or a corrected quantity ("nahi, do liter").

- If the answer is unclear, ask again once: "Phir se boliye: B-wing ya 7 number?"
- If it is unclear a second time, the draft goes to the **pending list** and the app says "Theek hai, baad mein poochhunga."
- If he instead says a **complete new entry**, the old draft goes to the pending list and the new one is handled.
- "galat" while a question is open cancels the draft: "Theek hai, chhod diya."

### 5.8 Guards (checked in code before saving)

| Case | Behaviour |
|---|---|
| More than 5 liters | needs `confirm_large`: "Das liter? Pakka?" |
| Liters not a multiple of 0.25, or ≤ 0 for a set | rejected with the help message |
| Home named, nothing else said | "Flat 12: kya likhun? Jaise: aaj do liter." |
| Resume on a home that isn't skipped | "Flat 9 pehle se chalu hai." No event is saved. |
| Empty or very short transcript | "Awaaz saaf nahi aayi. Mic paas rakhkar phir boliye." |
| Off-topic | "Samjha nahi. Aise boliye: Flat 12, aaj do liter." |

### 5.9 LLM fallback (optional, only with a key)

- **Runs only** when the parser returns `intent: "unknown"`, the transcript isn't empty, and `OPENAI_API_KEY` is set. With no key, the help reply also shows "AI fallback: key not set".
- The model **rewrites the sentence into the canonical grammar** ("Flat 12 aaj 2 liter extra") using only the home labels it's given, or answers `NONE`. **The same parser then runs again**, so matching, dates, the confidence gap and the guards all stay deterministic.
- **The LLM never writes to the ledger.** An entry from this path always asks for confirmation first: "Flat 12, aaj do liter? Sahi hai?"
- The timeout is 5 seconds. The model comes from the `OPENAI_PARSE_MODEL` environment variable (confirm the current model name on 28 Nov).

### 5.10 ParseResult

```json
{
  "intent": "entry | undo | morning_list | month_bill | answer | unknown | empty",
  "mode": "set | add | skip | resume | null",
  "home": "flat-12 | null",
  "candidates": [{"id": "flat-12", "score": 1.0}, {"id": "flat-21", "score": 0.4}],
  "qty": {"value": 2, "unit": "liter | packet"},
  "liters": 2,
  "from": "2026-11-28",
  "to": "2026-11-28 | null",
  "needs": "which_home | which_kal | confirm_large | confirm_bill | confirm_llm | null",
  "problem": "unknown_home | no_change | not_understood | null",
  "reason": "twin_low_confidence | null",
  "source": "rules | llm",
  "trace": ["tags…", "scores…"]
}
```

`trace` is shown in the demo screen's "parsed entry" card, so judges can see the domain logic at work.

### 5.11 Test phrases and expected JSON

Test clock: **demo date 2026-11-28 (Saturday)**, with the seed state from §7. Tests check only the keys listed in `expect`. Replies come from the dialog layer and are checked against the seed state. This block becomes `test/fixtures/phrases.jsonl` unchanged.

```jsonl
{"id":"P01","in":"Flat 12, aaj do liter","expect":{"intent":"entry","mode":"set","home":"flat-12","liters":2,"from":"2026-11-28","to":"2026-11-28","needs":null},"reply":"Flat 12, aaj do liter. Likh liya."}
{"id":"P02","in":"फ्लैट 12, आज दो लीटर","expect":{"intent":"entry","mode":"set","home":"flat-12","liters":2,"from":"2026-11-28","to":"2026-11-28","needs":null},"reply":"Flat 12, aaj do liter. Likh liya."}
{"id":"P03","in":"flat twelve aaj 2 litre","expect":{"intent":"entry","mode":"set","home":"flat-12","liters":2,"from":"2026-11-28","to":"2026-11-28"}}
{"id":"P04","in":"Sharma ji ko aaj dhai liter","expect":{"mode":"set","home":"flat-12","liters":2.5,"from":"2026-11-28","needs":null},"reply":"Flat 12, aaj dhai liter. Likh liya."}
{"id":"P05","in":"Flat 12 aaj das nahi, do liter","expect":{"mode":"set","home":"flat-12","liters":2,"needs":null},"note":"self-correction: 'X nahi, Y' keeps Y; no >5 L question"}
{"id":"P06","in":"Flat 12 aaj 1.5 L","expect":{"mode":"set","home":"flat-12","liters":1.5},"reply":"Flat 12, aaj dedh liter. Likh liya."}
{"id":"P07","in":"flat 12 aaj do","expect":{"mode":"set","home":"flat-12","liters":2},"note":"bare final 'do' with no other quantity = 2"}
{"id":"P08","in":"Flat 12 ko kal ek liter de do","expect":{"mode":"set","home":"flat-12","liters":1,"from":"2026-11-29","to":"2026-11-29"},"reply":"Flat 12, kal ek liter. Likh liya.","note":"'de do' is a command verb, so kal = tomorrow"}
{"id":"P09","in":"Mehta ji aaj sava liter","expect":{"mode":"set","home":"flat-21","liters":1.25},"reply":"Flat 21, aaj sava liter. Likh liya."}
{"id":"P10","in":"Verma ji, aadha liter extra","expect":{"mode":"add","home":"flat-3","liters":0.5,"from":"2026-11-28","to":"2026-11-28"},"reply":"Flat 3, aadha liter extra. Likh liya."}
{"id":"P11","in":"Flat 12 aaj ek liter aur","expect":{"mode":"add","home":"flat-12","liters":1},"reply":"Flat 12, ek liter extra. Likh liya."}
{"id":"P12","in":"Flat 15 paav liter extra","expect":{"mode":"add","home":"flat-15","liters":0.25},"reply":"Flat 15, paav liter extra. Likh liya."}
{"id":"P13","in":"Verma ji aaj aadha liter kam","expect":{"mode":"add","home":"flat-3","liters":-0.5},"reply":"Flat 3, aaj aadha liter. Likh liya.","note":"read-back states the resulting amount"}
{"id":"P14","in":"Flat 5, ek packet extra","expect":{"mode":"add","home":"flat-5","qty":{"value":1,"unit":"packet"},"liters":0.5},"reply":"Flat 5, ek packet extra. Likh liya."}
{"id":"P15","in":"Khan sahab aaj do thaili","expect":{"mode":"set","home":"flat-5","qty":{"value":2,"unit":"packet"},"liters":1},"reply":"Flat 5, aaj do packet. Likh liya."}
{"id":"P16","in":"Singh ji, kal se roz paune do liter","expect":{"mode":"set","home":"flat-4","liters":1.75,"from":"2026-11-29","to":null},"reply":"Flat 4, kal se roz paune do liter."}
{"id":"P17","in":"Flat 12 kal dedh liter dena","expect":{"mode":"set","home":"flat-12","liters":1.5,"from":"2026-11-29","to":"2026-11-29"},"reply":"Flat 12, kal dedh liter. Likh liya."}
{"id":"P18","in":"Flat 12 kal dedh liter","expect":{"mode":"set","home":"flat-12","liters":1.5,"from":null,"needs":"which_kal"},"reply":"Aane wala kal ya beeta hua kal?"}
{"id":"P19","in":"Flat 12, kal do liter diya tha","expect":{"mode":"set","home":"flat-12","liters":2,"from":"2026-11-27","to":"2026-11-27"},"reply":"Flat 12, 27 Nov do liter. Likh liya."}
{"id":"P20","in":"B-204 kal nahi liya tha","expect":{"mode":"skip","home":"b-204","from":"2026-11-27","to":"2026-11-27"},"reply":"B-204, 27 Nov band. Likh liya."}
{"id":"P21","in":"बी 204 आज बंद","expect":{"mode":"skip","home":"b-204","from":"2026-11-28","to":"2026-11-28"},"reply":"B-204, aaj band. Likh liya."}
{"id":"P22","in":"Flat 12 kal cancel","expect":{"intent":"entry","mode":"skip","home":"flat-12","from":"2026-11-29","to":"2026-11-29"},"reply":"Flat 12, kal band. Likh liya.","note":"'cancel' with a home = skip; alone = undo"}
{"id":"P23","in":"Flat 21 parson band rahega","expect":{"mode":"skip","home":"flat-21","from":"2026-11-30","to":"2026-11-30"},"reply":"Flat 21, 30 Nov band. Likh liya."}
{"id":"P24","in":"Joshi ji parson se band","expect":{"mode":"skip","home":"flat-15","from":"2026-11-30","to":null},"reply":"Flat 15, 30 Nov se band. Likh liya."}
{"id":"P25","in":"Flat 9, phir se chalu","expect":{"mode":"resume","home":"flat-9","from":"2026-11-28","to":null},"reply":"Flat 9, aaj se chalu. Likh liya."}
{"id":"P26","in":"Gupta ji, kal se teen din band","expect":{"mode":"skip","home":null,"candidates":[{"id":"b-102","score":0.9},{"id":"flat-7","score":0.9}],"from":"2026-11-29","to":"2026-12-01","needs":"which_home"},"reply":"Kaunse Gupta ji: B-wing ya 7 number?"}
{"id":"P27","in":"7 number wale Gupta ji aaj band","expect":{"mode":"skip","home":"flat-7","from":"2026-11-28","needs":null},"reply":"Flat 7, aaj band. Likh liya."}
{"id":"P28","in":"गुप्ता जी बी विंग वाले, आज आधा लीटर","expect":{"mode":"set","home":"b-102","liters":0.5,"needs":null},"reply":"Gupta ji B-wing, aaj aadha liter. Likh liya."}
{"id":"P29","in":"Flat 21 das liter","expect":{"mode":"set","home":"flat-21","liters":10,"from":"2026-11-28","needs":"confirm_large"},"reply":"Das liter? Pakka?"}
{"id":"P30","in":"Flat 13 aaj ek liter","expect":{"intent":"entry","home":null,"problem":"unknown_home"},"reply":"Flat 13 list mein nahi hai."}
{"id":"P31","alts":[{"text":"flat 12 aaj do liter","confidence":0.55},{"text":"flat 21 aaj do liter","confidence":0.40}],"source":"voice","expect":{"mode":"set","liters":2,"candidates":[{"id":"flat-12","score":0.75},{"id":"flat-21","score":0.65}],"needs":"which_home"},"reply":"Flat 12 ya 21?","note":"n-best: 0.579*1.0+0.421*0.4 vs 0.579*0.4+0.421*1.0, ±0.01"}
{"id":"P32","in":"Flat 12 aaj do liter","source":"voice","confidence":0.6,"expect":{"candidates":[{"id":"flat-12"},{"id":"flat-21"}],"needs":"which_home","reason":"twin_low_confidence"},"reply":"Flat 12 ya 21?"}
{"id":"P33","in":"galat","expect":{"intent":"undo"}}
{"id":"P34","in":"गलत","expect":{"intent":"undo"}}
{"id":"P35","in":"Aaj kaun band hai?","expect":{"intent":"morning_list"},"reply":"Aaj teen ghar band: Gupta ji B-wing, B-204, Flat 9. Kul saadhe nau liter."}
{"id":"P36","in":"आज कौन कौन बंद है","expect":{"intent":"morning_list"}}
{"id":"P37","in":"Mahine ka bill banao","expect":{"intent":"month_bill","needs":"confirm_bill"},"reply":"Das ghar ke bill taiyaar, kul 20,962 rupaye. Bhej doon?"}
{"id":"P38","in":"Bhaiya kitne ka hai?","expect":{"intent":"unknown","problem":"not_understood"},"reply":"Samjha nahi. Aise boliye: Flat 12, aaj do liter."}
{"id":"P39","in":"","expect":{"intent":"empty"},"reply":"Awaaz saaf nahi aayi. Mic paas rakhkar phir boliye."}
{"id":"P40","in":"Flat 12","expect":{"intent":"entry","home":"flat-12","mode":null,"problem":"no_change"},"reply":"Flat 12: kya likhun? Jaise: aaj do liter."}
{"id":"P41","in":"मेहता जी, आज ढाई लीटर","expect":{"mode":"set","home":"flat-21","liters":2.5,"from":"2026-11-28"},"reply":"Flat 21, aaj dhai liter. Likh liya."}
{"id":"T01","clock":"2026-11-27T23:30:00Z","demoDate":"real","expect":{"today":"2026-11-28"},"note":"05:00 IST is still 27 Nov in UTC"}
```

### 5.12 Dialog fixtures (`test/fixtures/dialogs.jsonl`)

D04, D06, D07 and D09 changed on 29 Nov for the To send list; D17–D18 are new. `mark_sent` is the milkman tapping "Send on WhatsApp". D11–D16 (review #1 regressions) are in the file.

```jsonl
{"id": "D01", "steps": [{"say": "Gupta ji, kal se teen din band", "reply": "Kaunse Gupta ji: B-wing ya 7 number?"}, {"say": "B-wing wale", "reply": "Gupta ji B-wing, kal se teen din band.", "saved": {"home": "b-102", "mode": "skip", "from": "2026-11-29", "to": "2026-12-01"}}]}
{"id": "D02", "steps": [{"say": "Flat 12 kal dedh liter", "reply": "Aane wala kal ya beeta hua kal?"}, {"say": "aane wala", "reply": "Flat 12, kal dedh liter. Likh liya.", "saved": {"home": "flat-12", "mode": "set", "liters": 1.5, "from": "2026-11-29", "to": "2026-11-29"}}]}
{"id": "D03", "steps": [{"say": "Flat 21 das liter", "reply": "Das liter? Pakka?"}, {"say": "nahi, do liter", "reply": "Flat 21, aaj do liter. Likh liya.", "saved": {"home": "flat-21", "mode": "set", "liters": 2}}]}
{"id": "D04", "steps": [{"say": "Flat 12, aaj do liter", "reply": "Flat 12, aaj do liter. Likh liya.", "toSend": {"flat-12": "Namaste Sharma ji. Flat 12, 28 Nov: 2 liter. Galat ho to reply kijiye. — Doodh Hisaab"}}, {"say": "galat", "reply": "Pichhli entry hata di.", "undone": true, "toSend": {"flat-12": null}}]}
{"id": "D05", "steps": [{"say": "Gupta ji aaj band", "reply": "Kaunse Gupta ji: B-wing ya 7 number?"}, {"say": "pata nahi", "reply": "Phir se boliye: B-wing ya 7 number?"}, {"say": "hmm", "reply": "Theek hai, baad mein poochhunga.", "pending": 1}]}
{"id": "D06", "steps": [{"say": "Mahine ka bill banao", "reply": "Das ghar ke bill, kul 20,962 rupaye. Bhejne ke liye taiyaar karun?"}, {"say": "haan", "reply": "Das bill bhejne ki list mein.", "toSendBills": 10}, {"event": "mark_sent", "key": "bill.flat-12"}, {"say": "Mahine ka bill banao"}, {"say": "haan", "reply": "Nau bill bhejne ki list mein.", "toSendBills": 9}]}
{"id": "D07", "steps": [{"say": "Flat 12, aaj do liter"}, {"event": "mark_sent", "key": "change.flat-12", "toSend": {"flat-12": null}}, {"say": "galat", "reply": "Pichhli entry hata di. Sudhaar bhejiye.", "undone": true, "toSend": {"flat-12": "Namaste Sharma ji. Flat 12, sudhaar: 28 Nov wala pichhla sandesh galat tha. Sahi: 1 liter. Galat ho to reply kijiye. — Doodh Hisaab"}}]}
{"id": "D08", "steps": [{"say": "Flat 9 phir se chalu", "reply": "Flat 9, aaj se chalu. Likh liya."}, {"say": "Flat 9 phir se chalu", "reply": "Flat 9 pehle se chalu hai."}]}
{"id": "D09", "steps": [{"say": "Flat 12, aaj do liter"}, {"event": "mark_sent", "key": "change.flat-12"}, {"say": "galat"}, {"say": "Flat 12 aaj ek liter", "reply": "Flat 12, aaj ek liter. Likh liya.", "toSend": {"flat-12": "Namaste Sharma ji. Flat 12, sudhaar: 28 Nov wala pichhla sandesh galat tha. 28 Nov: 1 liter. Galat ho to reply kijiye. — Doodh Hisaab"}}]}
{"id": "D10", "steps": [{"say": "Gupta ji aaj band", "reply": "Kaunse Gupta ji: B-wing ya 7 number?"}, {"say": "Flat 12 aaj do liter", "reply": "Flat 12, aaj do liter. Likh liya.", "pending": 1}]}
{"id": "D17", "steps": [{"say": "Flat 12, aaj do liter"}, {"say": "Flat 12, kal se teen din band", "toSend": {"flat-12": "Namaste Sharma ji. Flat 12, 28 Nov: 2 liter. 29 Nov se 1 Dec tak doodh band. Galat ho to reply kijiye. — Doodh Hisaab"}}, {"say": "Verma ji, aadha liter extra", "toSend": {"flat-3": "Namaste Verma ji. Flat 3, 28 Nov: 0.5 liter extra (kul 1.5 liter). Galat ho to reply kijiye. — Doodh Hisaab"}}]}
{"id": "D18", "steps": [{"say": "Flat 12, aaj do liter"}, {"say": "Flat 12, aaj teen liter", "toSend": {"flat-12": "Namaste Sharma ji. Flat 12, 28 Nov: 3 liter. Galat ho to reply kijiye. — Doodh Hisaab"}}, {"event": "mark_sent", "key": "change.flat-12"}, {"say": "Flat 12, aaj dedh liter", "toSend": {"flat-12": "Namaste Sharma ji. Flat 12, 28 Nov: 1.5 liter. Galat ho to reply kijiye. — Doodh Hisaab"}}]}
```

**Ledger and bill fixtures** (seed, bill from 1 Nov to the demo date, 28 Nov):

| ID | Case | Expected |
|---|---|---|
| B01 | Seed bill | Total **₹20,962**. Flat 12 ₹1,740 (29 L). Flat 4 ₹4,935 (70.5 L × ₹70). Flat 5 ₹1,792 (56 packets × ₹32). |
| B02 | After P01 | Flat 12: 30 L, ₹1,800 |
| B03 | After P25 | Flat 9: 22 L, ₹1,320 |
| B04 | After P14 | Flat 5: ₹1,824 |
| B05 | P01, then undo | Flat 12 back to ₹1,740 |
| B06 | Seed morning list | Skipped today: b-102, b-204, flat-9 (in route order). Total 9.5 L. |
| R01 | Every entry read-back template | ≤ 8 words. Help text, the morning list and the bill are exempt. |

---

## 6. Voice flow

### 6.1 Client states

```
                 ┌──────── banners (never block the text box or chips) ────────┐
                 │ INSECURE_PAGE · MIC_DENIED · NO_MIC · NO_AUDIO_HEARD         │
                 │ NO_BROWSER_STT · STT_NETWORK · SERVER_STT_FAILED · SLOW      │
                 └──────────────────────────────────────────────────────────────┘
 IDLE ─press (button/Space)─▶ LISTENING ─release or 8 s─▶ TRANSCRIBING ─▶ THINKING ─▶ SPEAKING
  ▲     (cancels any TTS)      high beep,     low beep      (server mode     "Samajh       read-back
  │                            visible 8 s                  only)            raha hoon…")    │
  │                            countdown                                                     │
  │◀────────────────────────────────────── reply was a statement ─────────────────────────────────────┤
  │                                                                                     reply was a question
  │◀── answered, or 2 misses → pending ── next press-to-talk (no auto-listen)     ◀──────────────┘
                                          (plus on-screen option buttons, or a normal press)
```

### 6.2 Server dialog

```
READY ─ confident entry ─▶ SAVE ─▶ on the To send list (nothing is sent by itself)
  │                                   └─ "galat" ─▶ UNDONE (drops out of the unsent message)
  │                                   he taps Send ─▶ SENT; then "galat" ─▶ UNDONE + correction on the list
  ├─ needs which_home | which_kal | confirm_large ─▶ AWAITING{kind, draft, attempts}
  │        good answer ─▶ SAVE · unclear ─▶ re-ask · unclear again ─▶ PENDING list
  │        new full entry ─▶ park the draft as pending, handle the new entry
  ├─ morning_list ─▶ speak the list (and show it)
  ├─ month_bill ─▶ AWAITING{confirm_bill} ─ "haan" ─▶ one bill per home on the To send list
  └─ unknown ─▶ LLM rephrase if a key is set ─▶ AWAITING{confirm_llm} · otherwise "Samjha nahi…"
```

### 6.3 Push-to-talk details

- **Hold the big button** (`pointerdown` starts, and `pointerup`, `pointercancel` or `pointerleave` stops; `touch-action: none` and no context menu on long press). Or **hold Space**: key repeat is ignored, and Space is ignored while the text box has focus.
- **Beeps:** Web Audio, 880 Hz for 80 ms at the start and 440 Hz at the stop. Pressing cancels any read-back that is playing (barge-in).
- **8-second cap** with a visible countdown ring. After release, a "Samajh raha hoon…" spinner. If there's no answer in 10 seconds: "Der ho rahi hai. Phir boliye ya likhiye."
- **Answering a question:** press-to-talk only (decided 27 Nov). He holds the button and answers, or taps an option button. The planned 5-second auto-listen was removed so nothing is ever recorded that he didn't mean to say, and the read-back can't answer itself.
- **No-audio check** (server mode): an AnalyserNode measures the level. If it never rises above a threshold during the press, show NO_AUDIO_HEARD with "Sahi mic chuna hai? Earphones lagane se mic badal sakta hai." This is the exact failure from the masterclass demo. In browser mode, Web Speech's `no-speech` error maps to the same banner.

### 6.4 STT fallback chain and "key not set"

```
page load → GET /api/status
  ├─ Sarvam or OpenAI "ready" → SERVER MODE
  │     mic (echoCancellation, noiseSuppression, autoGainControl) → recorder → 16 kHz mono WAV
  │     → POST /api/stt → server: Sarvam (6 s timeout) → OpenAI (6 s) → 502 {tried}
  │     → 502: banner SERVER_STT_FAILED, ask him to repeat, switch to BROWSER MODE for the next press
  └─ neither ready → BROWSER MODE (what judges get)
        webkitSpeechRecognition: lang hi-IN, interimResults (live transcript), maxAlternatives 3
        → POST /api/utterance {text, alternatives, confidence}
        no SpeechRecognition in this browser → banner NO_BROWSER_STT; text box and chips still work
```

- **Status strip, always visible:** `Mic: ready · STT: Browser (hi-IN) · Sarvam: key not set · OpenAI: key not set · AI fallback: key not set`. With a key, the item shows "ready" instead.
- **Vocabulary hints:** home labels and names go to OpenAI as `prompt`, and to Sarvam if its API takes a prompt or context field (check on 28 Nov). Chrome ignores grammars, so in browser mode the fuzzy matcher does that job.
- **Audio format:** WAV, because both providers accept it and Chrome's MediaRecorder produces webm. Decode, resample to 16 kHz with an OfflineAudioContext, then encode as WAV. 8 seconds is about 256 KB, and the server limit is 1 MB with a clear error.
- **API details to check against current docs on 28 Nov:** Sarvam `POST https://api.sarvam.ai/speech-to-text`, header `api-subscription-key`, multipart `file`, `model`, `language_code=hi-IN`. OpenAI `POST /v1/audio/transcriptions`, `model`, `language=hi`, `prompt`. Model names come from environment variables, so a model change needs no code change.

### 6.5 Read-back

- `speechSynthesis`, the first `hi-IN` voice (a local one if available), rate 1.1, speaking the **Devanagari** text ("फ्लैट 12, आज दो लीटर। लिख लिया।"). Voices load asynchronously, so wait for `voiceschanged`.
- With no hi-IN voice: use an `en-IN` voice reading the Roman text. With no voice at all: show the text with the note "hi-IN voice nahi mili".
- Quantities are spoken as Hindi words (1.5 → dedh, 1.75 → paune do), using the inverse of §5.3. The same function builds the on-screen Roman text.

| Situation | Reply (Roman) | Words |
|---|---|---|
| Set today | Flat 12, aaj do liter. Likh liya. | 6 |
| Add | Flat 3, aadha liter extra. Likh liya. | 6 |
| Skip range | Gupta ji B-wing, kal se teen din band. | 8 |
| Resume | Flat 9, aaj se chalu. Likh liya. | 6 |
| Undo | Pichhli entry hata di. | 4 |
| Which home | Flat 12 ya 21? · Kaunse Gupta ji: B-wing ya 7 number? | 4 · 7 |
| Which kal | Aane wala kal ya beeta hua kal? | 7 |
| Over 5 L | Das liter? Pakka? | 3 |
| Unknown home | Flat 13 list mein nahi hai. | 6 |
| Undo after sending | Pichhli entry hata di. Sudhaar bhejiye. | 6 |
| Bills prepared | Das bill bhejne ki list mein. | 5 |

### 6.6 Banners (each one gives a Hinglish line and an English line)

| Trigger | Banner |
|---|---|
| `!window.isSecureContext` (for example http://0.0.0.0:3000 or a LAN IP) | "The mic only works on a secure page. Open http://localhost:3000 or an HTTPS link." |
| Permission `denied` / `NotAllowedError` | "Mic permission is blocked. Click the lock icon → Microphone → Allow, then reload." |
| `NotFoundError` / `audio-capture` | "No microphone found. Check your mic or earphones." |
| No level during the press / `no-speech` | "No sound heard. Is the right mic selected? Plugging in earphones can switch it." |
| No SpeechRecognition | "This browser has no speech-to-text. Use Chrome, or type below." |
| Web Speech `network` | "Browser speech-to-text needs internet. Type below to keep going." |
| Server STT 502 | "Sarvam and OpenAI both failed. The next press uses the browser mic." |

---

## 7. Seed data and test chips

The homes are listed in route order. Names are generic, phone numbers are fake (`+91 90000 000NN`), and no real people are involved.

| id | Label | Name | Qualifier | Usual | Price | Aliases (extra) | Seed history (demo date D = 28 Nov) |
|---|---|---|---|---|---|---|---|
| flat-12 | Flat 12 | Sharma ji | — | 1 L | ₹60/L | शर्मा, फ्लैट 12 | +1 L on 15 Nov (guests). **Twin of Flat 21.** |
| flat-21 | Flat 21 | Mehta ji | — | 1.5 L | ₹60/L | मेहता | **Twin of Flat 12.** |
| b-102 | B-102 | Gupta ji | B-wing wale | 1 L | ₹60/L | गुप्ता, बी विंग | Skipped 27–29 Nov. Spoken as "Gupta ji B-wing". **Gupta #1.** |
| flat-7 | Flat 7 | Gupta ji | 7 number wale | 2 L | ₹60/L | गुप्ता | Skipped 10–12 Nov. **Gupta #2.** |
| b-204 | B-204 | Iyer ji | — | 1 L | ₹60/L | अय्यर, बी 204 | Skipped 28 Nov (today). |
| flat-5 | Flat 5 | Khan sahab | — | 2 packets (0.5 L each) | ₹32/packet | खान, ख़ान | **Packet home.** |
| flat-3 | Flat 3 | Verma ji | — | 1 L | ₹60/L | varma, वर्मा | — |
| flat-9 | Flat 9 | Reddy ji | — | 1 L | ₹60/L | रेड्डी | Skipped from 22 Nov, open-ended (travelling), for the "phir se chalu" demo. |
| flat-4 | Flat 4 | Singh ji | — | 2.5 L | ₹70/L | सिंह | 3 L on 20 Nov. |
| flat-15 | Flat 15 | Joshi ji | — | 0.5 L | ₹60/L | जोशी | +0.25 L on 5 Nov. |

- **Flat 13 doesn't exist on purpose**, so the unknown-home case can be shown.
- Seed dates are stored as offsets from D. That keeps the seed fresh if `DEMO_DATE=real`, but the bill totals in B01 hold only for D = 28 Nov.
- The demo date shows on screen with a date picker, so the presenter can jump to 30 Nov for a "true" month end.

**Test chips** go through exactly the same route as voice: `POST /api/utterance` with `source: "chip"`. They are shown in demo order.

| # | Chip | Shows |
|---|---|---|
| 1 | Aaj kaun band hai? | morning list (P35) |
| 2 | Flat 12, aaj do liter | set + read-back + on the To send list (P01) |
| 3 | Galat | undo, drops out of the unsent message (D04) |
| 4 | Gupta ji, kal se teen din band | two Guptas → question (P26) |
| 5 | B-wing wale | answer (D01) |
| 6 | Flat 12 kal dedh liter | kal → question (P18) |
| 7 | Aane wala | answer (D02) |
| 8 | Verma ji, aadha liter extra | add (P10) |
| 9 | Flat 5, ek packet extra | packet home (P14) |
| 10 | Flat 9, phir se chalu | resume (P25) |
| 11 | B-204 kal nahi liya tha | past kal (P20) |
| 12 | मेहता जी, आज ढाई लीटर | Devanagari + fraction (P41) |
| 13 | 🎙 Noisy: Flat 12 / 21 | n-best → "Flat 12 ya 21?" (P31) |
| 14 | Flat 21 das liter | over-5 L guard (P29) |
| 15 | Flat 13 aaj ek liter | unknown home (P30) |
| 16 | Bhaiya kitne ka hai? | off-topic (P38) |
| 17 | Mahine ka bill banao | bill + confirm (P37) |
| — | Haan · Nahi · option buttons | appear only while a question is open |

**Screen layout** (mobile-first; the screen exists for demos, and the milkman would use it with the phone in his pocket):
- status strip and demo date
- banner area
- big push-to-talk button ("Hold Space")
- live transcript, the parsed-entry card (fields, scores, trace) and the reply (Roman + Devanagari)
- a question card with option buttons
- the chips
- the text box
- today's homes, with change and skip badges
- the To send list (one-tap Send on WhatsApp, Sent, Mark not sent); in the milkman's Hindi view, "संदेश भेजें (N)"
- the month bill (day-by-day table per home)
- the pending list
- Reset demo

---

## 8. Scope

**In scope (must work by CP3):**
- Push-to-talk only (button + Space), beeps once the mic is really on, a visible 8-second cap
- Browser Web Speech (hi-IN) path with zero keys, plus the server STT chain Sarvam → OpenAI, showing "key not set"
- The deterministic parser (§5): Roman and Devanagari, number words, set/add/skip/resume and "kam", the kal rule, fuzzy matching with the confidence gap, the twin rule, n-best, the guards
- Clarification questions (which home, which kal, over 5 L, bill confirmation); two misses go to the pending list
- Spoken read-back of ≤ 8 words (hi-IN), with Roman and Devanagari on screen
- Undo ("galat" or "cancel"): an unsent entry drops out of its message; a sent one adds a correction
- The To send list (29 Nov, replaces the simulated outbox): one message per home, sent by him with a wa.me link, Mark not sent, and an optional WhatsApp number per home
- The morning "aaj kaun band hai" list
- The month bill from the 1st to the demo date: day-by-day on screen, with runs of identical days compressed in the WhatsApp text
- 10 seed homes with history, test chips, the text box, Reset, and the demo date control
- All the banners in §6.6
- The LLM rephrase fallback (key only, always asks "Sahi hai?")
- Utterance log download (text only), used to turn real phrases into fixtures
- README, `.env.example`, tests, and the pre-commit secret check

**Stretch (only after CP3, in this order):**
1. Devanagari → Roman transliteration for names beyond the seed aliases
2. GitHub Actions running `npm test` and `docker compose build`
3. Wispr Flow dictation into the text box shown in the video (needs testing, no code)
4. "Route khatam": settle pending items by voice
5. "Naya ghar": add a home by voice
6. Dates like "28 tarikh" and weekday names
7. Sarvam's chat model as a second LLM fallback

**Cut (per the build notes, plus Round 1 items outside the one flow):**
- neckband Media Session button
- IndexedDB offline queue and "network nahi hai" queueing
- automatic WhatsApp sending through the Business API (Round 3 option); families reply to him in WhatsApp itself
- login and accounts, more than one milkman
- analytics
- saving noisy clips and replaying them at the end of the route
- regional languages beyond Hindi, Hinglish and Indian English
- UPI and payments

The deck lists cut items under the roadmap and never claims them as built. For example, the playbook's "offline IndexedDB queue" moat is not built.

---

## 9. Build schedule (27–30 Nov, IST)

Who does what: **You** is the builder (the human). **Code** is the coding agent. **Review** is the second-model reviewer.

### Fri 27 Nov: foundations and parser
| Time | Who | Task |
|---|---|---|
| 09:00 | You | Read this plan and answer Q1–Q5 (§13). |
| 09:30 | Code | `git init` in `milk-ledger/`. **Commit #1: `.gitignore` only.** Add `scripts/check-secrets.sh` and the pre-commit hook. **After your OK**, create the private GitHub repo with `gh` and push. → **CP0** |
| 10:00 | You / Code | Start Docker Desktop. `package.json`, Dockerfile, compose file, Express shell, `/api/health`, `/api/status`, a placeholder main screen. → **CP1:** fresh clone, no `.env`, `docker compose up --build`, http://localhost:3000 shows the app shell with "key not set". |
| 11:00–19:00 | Code | `lexicon` → `normalize` → `numbers` → `dates` → `match` → `parser`, with P01–P41 and T01 as tests. |
| 19:00–22:00 | Code | `ledger`, `bill`, `replies`, plus B01–B06 and R01. → **CP2:** `npm test` passes for all core fixtures. |
| Evening | You | Confirm the milkman for 6:00–7:30 tomorrow (questions in §9.1). |

### Sat 28 Nov: the voice loop, end to end
| Time | Who | Task |
|---|---|---|
| 06:00–07:30 | You | **Milkman interview, no app yet** (§9.1). Write down his exact phrases. Ask for consent before any quote or clip. |
| 08:00 | Code | Add his phrases to the fixtures, with expected outputs agreed with you. Adjust the lexicon and thresholds. |
| 08:30–12:30 | Code | `dialog` (D01–D10), API routes, `store` and snapshot, outbox and undo window, reset and demo date. |
| 12:30–17:00 | Code | Front end: layout, chips, text box, homes, outbox, bill, push-to-talk, Web Speech, beeps, banners, read-back. Check the Sarvam and OpenAI docs, then build the STT adapters and the chain. |
| 17:00–18:00 | You + Code | Zero-key run-through in Chrome from a fresh clone: mic, typed text and chips. → **CP3:** the §1 flow works end to end with no keys. |
| 18:00 | Review | **Review #1** at the CP3 commit → `REVIEW.md`. |
| 19:00–21:00 | Code | Fix review #1 blockers. **After your OK**, deploy the HTTPS live link (zero keys). → **CP4:** the mic works on your Android phone through the link. |
| 21:00 | Code | Deck outline (text only) for you to fill with the interview insight. |

### Sun 29 Nov: real-user test, fixes, going public, video
| Time | Who | Task |
|---|---|---|
| 06:00–07:30 | You | **Hands-on test with the milkman** on a phone through the live link (§9.2). Passing means he finishes the 3 tasks unaided. |
| 08:00–12:00 | Code | Fix what the test found, plus the rest of review #1. His misheard phrases become fixtures (from `/api/log`). |
| 12:00 | Review | **Review #2:** a fresh clone with no `.env`, the full flow, key leaks (repo, history, `public/`, API responses, logs), DevTools Network, and edge cases. |
| 13:00–16:30 | Code | Fix review #2 blockers and majors. Final README. |
| 16:30 | Code | **CP5: code freeze**, tag `round2-submit`. After this, only blocker fixes. |
| 16:30–17:30 | Code / You | Secret scan of the full history (§10.3) → **you approve** → make the repo public → turn on secret scanning and push protection → **a friend clones it and runs `docker compose up`.** → **CP6** |
| 18:00–20:30 | You | Record the demo (§11.2) on the frozen build. Upload to YouTube as unlisted. |
| 20:30–23:00 | You + Code | Deck draft with the real milkman insight and test results. |

### Mon 30 Nov: finalize and submit
| Time | Who | Task |
|---|---|---|
| 07:00–09:00 | You + Code | Deck → PDF. Check it is ≤ 10 MB and ≤ 30 pages, and that the text is selectable (`pdftotext`). Re-check the video: ≤ 3:00, plays when logged out. |
| 09:00 | Code | Last fresh-clone run. Live link check. → **CP7** |
| 10:00 | You | Fill in the form, Save draft, check every field, tick the boxes, **Submit**. Watch for the auto-check email. If it bounces back to draft, fix and resubmit. → **CP8 by 11:00** |
| After | All | No pushes that change behaviour. Keep the repo, video and link live **through 4 Dec**. |

### 9.1 Milkman interview (28 Nov, about 10 minutes, no app)
1. How do you remember changes today: memory, a paper card, your phone?
2. How many homes are on your route, and how long does it take?
3. When a family says "kal", what do you take it to mean? Has it ever gone wrong?
4. How often is a month-end bill disputed? What happens then?
5. Say these changes the way you normally would: an extra half liter, off for 3 days, start again, two packets.
6. Loose milk, packets or both? Price per liter?
7. Do you use WhatsApp with customers? Voice notes?
8. Would you press a button on earphones and speak? Do you have a neckband?

### 9.2 Hands-on test script (29 Nov)
Give him the phone with the app open and don't coach him.
1. "Find out who is off today."
2. "Tell it Flat 12 wants 2 liters today."
3. "That was wrong. Undo it."
4. Optional: "Gupta ji is off for 3 days from tomorrow."

Note down: where he hesitates, words that were misheard, time per task, and his own words. Record audio or video only with his consent, and never put it in the repo.

---

## 10. Review, security and release

### 10.1 Second-model review
- **Reviewer:** a separate agent on a different model, run by the owner (the coding agent can't reach it). It reviews a committed SHA, from a clone in a scratch folder.
- **Reviewer brief:**
  > You are the reviewer. Edit nothing except `milk-ledger/REVIEW.md`.
  > 1. Clone the repo at commit `<SHA>` into a temp folder. With no `.env`, run `docker compose up --build` and open http://localhost:3000. Confirm the main screen and the "key not set" items.
  > 2. Run `npm test`.
  > 3. Type every phrase from PLAN.md §5.11 into the text box and note any mismatch.
  > 4. Hunt for: key leaks (files, git history, `public/`, API responses, logs); date bugs at 05:00 IST; the port binding; body limits; transcript text rendered as HTML; races in the To send list (a tap while another phone adds an entry, Mark not sent), wa.me link encoding, WhatsApp numbers never logged; unhandled promise errors; what happens when Sarvam or OpenAI time out.
  > 5. Write findings as R-01, R-02… with severity (blocker / major / minor), `file:line`, steps to reproduce and a suggested fix. Never paste key values.
- **Fix tracking:** the coding agent commits fixes as `fix(R-03): …` and keeps the status table in §10.4. It never edits `REVIEW.md`.

### 10.2 Keeping secrets out
- `.gitignore` is commit #1, with `.env` as its first line.
- Keys live only in server environment variables, never in `public/`.
- `/api/status` returns only the words "ready" or "key not set", never a key or its length. Keys are never logged.
- A pre-commit hook runs `scripts/check-secrets.sh`. It blocks a staged `.env`, `sk-…`-style tokens, `api-subscription-key` values, and long random strings next to "key" or "token".
- Placeholder detection (§3) means a copied `.env.example` never fires real API calls.
- On any live link with a key: a hard billing cap at the provider, plus a per-IP limit on `/api/stt` (30 calls per 10 minutes).

### 10.3 Going public (29 Nov, after the freeze)
1. Run `scripts/gitleaks.sh` (gitleaks v8.24.0 over the full history and the tracked working tree, via Docker if gitleaks isn't installed; `.gitleaks.toml` adds rules for the OpenAI project-key and Sarvam formats, which the default rules miss). The same scan runs in GitHub Actions on every push (`.github/workflows/checks.yml`). Then grep `git log -p --all` for key patterns.
2. Confirm `git log --all -- .env` is empty, and that nothing large or private was ever committed.
3. Grep `public/` for key patterns. Check DevTools Network on the running app.
4. **Ask the owner**, then run `gh repo edit --visibility public`. Turn on secret scanning and push protection, which are free for public repos.
5. Have a friend run `git clone` and then `docker compose up` on their machine. Fix anything they hit.

### 10.4 Review status
Review #1 (reviewed at `25b96c2`, 27 Nov). Regression tests are tagged with the finding ID in the test name (`P42 [R-03] …`).

| ID | Severity | Finding | Status | Commit | Test |
|---|---|---|---|---|---|
| R-01 | Blocker | New entry for another home during "Pakka?" saved to the asked home | Fixed | `40337b4` | D11 |
| R-02 | Blocker | "haan, das liter" re-asked "Pakka?" forever | Fixed | `3c6da7c` | D12–D14 |
| R-03 | Blocker | "kal do liter nahi diya tha" saved 2 L instead of a day off | Fixed | `17178d9` | P42–P44 |
| R-04 | Blocker | Server-mode answer-window silence showed a mic error and parked the question | Fixed; check in the live Chrome test | `66cbe25` | manual |
| R-05 | Major | "500 ml" read as 500 L; packet homes confirmed in liters | Fixed | `da977e7` | P45–P48, D15–D16 |
| R-06 | Major | Start beep before the mic opened (clipped first syllable); quick tap showed "no sound" | Fixed; check in the live Chrome test | `db915eb` | manual |
| R-07 | Major | No `trust proxy`: all hosted users shared one rate-limit bucket | Fixed (`TRUST_PROXY`, default 1) | `e5b6f8a` | api test |
| R-08 | Major | Overlapping presses, chip taps and replies | Fixed; check in the live Chrome test | `873e009` | manual |
| R-09 | Major | "kam" down to zero said "0 liter" | Fixed | `ce84149` | P49–P50, ledger test |
| R-10 | Minor | "a 2 extra" read as wing A-2 | Fixed | `acc615f` | P51–P53 |
| R-11 | Minor | Family sahi/galat buttons shown while the message was still queued | Fixed; the buttons were removed on 29 Nov (manual WhatsApp) | `da3c1c6` | manual |
| R-12 | Minor | Test-count drift, `pendingView` null for bill/AI questions, dead code | Fixed | `5157b1f` | api test |

Found while fixing, not in the review: "Gupta ji B-102 aaj band" asked "Kaunse Gupta ji?" even though the number names B-102, because the second Gupta's name score (0.9) broke the confidence gap. **Fixed 29 Nov:** when some home's number matches what was said, a home whose number is unrelated keeps only half its name score. A related number (12 ↔ 21) still asks. Tests P54–P58.

---

## 11. Deck and demo video

### 11.1 Deck (PDF, ≤ 30 pages, ≤ 10 MB, text only is read)
**Format (decided 27 Nov):** a concise, text-only PDF. Substance over visual flash.
- Plain headings and short bullets on every page. No screenshots carrying meaning, no charts that need explaining. Any image is decoration, and its point is also written as text.
- About 15 pages, well under 30. Each page answers one question a judge would ask.
- **The narrative is built on the field insights:** the milkman's own words, what he did unaided on the live link, where he got stuck and what we changed. Pages 2, 3 and 8 come from the 28–29 Nov interview and test, not from desk research. Anything not confirmed by him is labelled a guess.
- Exported from a plain document (Markdown or Docs) to PDF, so the text is selectable and machine-readable.

Planned pages:
1. **Title:** a milk ledger the doodhwala runs by voice
2. **The insight**, in the milkman's own words (from 28 Nov)
3. **Problem:** changes arrive at the door, memory or a paper card, disputes at month end
4. **Why voice:** wet hands, can and measure, no counter. Voice for input and trust (read-back in his ear), text for records (the family's WhatsApp message, which he checks and sends himself; the bill).
5. **Solution:** the one flow from §1: he speaks at the door, reviews at home, then sends each family its message with one tap (§1.1)
6. **Proven → Better → New**
7. **What's built:** zero-key deterministic parser, number of test phrases, what the demo shows
8. **User test results:** what he did unaided, where he got stuck, what we changed
9. **Who it's for and the market:** sources from Round 1. Super-spreaders and "30–100+ doors" are **labelled as guesses** until a milkman confirms them.
10. **Dependencies, costs, risks and what happens if they fail:**
    - Sarvam (main STT), OpenAI (backup STT and the LLM rephrase)
    - Web Speech (needs Chrome and Google's servers), browser TTS voices
    - WhatsApp: click-to-chat links (`wa.me`), so **no WhatsApp API cost**, no business account; he sends each message himself. The official Business API (per-message cost, template approval) is a Round 3 option only.
    - hosting
    - Fallback in every case: the parser runs with no AI at all
    - Prices are checked on the providers' official pages on 29 Nov, never guessed.
11. **Defensibility:** the domain grammar and error recovery, and the two-sided trust loop with families (he checks before sending, so nothing wrong reaches a family; they reply to him directly)
12. **Go-to-market:** the first 10 milkmen (starting from the one we met and his network), the WhatsApp footer loop, a pricing hypothesis
13. **Pilot and metrics** (Round 1): disputes down ≥ 50%, galat replies < 5%, billing < 15 minutes, 7 of 10 still using it daily at week 8
14. **Think Big: one voice ledger engine, every doorstep route.** Milk is the first vertical, not the only one. Any daily or recurring doorstep delivery has the same shape: a route of homes, a usual quantity, changes said at the door, and a month-end bill. The same engine covers:
    - **Water cans** (20 L jars): "B-204 do can extra", "Flat 9 is hafte band". Unit: can; a deposit per jar.
    - **Newspapers:** "Flat 12 kal se Hindustan Times bhi", "Gupta ji 10 din bahar hain". Unit: copy; titles per home; monthly bill minus the days off.
    - **Tiffin / dabba:** "Mehta ji aaj lunch nahi, sirf dinner". Unit: meal; lunch or dinner slots; per-meal price.
    - **What carries over unchanged:** home matching with the confidence gap, the "kal" rule, skip / resume / extra / kam, read-back, undo, the check-then-send WhatsApp loop, the day-by-day bill. **What changes per vertical:** the unit words, the price rule and a few product names in the lexicon. That is a data file, not new code.
    - Market sizes for these verticals are hypotheses until sourced; say so on the page.
15. **Round 3 roadmap:** neckband button, offline queue, optional automatic sending through the WhatsApp Business API, voice setup, regional languages, the first non-milk vertical. Built by voice with Wispr Flow. Links: the live link, the repo, the video.

Don't cite "Vobiz", and remember the transcript renders Sarvam as "server".

### 11.2 Demo video (≤ 3:00, aim for 2:40; YouTube, unlisted)
| Time | Shot |
|---|---|
| 0:00–0:12 | The problem in one line (milkman clip only with consent) |
| 0:12–0:25 | Terminal `docker compose up` → localhost:3000 → status strip shows "key not set" |
| 0:25–0:40 | Hold Space: "Aaj kaun band hai?" → spoken list |
| 0:40–0:55 | "Flat 12, aaj do liter" → read-back, message on the To send list |
| 0:55–1:15 | "Gupta ji, kal se teen din band" → question → "B-wing wale" |
| 1:15–1:25 | "galat" → undone, drops out of the message |
| 1:25–1:40 | "Flat 12 kal dedh liter" → kal question → "aane wala" |
| 1:40–1:55 | Devanagari chip, then the noisy chip → "Flat 12 ya 21?" |
| 1:55–2:15 | At home: "संदेश भेजें" → reads the messages → taps "WhatsApp पर भेजें" → WhatsApp opens with the text filled in |
| 2:15–2:35 | "Mahine ka bill banao" → "haan" → one bill per home on the list, sent with one tap |
| 2:35–2:50 | Real milkman test: result and one quote |
| 2:50–3:00 | Close: works with zero keys, repo link |

- **English captions** for every spoken line, since judges may not speak Hindi.
- **Check the audio before recording:** QuickTime doesn't capture system audio, so the read-back would be silent. Use an app that captures system audio, or play through speakers. Test the mic route with earphones in and out.

---

## 12. Risks

| # | Risk | Effect | Mitigation |
|---|---|---|---|
| 1 | Web Speech hi-IN mishears, works only in Chrome, needs internet | Voice demo fails for a judge | Text box and chips drive the full flow. A tolerant parser. Clear banners. Sarvam (with my key) for the video. |
| 2 | UTC vs IST dates (5 am IST is the previous day in UTC) | Entries land on the wrong day | All dates through `Asia/Kolkata`. Test T01. |
| 3 | Compose pitfalls: `env_file`, binding to 127.0.0.1, port 3000 busy, CPU architecture | "Doesn't start", which fails the round | `${VAR:-}`, `0.0.0.0`, no native modules, fresh-clone and friend tests. README covers a busy port. |
| 4 | Judge opens 0.0.0.0 or a LAN IP | Mic blocked | INSECURE_PAGE banner and README: "open http://localhost:3000". |
| 5 | Read-back echo triggers the auto-listen | The app answers itself | Removed: there is no auto-listen; answers are push-to-talk or a tap. |
| 6 | No hi-IN voice on the judge's machine | Silent read-back | Fall back to en-IN, then to text with a note. |
| 7 | Sarvam or OpenAI API changes | Server STT breaks | Check docs on 28 Nov, small adapters, model names in env, 6 s timeouts, browser fallback. |
| 8 | A key in git history | Leak when the repo goes public | `.gitignore` first, pre-commit hook, gitleaks over the full history, private until scanned. |
| 9 | Milkman unavailable or the test fails late | No real insight, weak deck | Book today, line up a backup milkman, run the 28 Nov interview without the app, use the phone link on 29 Nov. |
| 10 | Too many questions (bare "kal", twin rule) | Annoying, slow at the door | Thresholds in one config, tuned with real phrases, question Q8. |
| 11 | Scope creep, solo, 3.5 days | Nothing works end to end | Strict cut list, stretch work only after CP3, freeze at 16:30 on 29 Nov. |
| 12 | Video without read-back audio, or over 3:00 | Weak or rejected demo | Audio check, aim for 2:40, captions, rehearse once. |
| 13 | Live link sleeps or burns credits | Bonus lost, or a bill | Zero keys on the link (or a hard cap and rate limit). It's optional, never a reason to fail. |
| 14 | Submit is final and checked automatically | A late fix is impossible | Submit by 11:00 on 30 Nov, which leaves a whole day to fix a bounce. |
| 15 | Pinned demo date confuses a judge | "Why 28 Nov?" | Visible label and date picker. README explains why. |

---

## 13. Open questions for you

**Answered on 27 Nov:**
1. **GitHub:** yes, create the private repo now. Repo name: `doodh-hisaab`, to match the product name.
2. **Project name:** **Doodh Hisaab**. It's used in the UI, the deck and the WhatsApp footer.
3. **Reviewer:** a separate agent that only the owner can run. The coding agent writes the brief (§10.1). The owner runs the review and the findings land in `REVIEW.md`.
4. **Keys:** the owner has keys for their own testing and the video. They go in `milk-ledger/.env` (gitignored), which the owner fills in. The coding agent never handles key values.
5. **Milkman:** available for the interview and the hands-on test, and the owner will get his consent for a quote and a clip.

**Can wait until 28 Nov:**
6. **Live link:** yes (27 Nov), for the owner's phone, the milkman and the judges. `render.yaml` is ready (Render free plan, per-visitor ledgers, pinned date, daily cap). Still open: the owner's Render account and whether a fresh, capped Sarvam key goes on it.
7. ~~**Secret scanner:**~~ Answered 27 Nov: gitleaks through its official Docker image (`scripts/gitleaks.sh`, plus CI).
8. **Bare "kal"** ("Flat 12 kal dedh liter"): keep the Round 1 rule of asking, or default to tomorrow? We should ask the milkman.
9. ~~**Demo date**~~ Answered 27 Nov: pinned to 28 Nov 2026 locally and on the live link; "Reset demo" is in the header.
10. **Deck source, video script and milkman notes:** keep them outside the repo, e.g. in `../Round2_Deliverables/`? That needs your OK because it's outside this folder.
11. **`REVIEW.md` in the public repo** (it shows the cross-model QA) or kept local?
12. ~~**Auto-listen**~~ Answered 27 Nov: removed. Push-to-talk only, so the operator has full control.

---

## Appendix: definition of done (matches the submission form)
- [ ] The repo is public. `docker compose up` on a fresh clone with **no `.env`** shows the main screen at **http://localhost:3000**.
- [ ] Zero keys: chips, the text box and the Chrome mic drive the whole §1 flow. Key-only features show "key not set".
- [ ] `.env.example` lists every variable with placeholders, and no real key is anywhere in the history.
- [ ] About 300+ lines of our own code, committed 27–30 Nov. `npm test` passes.
- [ ] Tested with at least one real milkman, and his findings are fixed.
- [ ] Two second-model reviews done, with blockers fixed.
- [ ] YouTube video ≤ 3:00, public or unlisted, showing real voice use.
- [ ] Deck PDF ≤ 30 pages and ≤ 10 MB, text selectable, covering problem and solution, market, dependencies with risks, and go-to-market.
- [ ] Optional live link over HTTPS, same build, no login.
- [ ] Submitted by 11:00 on 30 Nov. Everything kept live through 4 Dec.
