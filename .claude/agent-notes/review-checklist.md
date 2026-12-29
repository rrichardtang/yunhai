# Review checklist

Every item is a bug that reached this repo. Whoever writes code checks it against this list first;
`felix-the-fixer` answers every item before a push. The push hook refuses a commit without a full set
of answers.

**Adding to it:** a confirmed bug or review finding is not fixed until this file or
`scripts/checkPractices.js` would catch the next one, in the same commit. Prefer a lint rule if a
machine can spot the shape without false alarms. Otherwise extend the closest item below, and add a
new one only for a new kind of mistake.

## Automatic (`scripts/checkPractices.js`)

Checked on every Edit/Write, in `npm test`, and across the repo before every push. Not felix's job.

| Rule | Blocks | Past bug |
|---|---|---|
| L1 | Unfinished-work markers and stubs | |
| L2 | Async route without `asyncHandler` | A malformed `/api/arrange` body shut the server down |
| L3 | Reading or writing JSON stores without `jsonStore` | One corrupt file, then every user's data overwritten |
| L4 | `Number(lat)` and the like | Missing coordinates became 0,0 |
| L5 | Dates built in the server's timezone | Calendar events at the wrong hour |
| L6 | `itinerary.days` instead of `scheduledDays()` | Empty calendar export after an autosave |
| L7 | Functions nothing calls | About ten dead functions |
| L8 | Modules only tests load | Tests passed against copies of the live code |
| L9 | Judging a venue change by the label, or treating a null venue as missing | A restaurant swap kept the old address; a walk got a bar's hours |
| L10 | An activity field not classified in `services/changeVenue.js` | The old venue's photo, Maps link and tips stayed after a swap |
| L11 | A page-wide mouse, pointer or touch listener that can never be removed | One ended every card resize before the resize could save |
| L12 | Opening a trip and falling back to the previous trip's value | A trip saved without cities would have shown the last trip's |
| L13 | Subtracting or comparing clock times to get a length | A late-night booking lost its last hour; a blank end counted as 09:00 |

## Judgement (felix answers each one)

End the review with one line per item, and nothing vaguer than a place or a test as evidence:

```
REVIEWED <commit sha>
C1: pass - planTrip clears activities after res.ok, app.js:8076
C2: n/a - no deletes or syncs in the diff
C3: fail - synced looked up by title, calendarSync.js:207
```

`n/a` means the diff has nothing of that kind; say what you looked for.

Only a bug that the range adds or makes worse fails an item or blocks the push. To call a bug older, run the
same steps on the version already on the remote and get the same result; if you cannot show that, treat it as new.
An older bug does not fail its item: end that answer with `older: <bug>, <place>` and report it in full. Whoever
asked for the review adds it to `PROJECT_NOTES/open_items.md`.

If every item is `pass` or `n/a` and no correctness finding that the range added or made worse is above low
severity, record it yourself:

```
node scripts/prePushReview.js --record <<'ANSWERS'
REVIEWED ...
ANSWERS
```

Otherwise do not record; report the failures.

### C1 Nothing is destroyed before its replacement exists
Find every clear, delete, overwrite and reset. What if the next step fails, is refused, or is slow?
*Past:* regenerating a city wiped its activities before the server accepted the request; a failed
arrange lost the schedule; the snapshot was cleared too early; declining a booked activity erased its
confirmation number; editing a saved trip overwrote an unrelated unsaved draft; regenerating a city replaced a booking the screen said could not be replaced; a page that
loaded a reduced copy of a trip could save it over the full one.

### C2 Missing or empty input never triggers a mass delete
For anything that mirrors or prunes, trace an empty and a partial source.
*Past:* a trip whose schedule had been lost would have deleted every event from Google Calendar.

### C3 Things are matched by a stable, unique ID
Not by name, position or content. Trace the same city twice, two items with one name, and an edited
item.
*Past:* edited activities became second calendar events; Tokyo twice in a row exported its shared day
twice; a failed leg vanished when its city also succeeded elsewhere.

### C4 Saved references still point at something
After a restore or rebuild, does each id, day or index still exist, and in this city or trip?
When an item is renamed or swapped, list every field that describes the old one and clear them together,
even if looking up the new one fails. Decide that it changed from the field that identifies it
(`venue_name`), not from its label, and treat an explicit null as an answer. For activities, L9 and L10
cover this; ask it of every other record that can be swapped (cities, hotels, flights). When a prompt
says when to return a field, the code must read a missing field the same way.
*Past:* a failed arrange put activities back on days that no longer existed; a refined activity kept the
old venue's address, hours, photo, Maps link and tips, first when the lookup failed, then when only the
label stayed the same; Resume fell back to a draft that had been cleared and overwrote a new plan.

### C5 A failure is not an answer
Outage, timeout and refusal must stay distinct from "none found". They are never cached as a result
or swallowed, they do not block later calls, and the user can retry.
A safety check that crashes, hangs or finds nothing to check must refuse, not allow.
Having an id does not prove a record is in this account: a 404 on save must not look like a save. A
rejected login answers 401; a redirect would end in a 404 for PUT and DELETE, and read as "gone". If a message tells
the user how to retry, do exactly that and check it works.
*Past:* a Google outage was cached as "no route"; one failed geocode blocked all later ones; failed
cities were never offered again; a partial cache entry answered a full lookup; a crash in the push gate
let the push through; a dropped request emptied the My Trips list.

### C6 Nothing is lost or doubled across an `await`
Re-read shared state after waiting. What happens on a double click or two requests at once? Match a late answer by
its record's id, not by object identity: a refresh replaces the object. Try it arriving before and after a refresh,
after another trip was opened, and after coming back to the same one with newer changes.
*Past:* memories saved while an AI call ran were overwritten; two quick syncs would duplicate events.

### C7 Ranges behave at their edges
Try touching, zero-length, missing-end and identical ranges. A shared travel day or hotel changeover
day is normal, never a conflict.
*Past:* transfer days flagged as conflicts in three places; two hotels without check-out dates were
then missed.

### C8 Times come from the schedule and stay valid
Use the placed start and end before any default duration. Minutes are whole. Check daylight saving,
and a server in another timezone. Try a blank time, an end past midnight and a shared travel day. Saving
without an edit changes nothing. When a time is held in two places, edit each one, then look at the other.
An activity's day, start and length live in `state.placements` and its duration; the checklist's copy is derived.
When a stored field changes meaning, open trips saved by the version on the remote
after random sequences of edits there, not one edit at a time: nothing typed is lost and nothing is made up.
*Past:* the final step ignored the scheduled end; end times came out as fractional minutes; Finalize
read the checklist's old copy and undid a resize or move of a booked activity.

### C9 Opening one record leaves nothing of the last
Every field is set, including when the new record lacks it. Look for `|| state.x` and `?? state.x`, and for
fields nobody resets: a new per-trip field goes in `blankTrip()`, and `browser/openingTrips.test.js` compares all of
`state` with a fresh page. A late reply must land in the trip it was asked for.
Anything on screen that shows stored state is redrawn where that state changes, not at each caller.
List every view built from the same markup, popups included. Drawing a view never changes stored data.
Prove it by doing what the user does, such as the real click, drag or resize, not by calling the render
function it should lead to. A bug users can see gets a test in `browser/`.
*Past:* opening a trip kept the previous trip's name, budget and travellers; a popover
stayed open, describing a deleted trip, once its only close button was removed; a draft's
row opened another trip that had since been saved over it, first in a panel, then in a popup; showing
Trip Health erased a declined activity's confirmation number, then kept naming an activity already
replaced; a resized card kept its old end time, because the redraw was only ever tested by calling it.

### C10 Outside logins expire and get revoked
Cover expiry, refresh, revocation and a temporary provider error. Identity comes from the session.
*Past:* calendar sync would stop after an hour; the OAuth callback trusted the user id in the URL.

### C11 Every name matches its source
Trace each field, enum value and element id the diff reads back to the code that writes it.
*Past:* open flights and hotels showed "Untitled item", because the page read `title` and `flight`
where the data says `name` and `transportation`.

### C12 Text parsing survives real text
Run it on prose, ALL CAPS headings, footers, dates and a missing value.
*Past:* confirmation codes were read as "number", then as words from capitalised headings.

### C13 The fix covers every place with the same problem
Search for the same pattern and rule, on both server and browser, and say what you searched for. The landing page
demo (`landing-reel.js`) clicks the real app in the visitor's own storage: count it as a caller.
When a record can now live in a second place, check every reader of the first one right after it moves, before any
other view opens and tidies up.
*Past:* the travel-day rule was wrong in trip health, Setup and hotels; the coordinate bug survived one
review in `activities.js`, and its first fix brought back stale coordinates.

### C14 Tests can fail, and touch nothing real
A new test fails on the old code and runs the live code. It never writes, restores or deletes files a
running server uses.
*Past:* a calendar test could roll back real login and sync data.
