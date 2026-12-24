# Plan: understanding natural radio phrasing with Claude

Status: proposed, not started.

## Goal

"United 1234, pushback approved, expect runway 14", "UAL1234, pushback approved, expect runway 14" and "United twelve thirty-four, you can push now and start, plan on fourteen" should all do the same thing. Anything unclear should make the pilot ask, never guess.

## What is wrong today

`src/radio/commands.ts` looks for keywords anywhere in the sentence. That misses valid phrasing and, worse, accepts the opposite of what was said. Tested on the current code:

| You say | Today |
| --- | --- |
| "you can push now and start, plan on fourteen" | Not understood |
| "do not cross runway 18" | **Clears the crossing** |
| "you are not cleared for takeoff" (with runway 14 named) | **Clears takeoff** |
| "expect takeoff clearance runway 14 in two minutes" | **Clears takeoff** |
| "runway 14, not cleared to land" | **Clears landing** |
| "pushback not approved, stand by" | **Approves pushback** |

Adding a model behind these rules would not help, because the rules would answer first and be wrong. So the rules have to become strict before the model is added.

## Design

```text
your text
  -> 1. strict rules      whole sentence matches a known form -> instruction
  -> 2. Claude            only if the rules did not match all of it
  -> 3. grounding check   callsign, runway and taxiways must appear in your text
  -> 4. game rules        is this valid for the aircraft right now?
  -> aircraft acts and reads back, or the pilot says "say again" / "unable"
```

Principles, all from `implementation-spec.md` section 3.1:

- **Claude only translates.** It returns structured data. It never changes the world, and its output passes the same validation as typed rules.
- **Unclear means no action.** Negated, advisory ("expect", "plan on") or partly understood text grants nothing.
- **All or nothing.** If one part of a compound instruction is not understood, no part is applied.
- **It works offline.** With no key, no network or a timeout, the strict rules still work and the status line says so.
- **Replay never calls the model.** The parsed instruction is stored with the radio entry.

### The structured instruction

One type shared by the rules, the model and the game:

```ts
type Clause =
  | { kind: "push_start" }
  | { kind: "taxi"; runway: Runway; via: Taxiway[] }
  | { kind: "hold_short"; runway: Runway }
  | { kind: "cross"; runway: Runway; at: Taxiway | null }
  | { kind: "line_up_wait"; runway: Runway }
  | { kind: "takeoff"; runway: Runway }
  | { kind: "cancel_takeoff" }
  | { kind: "land"; runway: Runway }
  | { kind: "go_around" }
  | { kind: "expect_runway"; runway: Runway }   // advisory, grants nothing
  | { kind: "stand_by" };                       // grants nothing

type Parsed = {
  status: "ok" | "unclear" | "unsupported";
  callsign: string | null;       // an aircraft ID on the desk, or null
  clauses: (Clause & { quote: string })[];  // quote = the exact words it came from
  notUnderstood: string[];       // any leftover words that carry meaning
};
```

`quote` and `notUnderstood` are the safety features. The game checks that each quote really is in your text and that the runway and taxiways in the clause match the quote. If anything is left in `notUnderstood`, nothing is applied.

"Unsupported" covers understood instructions the game cannot do yet, such as headings, so the message can say that instead of "not understood".

### The Claude call

- **Where:** a small Node endpoint, `POST /api/parse`. The key stays on the server and never reaches the browser.
- **How:** the official `@anthropic-ai/sdk`, `messages.parse()` with a Zod schema (structured outputs), low effort, one request per transmission.
- **Sent:** your text, the frequency, and the callsigns on the desk. Not aircraft state: if the model knew United was waiting for takeoff, it could "helpfully" read a garbled sentence as a takeoff clearance.
- **Prompt:** fixed instructions and examples first, so they can be cached. The changing part goes last.
- **Failures:** a refusal, `schema_enforcement_failed`, truncated output, API error or timeout all become "say again". SDK retries are off, because each retry adds a full timeout to your wait.
- **Not used:** agents, tools or conversation history. This is one translation.

### Which model

To be decided by measurement in step 5, through a `PARSER_MODEL` setting.

| Model | Price per 1M tokens (in / out) | Rough cost per 1,000 calls |
| --- | --- | --- |
| Claude Opus 5.6 (starting point) | $4 / $20 | about $7.50 |
| Claude Haiku 5.5 | $0.10 / $0.50 | about $0.20 |

The cost estimates assume 1,500 cached prompt tokens, 300 new tokens and 300 output tokens. Real usage may differ, and most common phrases never reach the model. Opus 5.6 requires 30-day data retention on the API account.

Haiku is the likely winner for a short translation like this, if it passes the same safety tests.

### While you wait

The simulation keeps running, at up to 4x speed.

- Your transmission appears in the log at once, with "Pilot is listening…" in the status line.
- The answer is validated against the world **when it arrives**, not when you pressed Send. If the arrival has already gone around, a late landing clearance is refused normally.
- Transmissions are handled in the order sent. Restarting the shift discards pending ones.
- Timeout: 4 seconds, then "say again". Adjust after measuring.

## API key setup

1. Create a key in the Claude Console, ideally in its own workspace with a low spend limit.
2. Put this in `.envrc` in the project folder:

   ```bash
   export ANTHROPIC_API_KEY=your-key
   ```

3. Run `direnv allow`, then start the dev server from that same terminal. A server that was already running will not see the key.

`.envrc` is already ignored by git (`.env*` in `.gitignore`), which matters because this repo is public. Never name the variable `VITE_...`: Vite copies those into the browser code.

## Steps

Each step ends with the tests passing and is its own commit.

**1. Split understanding from acting.** Add `src/radio/intent.ts` (the types above) and `src/radio/apply.ts` (all current state checks and readbacks, taking clauses instead of text). Existing behavior and all 21 tests stay the same.

**2. Make the rules strict.** Add `src/radio/rules.ts`: normalize callsigns, "one four", "fourteen", phonetic letters and synonyms, then require the *whole* sentence to match. Everything in the "wrong today" table becomes a test. This fixes the reversed clearances and your UAL1234 example with no model.

**3. Add the endpoint.** `server/parse.ts` holds the prompt, schema and Claude call. It is mounted in the Vite dev server, so `npm run dev` still starts everything. It limits text to 240 characters, accepts local requests only, and never logs the key.

**4. Connect it.** `src/radio/interpret.ts` runs rules, then Claude, then the grounding check. Add the pending state, ordering, timeout and offline message. The log shows what was understood, for example "Understood as: push and start, expect runway 14".

**5. Measure and choose the model.** Write about 100 labeled phrases: every instruction in several wordings, compound instructions, typos, similar callsigns, and at least 30 that must grant nothing. `npm run eval:radio` runs them against the real API. It costs money, so it is run by hand and is not part of `npm test`.

**6. Check in the browser.** Play a departure, the Cessna and the arrival using casual phrasing, then again with the key removed.

## Done when

- **Zero** wrongly granted clearances across the test phrases. This is a hard gate for any model.
- At least 95% of valid phrases are understood correctly.
- 95% of model answers arrive within 2 seconds. This is a target, not yet measured.
- With no key or network, the documented phrases still work.
- The key does not appear in the built `dist` files or the git history.

## Not included

- **Voice input.** It can feed the same path later.
- **Approach instructions** (headings, altitudes). The game does not simulate them yet.
- **Public hosting.** A public endpoint would let anyone spend your credits, so it needs a login or strict rate limits first.

## Decisions for you

1. **Model:** start with Opus 5.6 and switch to Haiku 5.5 if it passes the same tests (recommended), or use one from the start.
2. **Showing the interpretation:** always show "Understood as…" for model-parsed messages (recommended), or only when something is refused.
