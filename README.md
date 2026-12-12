# Daily Puzzles

Daily Puzzles is a small, browser-based dashboard for keeping a personal list of the puzzles you play each day. Add puzzle links, work through them in any order, and let the dashboard clear your opened state when your chosen puzzle day begins.

GitHub Pages serves the static frontend without a build step. Personal lists and progress stay in the browser. A dedicated n8n workflow handles the shared catalogue, suggestions and approval emails.

## What it does

- Starts with a curated list of daily puzzle links.
- Offers a searchable **Library** of free browser puzzles, with category filters and an **Add to my list** button. Games already in your list, including muted games, cannot be added twice.
- Includes daily releases and unlimited games that suit a once-a-day routine.
- Includes **Suggest for library** in the action menu for puzzles outside the library, opening the suggestion form with its name and link filled in.
- **Submit suggestion** sends the details to Dave for review. If the service is unavailable, the visitor can email a copy manually.
- Lets you add your own HTTP or HTTPS puzzle links using a name and link. Enter submits the Add form, missing or invalid fields receive browser validation, and a visible message confirms a successful addition.
- Lets you rename a puzzle, change its link, or mute it temporarily; muted puzzles remain available through the three-dot action menu. The earliest specific return date is tomorrow in the device’s local time.
- Offers **Copy link** and **Share link** in each puzzle’s action menu, with a copyable link when clipboard access or native sharing is unavailable.
- Opens a puzzle in a new tab and highlights its card when you select it or activate its keyboard-accessible title link. Opening a link records a visit, not completion of the game.
- Keeps opened counts, labels and status announcements available to screen readers without visible badges or notifications.
- Supports drag-and-drop reordering from the handle, including on touch devices. The rest of each card scrolls normally. **Move up** and **Move down** in the action popover also work with a keyboard.
- Resets opened puzzles with **Reset All**, an individual puzzle’s **Reset** action, or automatically at a configurable time. Manual resets fade out the green highlight; reduced-motion settings turn that fade off.
- Lets you use either the device time zone or a specific IANA time zone, such as `Europe/London`.
- Lets you restore the original curated puzzle list from **Settings** whenever you want a clean start.
- Lets you export the current puzzle list as a JSON backup and import it on another device. Importing replaces the list and clears today’s progress.
- Sends removed puzzles to a **Bin** for seven days. Restoring a puzzle already on the active or muted list leaves the Bin copy untouched and explains why. **Remove now** removes only the chosen copy.
- Keeps an intentionally empty list empty after reload. The empty view has a **Use default list** button, with **Library** and **Add** in the header. Restoring defaults asks before clearing progress and the Bin.
- Refreshes other open tabs when the saved list changes. Conflicting saves load the latest data and ask you to retry, rather than overwrite it.

## Everyday use and offline access

The dashboard reads the saved list immediately, then refreshes the shared Library in the background. A green dot on **Library** marks unseen publications and clears when you visit the Library. On a first visit it only highlights puzzles from the last seven days. A validated copy of the catalogue is saved on this device. If the service is unavailable the website uses that copy, then the bundled puzzles if needed.

**Reset All** offers **Undo** for ten seconds. Undo restores visits from the same puzzle day and keeps any subsequent visits. Adding or editing a puzzle checks equivalent links across active and muted entries. For older backups with repeated links, Import asks whether to keep the first copy before asking to replace the list. Cancelling either prompt leaves the current list intact. Links with different fragments can open different puzzles and are kept separately.

Choose **Settings → Share my list**, check the names and addresses, then share or copy the link. Active puzzles start selected. Anyone with the link can read those names and full URLs, so leave out private links. The selection travels in the URL fragment. No progress, mute dates, Bin items or settings are included. The recipient previews the addresses and explicitly selects which ones to append. Nothing is replaced. Very long selections may need to be split between messages.

Open the site online once to let the browser save the dashboard, Library, icons, font and drag controls. Use the browser’s install or Add to Home Screen command where available. Offline access depends on the browser retaining its cache. External puzzle websites, suggestions, admin and live updates still need a connection. The service worker only caches the public app files under its own scope.

## Default list

The shared library loads at startup. New lists and resets use numbered default positions. The built-in catalogue in `library-games.js` provides the initial entries and a fallback during service outages. Use Library admin for ongoing changes.

New lists and **Use default list** use those entries in numbered order. Existing personal lists keep their saved names, links and order until the user restores defaults.

The **Add** form still needs only a puzzle name and link. It appends the puzzle to the user's personal list, where it can be dragged into position. User-added puzzles need neither a library entry nor a `defaultOrder` value.

Library category choices also come from the catalogue entries, in their first-seen order. The shared `hasPuzzle()` check recognises an existing puzzle by its ID or equivalent link when displaying the library, adding from it or restoring from the Bin. Muted puzzles count as existing entries.

Active and muted puzzle actions share native HTML popovers and event bindings. Tab reaches the actions, Arrow Down enters from the three-dot button, and Escape closes the popover and returns focus without rebuilding the list. Available actions depend on whether the puzzle is opened, muted or already in the library. Dashboard updates, including startup, use `refreshDashboard()`.

Share [the Library](https://thebigdavec.github.io/daily-puzzles/library/) to open search, category filters and puzzles directly. The **My list** link and add confirmation stay visible while the results scroll. Each visitor uses their own browser’s list. For seven days after publication, puzzles appear first with a **New** tag, newest first. Edits preserve the publication time. Adding a puzzle keeps its card in place. Among older puzzles, reopening the Library groups existing entries at the end. The sticky toolbar keeps the full date and boxed visited/total count together below the four controls. The count excludes muted puzzles. Narrow layouts use equal-width toolbar buttons with icons above their labels; settings controls stack on phones. At widths up to 560px, dialogs open as bottom sheets with rounded top corners, scrollable contents and space above the home indicator. The visible viewport keeps sheets above the on-screen keyboard; form actions stay outside the scrolling fields. Desktop dialogs retain their top-aligned presentation.

Add, Settings, Edit, Mute, Remove and link feedback use native `<dialog>` elements. Add uses a real `<form>` with required fields, puzzle actions use `popover` / `popovertarget`, and inputs and selects remain native controls. SortableJS is retained only for dragging the reorder handle; keyboard reordering uses ordinary buttons.

## Run locally

Serve the project directory with any static file server, then open the local address it prints. For example, with Python 3:

```sh
python3 -m http.server 8000
```

Open [http://localhost:8000](http://localhost:8000) in a modern browser.

Opening `index.html` directly may work in some browsers, but using a local server is recommended because the app uses JavaScript modules. Local previews use `/api/puzzles` and cannot trigger production email. A plain static server displays the fallback catalogue.

## Daily reset behaviour

Changes to the reset time and time zone save automatically on this device. Settings shows a confirmation after saving, or an error if the change could not be saved. Saved valid zones, including `UTC` and time-zone aliases, stay available even when the browser omits them from its suggested list.

In **Settings**, choose a reset time and time zone. The dashboard treats the period between two reset times as one puzzle day. For example, with a `04:00` reset in `Europe/London`, a puzzle opened at 03:30 belongs to the previous puzzle day; it becomes available again at 04:00.

When the clocks go back, a reset in the repeated hour happens at its first occurrence. When the clocks go forward, a missing reset time moves forward by the clock change: a London `01:30` reset happens at `02:30` that morning. Progress and the next-reset timer use the same boundary. Long mute waits are capped at one day; the app also checks mute dates when the tab becomes visible.

The scheduler uses browser-native `Date` and `Intl` APIs, so it works in Safari on iPhone while reset boundaries continue to follow civil time and daylight-saving changes. The app also checks the schedule whenever the tab becomes visible, so missed timers do not leave stale progress behind.

## Data and privacy

Personal dashboard state is stored locally in the browser under the `puzzle_dashboard_v3` localStorage key. Clearing site data or local storage resets the dashboard to its default puzzles. Use **Export** in Settings to keep a portable backup of a puzzle list, including an empty list; **Import** accepts that version 1 JSON backup on this or another device. Import accepts files up to 1 MB and asks before replacing your list and clearing progress and the Bin. A backup containing any invalid puzzle or repeated puzzle ID is rejected in full, leaving your current list and progress untouched. Backups contain puzzle links and mute dates, not reset settings or played progress.

Loading saved data does not write it back. Read or write failures show an error and preserve the stored data. Saves use browser Web Locks to serialise writes across tabs and check that the saved copy is still current before replacing it.

No puzzle list or progress is sent to an application server. The page loads SortableJS from cdnjs for drag-and-drop, Manrope from Google Fonts, and most puzzle favicons through Google's favicon service. Those resources require network access. The or No The uses its published icon bundled locally in `icons/` because Google's lookup returns 404. Failed icon loads display the generic puzzle icon; browsers may still log failed network requests even when the app handles them.

## Browser support

Use a current Chrome, Edge, Firefox or Safari with ES modules, native `<dialog>` and Popover API support, `Intl.DateTimeFormat` and Web Locks support. Saving requires a secure context: the published HTTPS site, or a local server on `localhost` / `127.0.0.1`. The reset settings screen also uses `Intl.supportedValuesOf()` when available to offer the full time-zone list; browsers without it receive a useful set of common zones.

## Tests

Run dashboard, catalogue, search, duplicate-link, email-draft, reset and automatic settings-save checks with Node.js 22.13 or newer (the workflow tests use the built-in SQLite module):

```sh
node --test test/*.test.js
python3 -B -m unittest discover -s test -p 'test_links.py'
```

The checks cover storage failures, stale and simultaneous tab saves, fast settings changes, empty-list removal and restoration, long mute timers, puzzle-link behaviour, shared active/muted popovers, keyboard reorder boundaries and persistence, field validation, manual-reset card preservation, accessible opened labels, duplicate matching, generated category choices, catalogue filters, suggestions, reset boundaries, distant time zones and both daylight-saving transitions. The focused reset-schedule checks can also run in a browser. Serve the project locally, then open:

```text
http://localhost:8000/test/reset-schedule.html
```

The page reports either **All reset schedule tests passed** or the failing assertion.

## Project layout

| Path                          | Purpose                                                                      |
| ----------------------------- | ---------------------------------------------------------------------------- |
| `index.html`                  | Application structure and controls.                                          |
| `main.css`                    | Dashboard layout, responsive styling, and interaction states.                |
| `script.js`                   | UI rendering, local persistence, puzzle management, and scheduling.          |
| `library/index.html`          | Shareable puzzle library page.                                               |
| `library-games.js`            | Curated catalogue, publisher evidence and review dates.                      |
| `library.js`                  | Library search, personal-list additions and suggestions.         |
| `library.css`                 | Responsive library layout.                                                   |
| `reset-schedule.js`           | Time-zone-aware puzzle-day and next-reset calculations.                      |
| `test/dashboard.test.js`      | Storage, concurrency, empty-list, mute-timer and puzzle-link regressions.    |
| `test/library.test.js`        | Catalogue, search, duplicate matching, suggestions and library interactions. |
| `test/settings.test.js`       | Automatic settings saves, validation and failure feedback.                   |
| `test/helpers/dashboard.js`   | Isolated dashboard harness using fake browser storage and locks.             |
| `test/reset-schedule.html`    | Browser test runner.                                                         |
| `test/reset-schedule.test.js` | Reset-scheduling test cases.                                                 |

`docs/mobile-app-navigation.md` is a design proposal. Its full-screen mobile navigation and browser-history behaviour are not implemented; the current app uses mobile bottom sheets and top-aligned desktop modal dialogs.

## Reviewing suggestions

1. Open the private link sent to **dave@davecollison.dev**. It works for that suggestion for 14 days, until publication or rejection. Keep the link private.
2. Check the game, choose a category, write a public description and set the frequency. **Include in the default list** is optional. Visitor notes stay private.
3. Choose **Publish to library** or **Reject suggestion**. Visitors see changes on their next page load. Existing personal lists stay intact.

To manage all suggestions and games, open **Library → Library admin → Email me a sign-in link**. The link goes only to the owner, expires after one hour and is replaced by a new request. Requests are limited to one per ten minutes. **Add puzzle** creates an entry directly. Select an existing puzzle to edit or remove it. If a save succeeds but reloading fails, **Retry refresh** reads the latest queue without repeating the save.

## Workflow maintenance

The Daily Puzzles library workflow uses a separate n8n Data Table with string columns `slot` and `record`. Pending records include private notes and review tokens. Approval and rejection replace the pending record. Expired items remain in the owner queue. Access to the table grants access to private links. Keep execution saving disabled for success, failure, manual runs and progress. Admin edits and removals must match the revision shown when the form opened. Reload stale forms before saving. Corrections and removals preserve the submission time. The form limits suggestions globally to three per minute and twenty per day. Every write must claim the revision read before the catalogue. Two requests that start together cannot both claim that revision. The losing request gets a retry message and sends no email. A Gmail failure after saving leaves an item in the queue.

**Before publishing the updated Library workflow**, add exactly one row to the existing table if the slot is absent. Set `slot` to `library-write` and `record` to the literal JSON `{"type":"gate","until":0}`. Never reset a live revision during an execution. Missing or duplicate revision rows block writes. Reads continue to work. The workflow uses a 60-second timeout and a five-minute reservation. An interrupted write therefore recovers without manually unlocking it. A successful save changes the revision before the workflow sends mail.

The daily 03:15 Europe/London schedule selects only rejection records whose original submission is at least 24 hours old. For each deletion, both the slot and the exact stored record must still match. Pending, published and removed records, including entries that hide built-in puzzles, are retained.

To rebuild the workflow, run `node backend/workflow.mjs TABLE_ID GMAIL_CREDENTIAL_ID > /private/tmp/daily-puzzles.json` and import into an unpublished draft. The generator embeds the built-in games. Check the table, revision row, Gmail sender, recipient, webhook origin, path, time zone, timeout and retention settings before publishing. Verify that claim, release and cleanup use **All Conditions**. Keep the existing version available for rollback. Avoid activating two workflows with the same path. To roll back, restore the previous version in n8n or unpublish the workflow. The site falls back to the built-in games and manual email if unavailable. Preserve the table when rolling back.

## Weekly link checks

The **Check puzzle links** GitHub Actions workflow runs on Mondays at 08:23 UTC on the default branch and supports manual runs. It reads only the published catalogue. Run `python3 -B backend/check_links.py` locally with Python 3.10+ for a report without email. The checker stops starting new checks after ten minutes and reports any remaining puzzles. A twelve-minute step timeout reserves time for notification within the fifteen-minute job. The checker follows redirects and retries HTTP 403, 429 and server errors once after ten seconds. It honours longer Retry-After delays up to one minute and defers longer waits until another run. A persistent HTTP 403 or 429 is inconclusive. If every check is blocked, the run flags the lack of results for review. HTTP 401 requires authentication and is flagged separately. A successful HTTP response does not prove that a puzzle is playable.

Missing pages, changed addresses and connection failures flag the run for owner review. No links are automatically edited or removed. The email step sends only the temporary report to the separate **Daily Puzzles link reports** n8n workflow. GitHub Actions supplies `PUZZLES_ALERT_TOKEN` in the `X-Puzzle-Report` header. The endpoint accepts plain report text and uses the existing Gmail connection with a fixed owner recipient. The checker refuses redirects and requires a positive provider acknowledgement. It never retries a send of uncertain outcome. The public log reports counts only.

To rebuild the alert workflow, use `node backend/alerts.mjs GMAIL_CREDENTIAL_ID HEADER_AUTH_CREDENTIAL_ID` and import its JSON as a draft. Check that **Daily Puzzles link reports** is the Header Auth credential and that all four execution-saving options are disabled. Never put the token in the repository or the workflow export. For rotation, replace the credential value and repository secret together. To stop reports, unpublish only the alert workflow and disable the scheduled GitHub job. The Library workflow is independent.

## Publishing

GitHub Pages serves the repository root from `main` at [Daily Puzzles](https://thebigdavec.github.io/daily-puzzles/). There is no build command. Run the checks above, commit the changes and push `main`, then verify the **pages build and deployment** run succeeds for that commit and check the live site.

When changing browser-loaded JavaScript or CSS, update its version query in the relevant HTML files or its importing module and in `sw.js`. Bump the shell version in `sw.js` whenever any cached file changes. Close all open Daily Puzzles tabs and reopen to check the updated worker. Keep the bundled Manrope and SortableJS licences in `vendor/`.

This repository has no configured formatter or formatter command. Match the existing source style when editing; do not introduce a formatting dependency just for a change.
