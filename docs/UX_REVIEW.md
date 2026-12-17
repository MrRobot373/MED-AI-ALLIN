# MED-AI — desktop UI / UX review (2026-12-17)

MED-AI is a desktop product (no phone version), so this review covers laptop and desktop windows only: **1024, 1280,
1366, 1440, 1920 and 2560 px wide**, light and dark themes, seven roles (administrator, doctor, front desk, viewer,
radiologist, cardiologist, radiology desk) and the provider's console. It was done on a live demo with a worked-up
patient (scan, ECG, prescription, orders).

**How:** an automated pass over **731 screen visits** (accessibility with axe, layout, text size, headings, tab titles,
keyboard focus, time to settle); measured tasks done by clicking through the interface; keyboard and dialog tests;
screenshots of the main screens read one by one.

**Not covered:** real users (no usability session with doctors or reception), a real screen reader, real monitors and
operating systems, other browsers than Chromium, printing. Everything below is evidence from the test, not a
substitute for watching five people use it.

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

## 4. Open findings (not fixed), by value

| # | Sev. | Finding | Suggested change |
|---|---|---|---|
| UX-20 | **Medium** | **The doctor's home puts a large document preview first** (680 px wide, full height: the oldest unreviewed report, here a wrong-patient warning). The daily work, *My queue* and *Today's patients*, sits right of it, and today's list starts halfway down a 900 px screen. "My queue" shows a tall empty card when nobody waits. | Lead with *My queue* + *Today's patients*; make document review a compact card that links to the inbox. |
| UX-21 | **Medium** | **Patient chart: 15 tabs, five pairs of near-synonyms** (Reports vs Results, Prescriptions vs Medications, Consultation vs Encounters, plus Orders, Scans, ECG, Timeline, Letters, Problems, Assistant, Clinical tools). People will guess wrong which holds what. | Group: Overview · Visits (Consultation, Encounters, Timeline) · Orders & results (Orders, Results, Scans, ECG, Reports) · Medicines (Prescriptions, Medications) · More. |
| UX-22 | **Medium** | **Patient Overview is dominated by the latest document's preview** while *Clinical snapshot* and *Key areas of concern* show empty states ("0 of 0 markers") for a patient with no labs: three large cards say nothing. | Summary first (allergies, active problems, medicines, last visit, open orders); the preview as a side card. |
| UX-23 | **Medium** | **Validation uses the browser's own bubble** ("Please fill out this field."): unstyled, one field at a time, wording in the browser's language, gone on the next keystroke. Only one form uses inline messages. | Inline messages under each field (the `Field` component already supports `error`). |
| UX-24 | **Medium** (compliance) | **Consent defaults to "Agrees" with both purposes ticked.** A signature or witness is still required, so it cannot be saved blind, but a default "yes" is weak evidence of an informed choice. | No default: staff must pick *Agrees / Does not agree / Withdraws* and tick the purposes. |
| UX-25 | Low–Med | **A floating card ("101 items need attention", "4 new findings") sits over the document viewer** at the bottom left of the dashboard and the chart, and repeats the Inbox count. | Show once per session, top-right, auto-dismiss; or remove (the Inbox badge already says it). |
| UX-26 | Low–Med | **Very small text:** hospital name under the logo 10.5 px; menu group labels ("PERSONAL", "ORGANISATION") and count badges 9.75 px. | Raise to 11–12 px minimum for a clinical product. |
| UX-27 | Low | **Two navigation systems:** top pills plus a left icon-only rail (Tools, Library, Administration, Audit, Settings). Labelled for screen readers and tooltips, but new users must hover to learn them; the shortcuts (G P …) have no cheat-sheet (`?` does nothing). | Show rail labels on wide windows; add a `?` shortcut list. |
| UX-28 | Low | **Settings pages all have the heading "Settings"**; the section is only in the side list. | Heading = the section name. |
| UX-29 | Low | **Worklist tab "To do" also lists work finished today** (marked "Result sent to doctor") while its counters show 0 waiting. Intended, but the name says otherwise. | Rename ("Open and finished today") or group the finished ones. |
| UX-30 | Low | **Inbox: 160 rows, no bulk action**, about 230 small links (< 24 px) per page. Counts differ by design (101 "need attention" excludes low priority, 160 is all). | Bulk "mark reviewed"; larger row targets; say what each number counts. |
| UX-31 | Low | **Truncated chips** ("Heart failure with reduced e…") on the dashboard and patient list. | Tooltip with the full text, or allow two lines. |
| UX-32 | Low | **Dates in date boxes follow the browser's locale** (mm/dd/yyyy on a US-language PC) while the app writes "17 Dec 2026". Indian PCs are normally dd/mm/yyyy. | Set the browser language to English (India); or a text date field. |
| UX-33 | Low | **ECG review: the trace uses the top 45 % of the screen**, the rest of the left pane is empty; Accept/Reject buttons are small (26 px). | Taller trace; larger buttons. |
| UX-34 | Low | **Phone / narrow-window code paths still exist** (a slide-out menu, a second menu row) but are not supported or tested. | Show "Use a window at least 1024 px wide" below that, or remove the dead paths. |
| UX-35 | Minor | Remaining automated findings: heading levels skip (cards use h3 under h1) on ~70 screens; two small contrast cases (the "browse" link on the upload drop zone 3.9:1; one prescription list line 3.7:1); one empty table header on the audit log. | Maintenance pass. |

## 5. Task effort (measured by clicking through)

| Task | Role | Clicks | Notes |
|---|---|---|---|
| Register a walk-in patient (3 fields) | Front desk | **2** (+ consent: sign and save) | The consent dialog opens by itself after registering |
| Open a patient from today's list and start the consultation | Doctor | **3** | Visit reason comes from the appointment |
| From today's list to a finalised prescription (diagnosis typed, one quick-add medicine) | Doctor | **6**, about 8 seconds | Prescription opens pre-filled with the notes' diagnosis |
| Find a patient by name and open the chart | Anyone | **1 shortcut + 1 key**: Ctrl+K, type, Enter | |
| Reach the first patient in the list by keyboard | Anyone | 41 Tab presses before the fix; now Tab, Enter (skip link), then the list | |

## 6. Repeat

`tools/qa/ux-audit.mjs` re-runs the automated pass (needs a demo from `tools/qa/fresh.sh`); `frontend/e2e/ux.spec.ts`
and `accessibility.spec.ts` run with the browser suite on every push.
