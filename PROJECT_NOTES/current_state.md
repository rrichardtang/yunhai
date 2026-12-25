# Current State

_Last updated: 2026-12-25_

## Objective
Land the codebase review on `claude/determined-noether-ctw5s5`: bug fixes and simplification with no
intended feature change. Then do the keyed verifications that have been outstanding since summer.

## Active Workstream
The review is complete in code and has not been run against live OpenAI, Anthropic, Google or Clerk.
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
- Identity always comes from `getAuthedUserId(req)`.
- Flat-file stores go through `services/jsonStore.js`; async routes through `asyncHandler`.
- Deploys via `deployment/promotion.sh` only.

## Risks
- A clean `npm test` is not enough for frontend state logic. Run new browser scenarios against the
  old code too and confirm they fail there.
- Google Calendar sync probably stops about an hour after connecting (open_items [2026-12-25]).
- `openaiGenerator()`, the function production planning calls, has no recorded keyed run.
- `GOOGLE_MAPS_API_KEY` rotation and `EMAIL_WEBHOOK_SECRET` / `OWNER_USER_ID` setup have no recorded
  completion.
- Bake-off columns `kept/target`, `meals ok` and `hours ok%` mislead; confirm with a blind read.

## Next Actions
1. Deploy the review branch and walk plan, arrange, finalize and calendar sync with real keys.
2. Decide the four [2026-12-25] items in open_items, calendar token refresh first.
3. Verify the GPT-5.6 switch and the Arrange auto-draft (open_items [2026-08-08], [2026-08-17]).
4. Phase 2: cluster-based meal sourcing (`plan-deterministic-prompt-split.md`), not started.
