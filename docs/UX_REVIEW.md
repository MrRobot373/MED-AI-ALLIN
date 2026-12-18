# MED-AI — desktop UI / UX review (2026-12-17)

MED-AI is a desktop product (no phone version), so this review covers laptop and desktop windows only: **1024, 1280,
1366, 1440, 1920 and 2560 px wide**, light and dark themes, seven roles (administrator, doctor, front desk, viewer,
radiologist, cardiologist, radiology desk) and the provider's console. It was done on a live demo with a worked-up
patient (scan, ECG, prescription, orders).

**How:** an automated pass over **731 screen visits** (accessibility with axe, layout, text size, headings, tab titles,
keyboard focus, time to settle); measured tasks done by clicking through the interface; keyboard and dialog tests;
screenshots of the main screens read one by one.

**Follow-up (same day):** the top four findings are fixed (§3b); Firefox and WebKit, printing and a screen-reader
approximation were tested (§7). **Still not covered, because it cannot be done from here:** real users (no usability
session with doctors or reception) and a real screen reader (NVDA, JAWS, VoiceOver). `USABILITY_TEST_KIT.md` is the
kit for both. Everything below is evidence from the test, not a substitute for watching five people use it.

## 1. Verdict

The design is **clear, consistent and efficient** for the daily work, with a handful of real gaps that are cheap to
fix; most of those were fixed in this round (§3). What remains is mostly *hierarchy and wording*, not broken things.

| Area | Rating | In one line |
|---|---|---|
| Daily flow (reception, doctor, radiology, cardiology) | **Strong** | 6 clicks from today's list to a finalised prescription; reception registers a walk-in in 2 clicks |
| Visual design, consistency, dark theme | **Strong** | One system (cards, pills, badges); dark theme is polished; every focus stop has a visible ring |
| Speed | **Strong** | Every screen settles in about a second (median 1.0 s, slowest 1.5 s on the demo) |
| Information structure | **Good, with two weak spots** | The patient chart has 15 tabs with near-synonyms; the doctor's home puts a document preview first |
| Forms and validation | **Fair** | Browser "Please fill out this field" bubbles instead of inline messages; consent defaults to "Agrees" |
| Accessibility | **Good after fixes** | No critical or serious problem left on the tested screens except minor items (§4) |
| Laptop-size windows | **Fixed** | The header ran past the edge at 1280 px (administrator) and at 1024 px (everyone); now fits |

## 2. What works well (keep it)

- **Reception's home** is a model screen: today's list on the left with clear status (Expected / Waiting / Done),
  *Arrived* one click away, walk-in and report upload on the right.
- **The consultation screen** puts "before you see the patient" (last visit, results since, scans and ECGs since, AI
  brief) next to the actions (write prescription, order test), with notes that autosave.
- **The prescription editor** is rich but calm: templates, "same as last visit", quick-add chips, live safety checks.
- **Specialist screens** (scan viewer + report editor; ECG trace + accept/reject findings + "the report will say")
  show the work and the result side by side.
- **Honest empty and error states**: "Nothing to read", "No tests ordered in this consultation", "Patient not found".
- **Keyboard**: shortcuts (G then H, P, I…), Ctrl+K search that finds a patient and opens the chart on Enter, dialogs
  that trap focus and close on Esc, visible focus rings on every stop tested (393 screens).
- **Consent dialog**: plain-language purposes, signature / paper / spoken, a signature required before saving.

## 3. Fixed in this round

| # | Problem | What was done |
|---|---|---|
| UX-01 | **Every screen had the same browser tab title ("MED-AI")** (57 of 57): several open charts could not be told apart | Titles say where you are: "Dashboard · MED-AI", "Rohit Verma — Orders · MED-AI", "Settings — Users · MED-AI" |
| UX-02 | **Header overflow on laptop windows:** at 1280 px the administrator's account menu and "New" button ran off the screen; at 1024 px the account menu (and so Sign out) was unreachable for everyone | Menu labels give way to icons (with tooltips and screen-reader text) when the window is narrow; the right-hand buttons never shrink off-screen. Checked 1366, 1280, 1024 |
| UX-03 | **No "skip to content"**: 41 Tab presses from the page top to the first patient in the list | "Skip to main content" is the first Tab stop |
| UX-04 | **Focus was lost when a dialog closed** (dropped to the top of the page) | Focus returns to the button that opened the dialog |
| UX-05 | **Unnamed controls:** Settings number fields, sliders, model pickers and 5 dropdowns had no accessible name (critical) | Named; `Field` now links wrapped inputs and marks fields in error (`aria-invalid`) |
| UX-06 | **Nested controls** in the Documents list (a button holding another button) | Row and Details button are siblings; Details names the document |
| UX-07 | **Sent away silently:** opening a page your role may not use dropped you on the dashboard or Profile with no word; unknown addresses did the same | A message says why ("Your role does not include the audit log." / "That page does not exist…") |
| UX-08 | **Inbox shown twice:** a header icon and the Inbox menu item showed the same count, in two formats (101 and 99+) | One indicator, on the menu item, up to 999+ |
| UX-09 | Unlabelled landmarks (3 navigations announced identically) | Main, Tools and settings, Patient chart, Settings sections |
| UX-10 | Two colour pairs just under the 4.5:1 contrast limit (white on the red "99+" badge, white on the dark-theme blue) | Darker badge red; dark-theme accent kept readable |
| UX-11 | Patient chart tab strip clipped at 1440 px ("Encounter…") | Tighter tabs, icons hidden below 1536 px; still scrolls on smaller windows |
| UX-12 | "Tap the +" (touch wording) in a desktop product | "Click the +" |

Regression tests added in `frontend/e2e/ux.spec.ts` (tab titles, skip link, header fit at 3 widths, focus return,
explanation on redirect); the accessibility test now covers 14 screens instead of 7. Browser suite: **24 / 24 pass.**

## 3b. Top four findings: fixed

| # | Was | Now |
|---|---|---|
| UX-20 | Doctor's home led with a large document preview; today's list started halfway down the screen; "My queue" was a tall empty card | Work first, on the left: workload, My queue (one line when empty), Today's patients. The document preview is the second column |
| UX-21 | Patient chart: 15 tabs, near-synonyms | Overview and Consultation, then four named menus: **Orders & results** (orders, results, scans, ECG, documents), **Medicines** (prescriptions, medications), **History** (timeline, encounters, problems), **More** (letters, assistant, tools). The button says where you are ("Orders & results: Results") |
| UX-22 | Overview showed three empty cards for a patient with no labs | Score header and "Key areas of concern" appear only when there are results; otherwise one line says how to get them. Work column first here too |
| UX-23 | The browser's own validation bubble | Inline message under each field ("First name is required."), red field, announced to screen readers, focus on the first problem, cleared as you fix it (`lib/inlineValidation.ts`) |
| UX-24 | Consent defaulted to "Agrees" with both purposes ticked | Nothing is chosen: the patient's answer and at least one purpose must be picked before Save is enabled |
| UX-25 | A floating "N items need attention" card covered the viewer on every visit | Shown once per session (dismiss remembered) |

Tests: `ux.spec.ts` now has 9 tests (4 new); `clinical-flow.spec.ts` follows the new chart menus. Browser suite: **28 / 28 on
Chromium**; unit tests 8 / 8.

## 3c. Minor accessibility items: fixed (2026-12-18)

| # | Was | Now |
|---|---|---|
| UX-26 | Text as small as 9.75 px (hospital name, menu group labels, count badges) | Smallest text 0.74 rem (about 11 px) everywhere |
| UX-35 | Heading levels skipped (card titles were h3 under the page's h1) on ~70 screens; "browse" link 4.3:1; empty table headers; two unnamed side panels on the Assistant; Assistant without a level-1 heading; chart menu names that did not match their visible text | Card titles are h2; darker "browse" link; table action columns named; side panels labelled; Assistant has a heading; menu button text is its name ("Orders & results: Results") |
| — | Found by the new sweep: three small contrast cases (finished worklist rows dimmed, "No signature" on the signature box in the dark theme, the selected prescription/letter line in the dark theme); "Choose an image" link in the setup wizard in the dark theme | Fixed |
| UX-30 (part) | Inbox links smaller than 24 px | Title and patient links have a 24 px minimum height (bulk actions still open) |

A full axe sweep (`tools/qa/axe-sweep.mjs`: 3 roles × 37 screens, light and dark) now reports **no violations of any
level**.

## 4. Open findings (not fixed), by value

| # | Sev. | Finding | Suggested change |
|---|---|---|---|
| UX-27 | Low | **Two navigation systems:** top pills plus a left icon-only rail (Tools, Library, Administration, Audit, Settings). Labelled for screen readers and tooltips, but new users must hover to learn them; the shortcuts (G P …) have no cheat-sheet (`?` does nothing). | Show rail labels on wide windows; add a `?` shortcut list. |
| UX-28 | Low | **Settings pages all have the heading "Settings"**; the section is only in the side list. | Heading = the section name. |
| UX-29 | Low | **Worklist tab "To do" also lists work finished today** (marked "Result sent to doctor") while its counters show 0 waiting. Intended, but the name says otherwise. | Rename ("Open and finished today") or group the finished ones. |
| UX-30 | Low | **Inbox: 160 rows, no bulk action**, about 230 small links (< 24 px) per page. Counts differ by design (101 "need attention" excludes low priority, 160 is all). | Bulk "mark reviewed"; larger row targets; say what each number counts. |
| UX-31 | Low | **Truncated chips** ("Heart failure with reduced e…") on the dashboard and patient list. | Tooltip with the full text, or allow two lines. |
| UX-32 | Low | **Dates in date boxes follow the browser's locale** (mm/dd/yyyy on a US-language PC) while the app writes "17 Dec 2026". Indian PCs are normally dd/mm/yyyy. | Set the browser language to English (India); or a text date field. |
| UX-33 | Low | **ECG review: the trace uses the top 45 % of the screen**, the rest of the left pane is empty; Accept/Reject buttons are small (26 px). | Taller trace; larger buttons. |
| UX-34 | Low | **Phone / narrow-window code paths still exist** (a slide-out menu, a second menu row) but are not supported or tested. | Show "Use a window at least 1024 px wide" below that, or remove the dead paths. |

## 5. Task effort (measured by clicking through)

| Task | Role | Clicks | Notes |
|---|---|---|---|
| Register a walk-in patient (3 fields) | Front desk | **2** (+ consent: sign and save) | The consent dialog opens by itself after registering |
| Open a patient from today's list and start the consultation | Doctor | **3** | Visit reason comes from the appointment |
| From today's list to a finalised prescription (diagnosis typed, one quick-add medicine) | Doctor | **6**, about 8 seconds | Prescription opens pre-filled with the notes' diagnosis |
| Find a patient by name and open the chart | Anyone | **1 shortcut + 1 key**: Ctrl+K, type, Enter | |
| Reach the first patient in the list by keyboard | Anyone | 41 Tab presses before the fix; now Tab, Enter (skip link), then the list | |

## 7. The "not covered" items

**Other browsers.** Firefox and WebKit (Safari's engine) were installed and the whole browser suite run in each
(`E2E_BROWSER=firefox|webkit npx playwright test`). On a fresh demo database: Firefox 26 pass + 2 timeouts that pass on
re-run; WebKit 27 + 1 that passed on re-run. The failures moved from run to run and appeared only with two workers on a
small container, so they are load timeouts, not engine differences. No layout or behaviour difference was found in the
tests. The ECG upload tests pass only once per database (the duplicate guard rightly refuses the same recording twice).
Not tested: Safari on macOS itself, Edge, older versions.

**Printing.** Server PDFs (prescription, imaging report, ECG report, investigation order) were generated and read:
A4, one page each, clinic header, patient line, table, signature, QR "scan to verify", footer, correct text. Pages
printed from the browser (dashboard, chart, results, prescriptions, timeline, inbox) hide the header, menus, footer
and buttons (`no-print`), and nothing of the app's chrome leaks into the text. Small things left: a missing age prints
as "—"; the browser print of the chart includes the document thumbnails; the inbox prints 10 pages. Token slip: needs a
patient marked arrived, not generated in this pass.

**Screen reader (approximation).** Not a real screen reader. An accessibility-tree check of 7 screens found landmarks
labelled, one H1 on each, no unnamed controls, no images without alt, live regions present, dialogs named. One gap
found and fixed: the Worklist page had no heading when the user belongs to no department. A real NVDA/JAWS/VoiceOver
pass is still needed; the checklist is in `USABILITY_TEST_KIT.md`.

**Real users.** Cannot be done from here. The kit has tasks, success measures and an observation sheet for five people.

## 6. Repeat

`tools/qa/ux-audit.mjs` re-runs the automated pass (needs a demo from `tools/qa/fresh.sh`); `frontend/e2e/ux.spec.ts`
and `accessibility.spec.ts` run with the browser suite on every push.
