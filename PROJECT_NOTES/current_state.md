# Current State

_Last updated: 2026-12-29_

## Objective
Deploy `claude/determined-noether-ctw5s5` and walk it with real keys. The keyed verifications have been outstanding since
summer.

## Active Workstream
Everything on the branch is pushed and reviewed: the codebase review, calendar sync, activity times, booking numbers,
drafts, opening trips clean, browser tests and the push gate. No code work is in progress. None of it has been run
against live OpenAI, Anthropic, Google or Clerk, including the new 401 answer in `src/middleware/auth.js`.
Of the branches earlier notes listed as queued, only `claude/guide-me-setup-stuck-mszkyo` still
exists on the remote; whether the others were deployed was not checked.

Production planning is one `gpt-5.6` call per city with `SYSTEM_PROMPT_GPT_LEAN`.

## Constraints
- **Meals may not be planned independently of activities.** A restaurant must be near an activity or
  on the way between two. Governs Phase 2.
- **Never prompt for something the pipeline then drops, overrides or calls an error.**
- The model and the prompt travel together. `SYSTEM_PROMPT` stays byte-identical as the bake-off
  control; it does not affect users.
- `PLAN_SPLIT_DAYS` stays unset (decisions [2026-08-08]).
- `PLAN_PHASES_PER_CITY` (client) must equal the progress events per city on the server.
- `STEP_SLUGS` is duplicated in `src/server.js` and `public/app.js`.
- `public/app.js` stays a monolith; pure logic may leave. `innerHTML` goes through `esc()`.
- Two cities (or hotels) sharing a travel day is normal, never a conflict.
- The schedule owns activity times; the checklist and Finalize write only fields the user edited.
- A field of `state` that belongs to one trip goes in `blankTrip()`.
- Identity always comes from `getAuthedUserId(req)`.
- Flat-file stores go through `services/jsonStore.js`; async routes through `asyncHandler`.
- Pushes need lint rules L1-L13 clean and felix's answers for the exact commit (`scripts/prePushReview.js`). Bugs older than the push do not block it.
- A new activity field must be classified in `services/changeVenue.js`.
- Deploys via `deployment/promotion.sh` only.

## Risks
- Sign-in is the first thing to check after a deploy: only the refusal changed, but it was tested with a local key.
- A clean `npm test` is not enough for frontend state logic. Add a test in `browser/` and confirm it
  fails on the old code.
- Calendar sync now deletes events it created when their activity leaves the trip; tested against a
  fake Google only (open_items [2026-12-25]).
- `openaiGenerator()`, the function production planning calls, has no recorded keyed run.
- `GOOGLE_MAPS_API_KEY` rotation and `EMAIL_WEBHOOK_SECRET` / `OWNER_USER_ID` setup have no recorded
  completion.
- Bake-off columns `kept/target`, `meals ok` and `hours ok%` mislead; confirm with a blind read.

## Next Actions
1. Deploy the branch and walk sign-in, plan, arrange, finalize, chat, a share link and calendar sync with real keys.
2. Verify the GPT-5.6 switch and the Arrange auto-draft (open_items [2026-08-08], [2026-08-17]).
3. Phase 2: cluster-based meal sourcing (`plan-deterministic-prompt-split.md`), not started.
