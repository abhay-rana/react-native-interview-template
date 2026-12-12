# Decisions

Write this yourself, after the code is done, in your own words.

Do not generate this file with an AI assistant. Do not paste an assistant's summary of your diff, and do not ask one to draft, outline, or rewrite it. Coding assistants are allowed for the code. This file is not. We use it to see how you worked, and the live review asks you to walk through it from memory.

A few sentences per section is enough. Name a file, a test, or something you saw on the screen.

## 1. How the work happened

In order: what you reproduced first, what you changed next, and what you left unfinished. If you did not ship Acknowledge, say that here.

I started by running the app and used it like a real user, then read the tickets. The first bug I reproduced was search. On a slow response (the mock API's delay), an old request could finish after a newer one and overwrite the list, so the user saw results for the wrong search. I fixed it in QueueContext.tsx. Each new search aborts the previous one with an AbortController, so only the latest request can update the list. SearchRace.test.tsx covers this.

Then I fixed the rest in this order:

- **Notes on the wrong incident:** FlashList reuses row instances, so `useState` for expanded and the note stayed with the instance while the incident changed. Notes landed on the wrong incident. I moved that state into a zustand store keyed by incident id (incidentDrafts.ts), so it follows the incident, not the row. Covered by NoteRecycling.test.tsx.
- **Render cost:** One change re-rendered all 60 rows. IncidentRow is now wrapped in `memo`, so saving an incident or receiving a live alert re-renders only that row (RenderStability.test.tsx).
- **Bookmarks:** Fast taps, or tapping Save before the first load finished, could lose bookmarks. Writes now happen in order, and a failed save shows an error but keeps the bookmark in the UI (BookmarkPersistence.test.tsx, BookmarkSaveError.test.tsx).
- **Return-to-app:** Coming back from the background could show a list that didn't match the current search and filter. The refresh now reads the current query, and there is only one alert-feed listener (ReturnToApp.test.tsx).
- **Acknowledge, last:** I built it last because it depends on the fixes above. Before writing code I listed what a good version covers and its edge cases, then built to that list.

  What a good version covers:
  - The row shows ACK immediately after a tap, with a pending state while the request runs.
  - Only OPEN can become ACK.
  - A failed request shows an error on that row with a retry button, and the status stays OPEN.
  - It works with search, filters, bookmarks, notes and live alerts.

  Edge cases I handled:
  - **Double tap:** ignored while a request is in flight (`inFlight` in useAcknowledge.ts).
  - **Late search result:** a stale snapshot cannot turn a confirmed ACK back to OPEN (`withConfirmedAcks`).
  - **Live alert resolves the incident mid-request:** RESOLVED wins, and ACK never overwrites it.
  - **Row recycled or scrolled away mid-request:** pending and error state is keyed by incident id, not held in the row.
  - **Screen unmounts mid-request:** no state update after unmount.
  - **Failure, then retry:** the old error clears when the retry starts.
  - **Incident gone or no longer OPEN:** the tap is a no-op.

Acknowledge.test.tsx covers these.

What I left unfinished: I did not add search debouncing. It would reduce API calls on every keystroke, but it broke IncidentQueueSmoke.test.tsx, and I did not want to weaken that test.


## 2. Root causes found

List the bugs you found, including anything beyond the tickets, and how you reproduced or verified each one.

Reported tickets

1. Search results did not match the search box. This was a race condition. Old requests were never cancelled, so a slow old response could arrive after a newer one and overwrite the list. I saw it by typing quickly on a slow response (the mock API's delay). The fix, in QueueContext.tsx, aborts the old request and ignores any response that is not from the latest one. SearchRace.test.tsx covers it.
2. A note appeared on the wrong incident. FlashList reuses row components, and the note and expanded state were stored inside the row. A reused row kept the old incident's state. The state is now stored by incident id. NoteRecycling.test.tsx covers it.
3. The queue felt sluggish. Every change re-rendered the whole list. I wrapped IncidentRow in memo and passed plain props, so only the changed row re-renders. RenderStability.test.tsx counts the row renders.
4. Saved incidents did not all stick. Each tap read the stored list, changed it and wrote it back. Fast taps read old data and overwrote each other. Taps made before the first load finished were also lost. Now the in-memory list is the source of truth, and all writes go through one ordered queue. BookmarkPersistence.test.tsx covers it.
5. Coming back to the app showed a different queue. The refresh used an old search text from the first render. It now reads the current query. ReturnToApp.test.tsx covers it.

Extra issues found beyond the tickets

- Live alerts were lost after a refresh. A new snapshot from the API did not know about alerts that arrived live. liveUpdates.ts now remembers them and re-applies them on every snapshot, without counting any alert twice. LiveAlertReplay.test.tsx covers it.
- Bookmark save errors. A failed save now shows an error but keeps the bookmark on screen. The next successful save clears the error. BookmarkSaveError.test.tsx covers it.
- Lifecycle leaks. Repeated background and foreground cycles now leave exactly one alert-feed listener. Everything is cleaned up on unmount, and async callbacks do not update state after unmount.

## 3. State and list updates

How you structured state, subscriptions, and list rows.

State. Each kind of state lives in one place, and no row owns state that belongs to an incident.

- QueueContext.tsx holds the shared queue: the incidents, the search text, the filters and the loading flag.
- Bookmarks and Acknowledge are separate hooks (useBookmarks.ts, useAcknowledge.ts). Their pending and error state is kept apart from the incident data, so a search or a live alert replacing the list cannot wipe an in-flight acknowledge.
- The per-incident note and expanded state live in a small zustand store, incidentDrafts.ts, keyed by incident id. FlashList reuses row components, so this state can't live in the row. The screen clears the store when it unmounts, so drafts don't outlive it.

Subscriptions.
- There is one alert-feed subscription and one AppState listener, both set up in a single effect and cleaned up on unmount.
- The listeners read the current query through queryRef, not the one from the render they were registered in.
- Each search aborts the previous one, and only the latest response is applied.
- Live alerts are stored in liveUpdates.ts and re-applied on top of every new snapshot, so a refresh can't roll them back or count them twice.

List rows.
- IncidentRow is wrapped in memo and takes plain props. It does not read the whole context.
- mergeIncidents.ts keeps the old object for any incident whose content didn't change, so a refresh that returns the same data re-renders no rows.
- keyExtractor is a stable function outside the component, and renderItem and the filtered list use useCallback and useMemo.
- The one-second "Synced … ago" clock lives in its own small component, SyncStatus. Only that label re-renders every second, not the screen or the rows.

Result: saving an incident or receiving a live alert re-renders only the affected row. RenderStability.test.tsx checks this on a 60-row list.

## 4. Async behavior

How search, saved incidents, returning to the app, and Acknowledge behave. Include the case you are least sure about.

- Search: The latest request wins. Each new search aborts the previous one, and an aborted or outdated response is ignored.
- Saved incidents: Bookmarks update in the UI immediately. Writes to storage go through one ordered queue. A failed save shows an error and keeps the bookmark on screen.
- Returning to the app: The app calls alertFeed.start(), then refresh() with the current query, not the one from first render. Going to the background calls alertFeed.stop(). Live alerts are re-applied on top of the new snapshot.
- Acknowledge: Only OPEN becomes ACK. A live-alert RESOLVED beats Acknowledge. The confirmed set stops a stale snapshot from reverting a confirmed ACK. A second tap is ignored while the request is in flight, and a failure shows an error with retry.
- Least sure about: Bookmarks when storage fails. A failed write leaves the bookmark in the UI but not in storage, so it would be gone after a relaunch if the user never taps again. A failed first read is treated as "no bookmarks", so the next save could overwrite the old list. I would add retry and skip writes after a failed read.
- Also not fully sure: confirmed is never cleared, and withConfirmedAcks forces ACK even if the server says OPEN. If the server reopened an incident, the app would still show ACK.


## 5. What you checked yourself

What I ran: I ran npx tsc --noEmit and it reported no errors. I ran npm test and all 9 suites passed (54 of 54 tests), including the original IncidentQueueSmoke.test.tsx, which I did not change.

What I saw fail before the fix: I ran SearchRace.test.tsx against the original QueueContext.tsx, in a clean copy of the starting commit. Both race tests failed. With "payment" in the search box, the list showed results from an earlier, slower search, because its response arrived last and overwrote the newer one. After adding the AbortController and the latest-request check, both tests pass.

What I did by hand: In the simulator, I:
- typed fast in the search box and checked that the list matched the final text.
- expanded a note, scrolled, and checked that it stayed on the right incident.
- tapped Save on several incidents quickly, then relaunched the app to check they were all still saved.
- sent the app to the background and returned, and checked that the list matched the current search and filter.
- tapped Acknowledge, including one that failed, and checked the error and the retry button.

What I only reasoned about and did not run:
- Storage failing. I could not make storage fail on the real device. The "couldn't save" message is tested only with a fake storage that fails.
- A failed first read. If the first read fails, the saved list starts empty, and the next save would overwrite what was stored. I found this in the code and did not run it.
- A failed save with no later tap. The bookmark looks saved on screen but is not stored. Only the error message tells the user. I did not run this either.
- A slow real network. I tested slow searches with the mock API's delays, not a real slow connection.

Videos (before and after) and screenshots, in `evidence/`:

| **Ticket 1: search race** | **Ticket 2: note on the wrong incident** | **Ticket 3: render jank** |
|:-:|:-:|:-:|
| <img src="evidence/videos/ticket1-search-race.gif" width="260" alt="Ticket 1: search race"> | <img src="evidence/videos/ticket2-note-wrong-incident.gif" width="260" alt="Ticket 2: note on the wrong incident"> | <img src="evidence/videos/ticket3-render-jank.gif" width="260" alt="Ticket 3: render jank"> |
| [full-quality mp4](evidence/videos/ticket1-search-race.mp4) | [full-quality mp4](evidence/videos/ticket2-note-wrong-incident.mp4) | [full-quality mp4](evidence/videos/ticket3-render-jank.mp4) |

| **Ticket 4: bookmarks** | **Ticket 5: return to app** | **Feature: Acknowledge** |
|:-:|:-:|:-:|
| <img src="evidence/videos/ticket4-bookmarks.gif" width="260" alt="Ticket 4: bookmarks"> | <img src="evidence/videos/ticket5-return-to-app.gif" width="260" alt="Ticket 5: return to app"> | <img src="evidence/videos/feature-acknowledge.gif" width="260" alt="Feature: Acknowledge"> |
| [full-quality mp4](evidence/videos/ticket4-bookmarks.mp4) | [full-quality mp4](evidence/videos/ticket5-return-to-app.mp4) | [full-quality mp4](evidence/videos/feature-acknowledge.mp4) |

- Screenshots: [bookmark save error](evidence/screenshots/ticket4-bookmark-save-error-full-screen.png), [Acknowledge retry error](evidence/screenshots/feature-acknowledge-retry-error-full-screen.png)

## 6. Assistant use

I used Claude Code for most of the work, with three MCP servers: execbro and react-native-mcp to see and inspect the running app, and Maestro MCP for end-to-end tests.

**What I asked it for**

- Finding the root causes, and writing the fixes and the Acknowledge feature.
- Planning Acknowledge first: I discussed with it what a good version covers and which edge cases to handle (listed in section 1) before any code was written.
- Explaining each change line by line, so I understood it before I kept it.
- Running the app and checking it:
  - execbro and react-native-mcp showed render behavior. This led to the memoized rows, the SyncStatus clock, and RenderStability.test.tsx.
  - execbro screenshots checked how the "couldn't save" error looks.
  - Maestro MCP ran end-to-end flows for search, notes, bookmarks, background and return, and Acknowledge.
  - A skill I created, `bug-demo-videos`, recorded before-and-after videos of each bug and fix.
- A `/code-review` pass on the diff. I kept only findings I could reproduce or explain.

**Two separate agents, so the tests are not biased**

- Agent 1 found each root cause and wrote the fix. For each bug it also wrote a plain-language description of the expected behavior, with no code and no implementation details.
- Agent 2 was a separate subagent. It received only that description and the public contract (`incidentApi`, `alertFeed` and the testIDs in the README). It never saw my fix, and it wrote the regression tests from the behavior alone.
- Why: a test written by the author of the fix tends to check what the fix does, not what the user needs. A blind test can catch a fix that is wrong or too narrow.
- I ran every test against the original code to confirm it failed, and against the fix to confirm it passed. If a blind test failed on the fix, I treated that as a real finding and did not edit the test to match.

**One suggestion I rejected**

Claude Code suggested search debouncing. It would reduce API calls, but a 200ms delay broke IncidentQueueSmoke.test.tsx, and I would not weaken that test to make a change pass.

**What I did myself**

- Reviewed every change before keeping it, and ran `tsc` and the full test suite after each fix.
- Ran SearchRace.test.tsx against the original code to confirm the test really catches the bug.
- Chose the order of the work, and the decision to key drafts by incident id.
- Wrote the lists of unfinished and unverified items in sections 4 and 5.