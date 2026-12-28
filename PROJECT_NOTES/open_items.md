# Open Items

## [2026-12-25] Google Calendar sync has not run against Google
**Status:** Pending input (needs a keyed environment)
**Description:** Token refresh, in-place updates, deletions and city timezones are tested against a
fake Calendar API only.
**Context:** changelog [2026-12-25] "Calendar sync". The first sync of an already-synced trip creates
every event once more and deletes the old ones, because old records were keyed by content.
**Next action:** Connect, sync, edit and remove an activity, sync again, then sync over an hour later.

## [2026-12-25] Trip Health issues cannot be dismissed, and its routes are unused
**Status:** Deferred
**Description:** Nothing in the UI sets the verify/dismiss marks (`issueMeta`) that the badge honours. The
server's three `/api/itinerary/:id/trip-health` routes have no client caller.
**Next action:** Owner decides whether to add dismissing, and whether to keep the routes.

## [2026-12-25] Leftovers from the venue lint review
**Status:** Deferred
**Description:** (1) `applyCostShapeToUpdates` turns a null `estimated_cost_usd` from the model into $0.
(2) Lint rule L9 flags any `x.name === a.name`, venue or not, and misses `activity.name !== updates.name`.
(3) `placesCache`, `placesEnrich` and `distanceMatrix` tests write made-up entries into the real
`data/` caches, against checklist item C14.
**Context:** Found by felix at `ae4c5d5`; none blocked the push. No live model has run the new refine prompt.
**Next action:** Fix the three together; run one keyed budget optimization that swaps a venue.

## [2026-12-28] Declining a booked activity erases its confirmation number
**Status:** Pending input
**Description:** `buildChecklistFromState` drops declined activities from the stored checklist. With a trip
budget set this happens on the Decline click; otherwise at the next step change or checklist view.
**Next action:** Owner to approve keeping the item, so approving the activity again restores the number.

## [2026-12-28] The browser has no automated tests
**Status:** Approved, next after this push
**Description:** The real-click checks behind the recent `public/app.js` fixes are throwaway scripts.
**Next action:** Turn them into Playwright tests in the repo that the push gate runs, before the data-loss fixes.

## [2026-12-28] The checklist and the schedule disagree about a booked activity's times
**Status:** Planned, after the browser tests
**Description:** All older than this push. (1) Finalize reads the checklist's copy, so it undoes a resize or move
of a booked activity once anything was typed in its row. (2) On a day shared by two cities, editing the row moves
the activity to the first city (`syncChecklistDateTimeToPlacement` looks the day up by date alone). (3) Arrange is
not redrawn when the checklist closes. (4) Dragging it off the board leaves its old date on the checklist.
**Context:** A first attempt, `d7b5e8d`, was reverted: it capped ends past midnight at 23:59, which Finalize saved as
a shorter activity, unlocked bookings after (2), read blank times as 09:00 and dropped typed ends.
**Next action:** Redo it with the schedule as the only source, storing start plus minutes, and reacting only to the
field that was edited. Test late-night ends, shared travel days, blank fields and every typing order.

## [2026-12-28] Opening a trip keeps some of the last one
**Status:** Planned, after the browser tests
**Description:** Review filters, scheduling preferences, the unplaced list and locks survive opening another trip;
resuming a draft also keeps the chat, and starting a new trip keeps budget and travellers. Older than this push.
**Next action:** Reuse the `blankTrip()` part of `d7b5e8d`, which passed review.

## [2026-12-28] Un-approving an activity leaves it on the checklist
**Status:** Deferred
**Description:** `checklistFromState` drops declined activities only, so one switched back from approved to
undecided still counts in Trip Health and can show a conflict.
**Next action:** Decide with the declined-activity fix above; both are in the same filter.

## [2026-12-26] Editing a saved trip silently replaces an unsaved draft
**Status:** Pending input
**Description:** Only one draft is stored (`travelplanner_snapshot`), so opening a saved trip and saving any
change to it overwrites an unsaved draft for good.
**Next action:** Owner to approve a warning before the overwrite, or a separate slot for drafts.

## [2026-12-25] Smaller review findings, not changed
**Status:** Deferred
**Description:** Newly learned memory does not reach an open chat until the trip context changes
(`getCachedPrompt` key). A client disconnect does not cancel `/api/plan`. Deleting an itinerary
leaves its attachments on disk. `_syncedAt` is never set, so server profiles always win at sign-in. A city that fails
*during* a regeneration stream still loses its old activities, and the retry offer does not survive
a reload. The three `landing-demo-*.js` controllers share about 45 identical lines each.
**Context:** Codebase review, changelog [2026-12-25].
**Next action:** Pick up individually when touching the area.

## [2026-09-09] `wayfinder` and `grill-with-docs` are local-only
**Status:** Deferred (accepted)
**Description:** Both are `disable-model-invocation`-gated, so the `/` menu is their only entry
point, and a cloud session's `/` menu does not read `~/.claude/skills/`. They were not uploaded to
the claude.ai account, so since `.claude/skills/` was deleted they are reachable in local sessions
only. Not reachable at all from Claude Code on the web.
**Context:** decisions [2026-09-08]. Owner chose not to upload the full set. Costs nothing either
way — both read `-` in `/skill-doctor`.
**Next action:** None unless a cloud session needs them; uploading both to the account restores
`/` access there.

## [2026-09-10] Remaining planner motion proposals, awaiting a look at the first two
**Status:** Pending input
**Description:** A motion audit proposed five changes. The first two (easing-token adoption,
reduced-motion collapse) are done and on `claude/skill-doctor-1dzu19`. Three remain, deliberately
held back so the first two can be judged deployed.
**Context:** (3) Step transitions are direction-blind. `.panel.active` gets `panelFadeIn .25s`,
6px of travel, identical whether the user moves forward or back through the 5-step flow; direction
is real wayfinding in a wizard. Needs a class set near `_stepTransitionLock` (`public/app.js:1080`)
plus two keyframes. (4) Approve/decline has no moment: `public/app.js:4463` toggles `.approved` and
only a border colour changes. The codebase already has the pattern to reuse, `staging-flash`
(`public/styles.css:879`) and the add-then-remove-after-1s `cl-item--flash`. (5) Several
`transition: width` on progress bars are probably fine, but `styles.css` transitions `width` and
`height` alongside `transform` on one element; measure before touching.
**Next action:** Owner to deploy and judge the first two, then say whether 3 and 4 are wanted.

## [2026-09-10] Chat section keeps a second motion-token namespace
**Status:** Deferred
**Description:** `public/styles.css` defines `--ease-out` / `--ease-inout` / `--dur-*` at `:root`
(line 2) and a parallel `--chat-ease-out` and friends in a second `:root` at line 1620.
**Context:** Noticed during the easing-token pass, which deliberately left `var(--chat-*)`
references untouched. Not a bug; the chat widget simply has its own scale. But two namespaces for
the same concept is how the easing drift being fixed here started.
**Next action:** Decide whether the chat tokens should alias the global ones or stay independent,
then collapse or document accordingly. Low priority.

## [2026-09-09] Landing hero wants a purpose-shot image
**Status:** Deferred
**Description:** The hero uses `public/img/demo/patios.jpg` (853x640), which belongs to the demo
reel's activity-card library and also appears further down the page.
**Context:** No image-generation tool was available in the session that built the overhaul, and
picsum.photos placeholders are not appropriate on a production site. The chosen file is the best
available real photograph that downscales cleanly into the hero box.
**Next action:** Shoot or generate a dedicated hero asset at roughly 1600x1200, then swap the `src`,
`width`, `height` and `alt` in the `.hero__figure` block of `public/index.html`.

## [2026-09-09] Landing is light-only until the planner has a dark theme
**Status:** Deferred
**Description:** The landing ships no `prefers-color-scheme: dark` support, on purpose
(decisions [2026-09-09]). The blocker is that the chapter demos render the real planner UI, which is
light-only.
**Context:** ~130 hardcoded colours sit across the six demo stylesheets, most of them on surfaces
that assume a light page. The token layer alone will not carry a dark mode.
**Next action:** When the planner (`public/styles.css`) gains a dark theme, do both together, and
split `--accent` into separate text and fill roles first: no single blue passes AA both as text on
a dark background and as a fill under white text.

## [2026-08-17] Watch the first keyed run of the dirty-city Arrange
**Status:** Pending input (needs deploy)
**Description:** Entering Arrange now fires `/api/arrange` with no click behind it, once per changed
city, sequentially (decisions [2026-08-17] "dirty-city arrange"). The dirty-set logic is verified in
headless Chromium against the real `planner.html` — nine cases, no page errors — but those runs
stubbed `autoArrangeActiveCity`, so the automatic path has never reached a live Claude arrange call.
The placement-clearing change was exercised through the real function but against a canned response.
**Context:** changelog [2026-08-17]. Branch `claude/auto-open-scheduling-modal-jmbjem`.
**Next action:** On a keyed env, plan a two-city trip and walk Review → Arrange: (1) wizard appears
unprompted, Save → both cities arrange back-to-back → days populate in both; (2) back to Review and
forward again → nothing re-arranges, schedule intact; (3) extend city B by a day in Setup, decline
regeneration, return to Arrange → **only** B re-arranges and A is untouched; (4) shift city A so B's
dates move → both re-arrange. Watch loader pacing across the sequential calls — that is the part
only real latency can judge. Then check `GET /api/admin/arrange-stats`: one call per *changed* city
per visit is the intended cost.

## [2026-08-18] My Trips labels a zero-city draft with a step it will not resume to
**Status:** Deferred
**Description:** The draft row renders `Step ${snapshot.currentStep || 3}` (`public/app.js:9264`),
but `hydrateFromSnapshot` now clamps a snapshot with no cities to step 1, so the label advertises a
step the resume deliberately refuses. Cosmetic only — no functional effect.
**Context:** Raised by `pre-push-reviewer` on b71b998 and explicitly assessed as fine to leave.
Deferred rather than opening another review round for a label string. Only visible for a zero-city
draft, which is itself the corrupt state the clamp exists to contain.
**Next action:** Clamp the row's displayed step the same way when next touching `collectMyTrips`.

## [2026-08-18] Itinerary mode renders activities for cities that are gone
**Status:** Deferred
**Description:** The zero-city guard covers the four interactive exits from Setup, all of which go
through `setStep`. Itinerary mode does not: `setViewMode('itinerary')` (topbar toggle) shows
`itineraryModeView` without a step transition, and `renderItineraryMode` builds `cityOrder` from
`state.cities` but then appends any payload row whose city is missing from it
(`public/app.js:7900-7904`). With every city removed, that renders the orphaned activities as a
schedule.
**Context:** Found while enumerating non-`setStep` paths for the sixth `pre-push-reviewer` round.
Deliberately not fixed there: the append-unknown-city fallback looks intentional (execution mode is
meant to survive setup drift), so guarding it would remove behavior someone chose, and the view is
pre-existing and untouched by this branch.
**Next action:** Decide whether execution mode should tolerate cities the trip no longer has. If
not, filter rows to `state.cities` there; if so, leave it and rely on the deletion-prune item above
to stop orphans existing in the first place.

## [2026-08-18] Regeneration is still name-keyed, so repeat-visit trips lose the wrong leg
**Status:** Deferred
**Description:** `changedCityNames` now matches cities by `id`, so a Tokyo → Kyoto → Tokyo trip where
only leg 2 moved correctly reports `['Tokyo']`. Everything downstream of that answer is still keyed
on the *name*: `renderPhase1`'s `prevSelected.includes(name)` pre-checks **both** Tokyo rows, and
`planTrip` then regenerates both (`regenSet.has(c.name)`) and deletes every activity whose
`a.city === 'Tokyo'`. Editing the second leg therefore still costs the user the first leg's
activities — the detection half of that regression is fixed and tested, the user-visible half is not.
**Context:** Found by `pre-push-reviewer` on `c207e6a`; `src/cityChanges.test.js` pins detection
only. Same root cause as the id-keying fix, one layer further out.
**Related, smaller:** `tripLevelChanged` treats `state.travels` as a trip-level input, but
`state.travels` is derived from `cities[0].travelEntry` (`syncLegacyTravelsFromCities`), which the
per-city diff already covers — so editing the *first* city's arrival escalates every city into
scope. Dropping the term is not behavior-preserving (`hydrateLoadedItinerary` sets `state.travels`
from `itinerary.travels` independently, so the two can legitimately diverge), which is why it was
left alone.
**Scope correction [2026-09-12]:** "resolve `regenSet` to ids at selection time" is not sufficient
on its own — leg identity is lost at the wire, in both directions. `cityPlanningInputs`
(`shared/cityChanges.js`) deliberately omits `id` from the request payload, and the server replies
`sendEvent({ type: 'city', city: city.name, ... })` (`src/routes/activities.js:716`), which the
client matches back with `state.cities.findIndex((c) => cityMatches(c.name, evt.city))`
(`public/app.js:8449`) — always the *first* leg of a duplicated name. So incoming activities cannot
currently be attributed to a leg at all.
**Do not fix the UI half alone.** Correcting only `renderPhase1`'s pre-check makes it worse: the
dialog would promise "only leg 2" while `planTrip` still deletes every `a.city === 'Tokyo'`
activity. Today's over-checking at least matches the blast radius it is about to cause.
**Next action:** Three pieces, in order. (1) Attribute incoming activities to a leg — either echo
the city `id` through the plan request and the `city` SSE event, or match same-name legs in request
order client-side (the request only contains the legs actually being regenerated, so it is
unambiguous whenever fewer than all legs of a name are in scope). (2) Stamp `cityId` on activities
at creation (`public/app.js:8460`, plus the replace/add/logistics creation sites), with a
name-based fallback for already-stored activities that have none — no migration. (3) Switch the
regeneration path off name keys: `planTrip`'s `regenSet` filter, `renderPhase1`'s pre-check,
`lockedByCity`, and `state.arrangedSignatures` are all keyed by city name today. Extend
`src/cityChanges.test.js` with a regeneration-side case once (1) lands.

## [2026-08-17] City deletion leaks its activities into budget and saved itineraries
**Status:** Deferred
**Description:** The remove-city handler (`public/app.js`, `[data-remove-city]`) only filters
`state.cities`. Activities for the deleted city, plus their `reviewed` and `placements` entries, are
never pruned, and partial regeneration will not catch them either because the deleted city is not in
`regenSet`. They keep counting in `renderBudgetTracker` (which sums all approved activities
regardless of city) and are POSTed to the server by `generateItinerary`, whose payload sends the
full `state.activities` and `state.placements`.
**Context:** Found while tracing the city-drift question that led to decisions [2026-08-17]
"dirty-city arrange". Out of scope for that change, which only governs which cities get rescheduled.
**Next action:** Prune activities/reviewed/placements/commutes for a city when it is removed, reusing
the id-sweep `planTrip` already performs for regenerated cities.

## [2026-08-08] Verify the GPT-5.6 switch on a keyed environment before it reaches users
**Status:** Pending input (needs deploy)
**Description:** `planCity` now runs `gpt-5.6` with `SYSTEM_PROMPT_GPT_LEAN` (decisions
[2026-08-08]). The arm is well measured through the bake-off harness, but the harness injects its
own `generate` — so `openaiGenerator()`, the function production actually calls, has never run.
Two things are new and untested end to end: the OpenAI call inside the real `/api/plan` request
(under the shared LLM semaphore, three cities in parallel), and the `OPENAI_KEY_MISSING` error
branch that replaced `ANTHROPIC_KEY_MISSING`.
**Context:** changelog [2026-08-08] "Production planning switched to GPT-5.6". `OPENAI_API_KEY` was
already required for chat and refine, so a correctly configured environment needs no new secret —
but an environment that had only `ANTHROPIC_API_KEY` working will now fail to plan at all rather
than degrading.
**Next action:** **Check `OPENAI_API_KEY` in both env files before promoting** — staging reads
`/docker/travelplanner/.env`, prod reads `/docker/travelplanner/.env.prod`, so a green staging check
proves nothing about prod, and `promote` deletes the feature branch as it runs:
`grep -c '^OPENAI_API_KEY=..*' /docker/travelplanner/.env /docker/travelplanner/.env.prod` — both
must be 1. Then confirm status and replan the Yunnan trip. Neither compose file publishes a port
(Traefik routes by host to 3457 *inside* the container), so `localhost:3457` from the host never
answers: use `docker exec travelplanner-staging-travelplanner-1 curl -s localhost:3457/api/status`
or the staging hostname. Check `GET /debug?scope=plan-city` shows `model=gpt-5.6` and a `RETURN` per
city. Separately, unset `OPENAI_API_KEY` in a scratch env and confirm `/api/plan` emits the typed
`OPENAI_KEY_MISSING` event rather than a generic failure.

## [2026-08-07] Verify the Setup → Review fixes against live providers
**Status:** Pending input (needs deploy)
**Description:** The plan-progress stream, image ladder, transfer-day timing and per-city failure isolation are unit-tested (202/202) and verified against stubs, but no part of this branch has touched a real LLM, Brave, Places or Unsplash.
**Context:** changelog [2026-08-07]. Branch `claude/guide-me-setup-stuck-mszkyo`.
**Next action:** After deploy, replan the Yunnan trip: (1) EventStream shows `city_start`/`phase` within seconds, `: ping` every 15s, no silent gap >15s, bar advances 8 times; (2) cards show venue photos for meals/museums/landmarks and matched pool images elsewhere — `GET /debug?scope=places-fetch` for `photo=yes`, `GET /debug?scope=unsplash` for ~3 pool queries per city and no `rate limit hit`; (3) `GET /debug?scope=plan-city` shows `elapsed_ms` per city to confirm where the time actually goes; (4) confirm no activities land on 2026-10-13 in both cities.

## [2026-08-07] Watch the Google Places photo-media cost line
**Status:** Deferred
**Description:** Adding `places.photos` to the field mask plus a `/media` resolve per venue introduces a billed lookup (~$7/1000) where images were previously free via Unsplash. A 66-activity plan is roughly $0.50 before caching.
**Context:** decisions [2026-08-07]. `placesCache` (90-day TTL) amortises replans, and the first plan after deploy refetches every previously cached venue once because old entries lack the `photoName` key.
**Next action:** Check the Places billing line after a week of real traffic. If it is material, cap photo lookups to `VENUE_TYPES` only, or resolve photos lazily on card render rather than during planning.

## [2026-07-30] Shared `/trip/:id` links still require the recipient to sign in
**Status:** Pending input (product decision)
**Description:** `/trip/:id` now resolves to the planner shell and the client loads the itinerary from the pre-auth `GET /api/public/itinerary/:id`, but a signed-out recipient never gets that far: `init()` awaits `initClerkAuth()` first, which calls `openSignIn()` and throws "Authentication required" before `maybeLoadSharedItineraryFromUrl()` runs. The `hasShareLink` bypass only skips the *entitlement* check, not the Clerk sign-in — so share links work for any signed-in user (entitled or not) and nobody else.
**Context:** Pre-existing, not introduced by the URL work; surfaced while verifying it (changelog [2026-07-30]). The read-only view and public API are already anonymous-safe, so the plumbing is there. Changing the auth gate is a security-relevant decision, deliberately left out of the URL change.
**Next action:** Decide whether share links should be truly public. If yes: skip `initClerkAuth()` (or run it non-blocking) when the path matches `/trip/:id`, and confirm the read-only view degrades cleanly without a Clerk session — the topbar, chat widget, and save buttons all assume one.

## [2026-07-30] Verify clean URLs on the VPS after deploy
**Status:** Pending input (needs deploy)
**Description:** Routes and redirects are verified locally (curl + Playwright 15/15), but not behind Traefik with real Clerk keys. Two things only a keyed environment can prove: (1) Clerk's sign-in redirect round-trip lands back on `/plan/...` (it uses `window.location.href`, so it should, but the allowed-redirect settings in the Clerk dashboard may reference the old URL); (2) the full share-link render for a signed-in non-owner.
**Context:** changelog/decisions [2026-07-30]. Branch `claude/yunhai-url-endpoints-t6a3ja`.
**Next action:** After deploy: hit `https://yunhai.io/planner.html` → expect 301 to `/plan`; click through all four steps watching the address bar; sign out and back in from `/plan/review`; paste a `/trip/<id>` link into a second signed-in account. Check the Clerk dashboard's allowed redirect origins/paths if sign-in bounces.

## [2026-07-07] Verify budget-opt cost fix + loaders against live LLMs
**Status:** Pending input (needs API keys)
**Description:** The refine cost-shape normalization, meter recompute, and the three new interactive loaders are unit-tested (176/176) and Playwright-verified against stubbed responses, but the live OpenAI refine / Anthropic replace+arrange paths are unproven in this keyless container.
**Context:** decisions [2026-07-07]; changelog [2026-07-07]. Branch `claude/budget-optimization-loading-screens-4hc6a3`.
**Next action:** In a keyed env: (1) set a trip budget, optimize, accept alternatives → meter drop matches the overlay's flip-phase savings; (2) confirm a real refine response lowers the displayed card cost for both nested-cost and legacy activities; (3) eyeball loader pacing on real latencies (budget-opt N-of-M, arrange milestones, replace).

## [2026-07-03] Post-sweep ops follow-ups: rotate exposed Maps key, set new required envs
**Status:** Pending input (owner/ops)
**Description:** The sweep branch closed the leaks, but two ops actions remain: (1) rotate `GOOGLE_MAPS_API_KEY` — until this deploys it was returned verbatim by the unauthenticated `/api/status`, so treat it as exposed; add referrer/IP restrictions on the new key. (2) On deploy, ensure `EMAIL_WEBHOOK_SECRET` (email ingest now 503s without it) and `OWNER_USER_ID` (gates `/debug` and `/api/admin/*`; `ADMIN_TOKEN` is retired) are set in both env files.
**Context:** decisions [2026-07-03]; changelog [2026-07-03]. Branch `claude/codebase-review-sweep-2z6t4h`.
**Next action:** Rotate the key in Google Cloud console, update `.env`/`.env.prod`, verify arrange-stats works with the owner account, then deploy the branch.

## [2026-07-03] Encrypt Google OAuth refresh tokens at rest
**Status:** Deferred
**Description:** `data/google-calendar-tokens.json` stores users' Google refresh tokens as plaintext JSON. Out of scope for the clean sweep (needs a key-management decision), but a refresh token is a long-lived credential to the user's calendar.
**Context:** Flagged during the 2026-07-03 review. `calendarSync.js` already imports `crypto`.
**Next action:** Pick an approach (env-key AES-GCM at minimum) and migrate the existing token file.

## [2026-04-19] Apply for GetYourGuide Partner API when traffic hits 100k monthly

**Status:** Deferred
**Description:** The Basic GetYourGuide Partner API exposes real tour prices and availability but requires 100k monthly visitors to qualify. Revisit once traffic approaches that threshold.
**Context:** We currently link out to the public GetYourGuide search URL from tour/attraction cards instead of showing a fabricated price. The affiliate link is functional and monetized, but a real price on the card would be a better UX.
**Next action:** Check analytics monthly; when monthly unique visitors cross ~80k, begin the Partner API application so it is approved before we hit the gate.

---

## [2026-05-28] Verify agent-memory layer end-to-end in a keyed environment

**Status:** Pending input (needs API keys)
**Description:** The memory layer (`src/memory/`) is built, unit-tested (113/113), and boots clean, but the live LLM path is unverified because this container has no API keys.
**Context:** `observe()` runs a Haiku reconciliation call; `recall()` is LLM-free. Reconciliation (ADD/UPDATE/DELETE) only exercises with a real Anthropic key.
**Next action:** In a keyed env: (1) state a preference in chat → confirm a record is written and appears in a later plan/arrange prompt; (2) state a contradicting preference → confirm reconciler UPDATEs/DELETEs instead of duplicating; (3) decline an activity with a note → replacement reflects memory; (4) confirm `/api/activity/refine` now reflects memory.

---

## [2026-06-10] Verify the Arrange REDESIGN on the VPS
**Status:** Pending input
**Description:** `feature/arrange-reliability-thinking` now carries the full redesign (LLM `assign_days` → deterministic `arrangeScheduler.js`). Deterministic core is proven locally (126/126 tests). Unverified end-to-end because local server isn't run. On the VPS: (1) run the dense Kyoto 18+4 / multi-meal trip; in arrange debug logs confirm `ASSIGN_CALL` → `LLM_RESPONSE finish=tool_use tool_use=true` (fast, ~one call), `SCHED_DAY` lines per day, and NO `SCHED_ASSERT_FAIL` (validator self-check passes); (2) `GET /api/admin/arrange-stats?limit=200` → `placedPct` near 100 (vs old ~67%), low `avgUnplacedPerRun`, `mealRedistributedTotal` firing; (3) eyeball the Arrange UI — no overlaps, meals in lunch/dinner windows, geographically coherent days. A drop should only occur for genuine over-subscription (more meals/activities than a day can hold).
**Context:** decisions [2026-06-10]; changelog [2026-06-10]. The LLM now only assigns days — if days look geographically incoherent, that's an LLM-assignment-quality issue (tune the prompt), NOT a time/violation issue (those are structurally impossible now).
**Next action:** Owner deploys the branch and runs the dense case + arrange-stats.

## [2026-06-09] Missing commute pairs from Google distance-matrix (transit ZERO_RESULTS)
**Status:** Deferred
**Description:** Arrange logs show `live_fail=25` and repeated `[dm] element-status=ZERO_RESULTS mode=transit` — some venue pairs return no transit duration, so the adjuster falls back to a 10-min walking assumption and the LLM schedules without real commute data for those pairs. Orthogonal to the LLM scaffolding work; affects scheduling accuracy.
**Context:** Surfaced in the same Kyoto run analyzed for the reliability levers. Likely needs a mode fallback (transit→driving/walking) or caching of a coarse fallback estimate in `distanceMatrix`/commute-matrix services.
**Next action:** Investigate distance-matrix mode fallback when transit returns ZERO_RESULTS.

## [2026-07-01] Verify grounded activity-add / replace-retry / refine-enrichment in a keyed environment
**Status:** Pending input (needs API keys)
**Description:** The mobile-UI feedback branch reworked activity grounding: new `POST /api/activity/add` (Places resolve gate → LLM fill with verbatim name → `groundActivityToPlace`), one retry on the replace path when the suggested venue doesn't resolve, and refine re-enrichment on rename. Deterministic parts are unit-tested (`src/activityAdd.test.js`) and the UI flows Playwright-verified, but the live Places + Anthropic paths are unproven in this keyless container.
**Context:** Fixes the reported Sisterita substitution / hallucinated-address / Muir Woods→Sausalito bugs. decisions [2026-07-01]; changelog [2026-07-01]. Branch `claude/mobile-ui-feedback-eqx6he`.
**Next action:** In a keyed env: (1) add "Sisterita" (San Francisco) → canonical name kept, real address, map pin resolves; (2) add a gibberish name → inline modal error, no LLM call (check debug log `activity-add REJECT reason=place_not_found`); (3) decline→replace toward an unresolvable venue → `activity-replace RETRY` then coords or `unverified:true`; (4) refine that renames a venue → coords/opening hours refreshed.

## [2026-07-02] Verify the arrange overhaul live (VPS) + locked-pair commute follow-up
**Status:** Pending input (needs keys/VPS)
**Description:** The server-authoritative endTime contract, meal rescue pass, and commute-honesty changes are unit-tested (160/160) and Playwright-verified against canned responses, but not against a live LLM+Google run. Also deferred: budgeting commute to/from LOCKED activities — requires the client to send lock coords and include locks in the `/api/commute-matrix` request (absent today, app.js lockedActivities payload), so locks currently get obstacle collision-avoidance only.
**Context:** decisions [2026-07-02]; changelog [2026-07-02]. Supersedes the live-verification checklist of the 2026-06-10 redesign item (endTime now expected in placements).
**Next action:** On VPS: dense-city arrange → `SCHED_DAY` per day, no `SCHED_ASSERT_FAIL`, `SCHED_MEAL_RESCUE` firing where applicable; `GET /api/admin/arrange-stats` populated (telemetry now observable); `[dm]` logs show walking-sourced recoveries where transit+driving ZERO_RESULT; watch `droppedByReason.no_time_slot_remaining` for regressions from honest-but-large haversine commutes.

## [2026-08-08] Take deterministic work out of the plan prompt
**Status:** Pending input (plan written, not started)
**Description:** The plan prompt asks the model for fields code overwrites (`opening_hours`,
`cost_type`, `booking_type`, `city`) and states rules code already enforces (venue dedupe, name
prefixes). `applyMealPoolCap` deleting all 12 of GPT-5.6's Lijiang restaurants was one instance of
that class. Phase 2 sources meals from activity coordinates via a Places cluster search instead of
from the model's memory, which makes the hour-away restaurant unselectable rather than forbidden.
**Context:** `PROJECT_NOTES/plan-deterministic-prompt-split.md`. Owner principle: if deterministic
logic covers it, it does not belong in the prompt at all.
Phase 1B addresses the ~1,150 Places requests across four runs: a miss costs two calls (search +
photo media) and the cache is keyed on the model's prose, so it almost never hits.
**Next action:** Phase 1A (mechanical, self-contained), then Phase 1B step 0 — a free measurement
over the 300+ saved venue names that decides whether the normalise and alias layers are worth
building — then Phase 2.

## [2026-09-12] Public brand is "YunHai.io", internal package/deploy naming still says "travelplanner"
**Status:** Deferred
**Description:** `README.md` now presents the product as "YunHai.io" (matching the live title tag and
domain), but `package.json`'s `"name": "travelplanner"`, the Docker Compose project names
(`travelplanner-staging`, `travelplanner-prod`), and internal file names (`src/claude.js`, kept for
history per its own doc comment) all still say "travelplanner". Not touched by the README rewrite —
see decisions [2026-09-12].
**Context:** Renaming compose project names is deploy-risk-bearing (would need re-verification on a
live host) and out of scope for a docs-only change.
**Next action:** Decide whether to fully rename internal package/deploy naming to `yunhai`, or leave
the public/internal name split permanently (not unusual — plenty of products' repos keep a legacy
internal codename). If renaming, do it as its own branch with a real deploy verification, not
bundled into an unrelated change.
