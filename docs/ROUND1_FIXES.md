# Round 1 — what was found and what changed

Round 1 of manual testing (Yash Shelke, 18–30 December 2026) ran 460 checks: 307 passed, 84 failed and 69 were
blocked. It also logged 21 bugs and a document of 15 screenshots ("Visual errors in Med AI"). This page answers every
one of them: **Fixed** (what changed), **By design** (why it stays), or **Round 2** (it needs a real AI model, Docker,
a second PC or another setup to check).

The work was done in four groups, each tested and pushed on its own:

| Group | What | Commit |
|---|---|---|
| A | Who may do what (roles and access) | `7441542`, `5e38b66` |
| B | Clinical correctness (kidney and liver checks, units, dates, vitals, letters) | `bb9087c` |
| C | Functional bugs (search, outbox, consent expiry, queue, AI feedback, backups …) | `c1b9ed7` |
| D | Visual and layout (scrolling, menus, dialogs, printing, report readability …) | `79acf2c` and after |

Every group ended with the whole backend suite (442 tests) and the browser suite (28 end-to-end tests) passing.

## Decisions taken with the product owner

1. **The administrator manages the hospital only.** No consultations, prescriptions, orders, signing or AI. A new
   built-in role, **Doctor + administrator**, is for a doctor who also runs the hospital.
2. **AI settings** stay with the hospital administrator, but the MED-AI console (superadmin) decides per hospital
   whether they may change them (console → hospital → **AI settings** switch). When it is off, the hospital sees its
   AI pages read-only.
3. **Colours, theme and text size** are set only under **Appearance**. Branding keeps name, logo and disclaimer. The
   second theme switch in the account menu is gone; the sun/moon button in the header stays.
4. The **Worklist** is in the menu only for administrators and for people who work in a department other than OPD.

## Bugs

| Bug | Severity | Result |
|---|---|---|
| BUG-001 Pre-visit brief ignores AI consent | Major | **Fixed.** A stored brief is hidden when the patient has not agreed to AI; the card says why. Generating one was already blocked. |
| BUG-002 Phone search finds nothing | Major | **Fixed.** Search compares digits only, and a leading +91 or 0 is ignored. |
| BUG-003 No consent expiry | Minor | **Fixed.** Settings → Consent → **Consent valid for** (days; 0 = never). An expired answer shows as *Expired* and is asked again. |
| BUG-004 Bad mail settings show a web link | Minor | **Fixed.** The mail and SMS test show the server's plain message. |
| BUG-005 Button bar covers the imaging report boxes | Minor | **Fixed.** The bar is solid, and a box you type in scrolls clear of it. |
| BUG-006 "0% cited" beside "4 cited" | Minor | **Fixed.** A citation after the full stop now counts. |
| BUG-007 Holter findings text not updated after relabelling | Cosmetic | **Fixed.** Findings are rebuilt after a relabel; the engine's original text is kept for the audit. |
| BUG-008 Live simulator prints a traceback | Cosmetic | **Fixed.** "Stopped: upload refused (401) — the bed's key was refused …" |
| BUG-009 "My hospital" instead of the hospital's name | Cosmetic | **Fixed** on the plan page and the phone-upload page. |
| BUG-010 Today's patients not updated after Call next | Minor | **Fixed.** The card follows the queue: *Called*, *With the doctor*, and counts that agree with My queue. |
| BUG-011 Call next clickable on an empty queue | Cosmetic | **Fixed.** Disabled when nobody is waiting. |
| BUG-012 Manual creatinine hides the lab eGFR | Major | **Fixed.** The eGFR shows its date and source. When a newer creatinine and a reported eGFR differ by more than 30 % within 180 days, the **lower** is used and the prescription shows "Kidney results disagree". |
| BUG-013 eGFR unit without m², ALT repeats its name | Cosmetic | **Fixed** in the report reader. |
| BUG-014 Thumbs-down not kept after reload | Minor | **Fixed.** The buttons keep their state, are filled when chosen and say what they do to a screen reader. |
| BUG-015 SMS test not in the outbox | Minor | **Fixed.** The test message is saved in the outbox. |
| BUG-016 Administrator can sign and prescribe | Critical | **Fixed** (decision 1). |
| BUG-017 Radiologist can prescribe and order | Major | **Fixed.** The Radiologist template no longer has prescribing or ordering. Existing roles made from it are updated. |
| BUG-018 Front desk can add lab results | Major | **Fixed.** Cause: the desk account had been added to the Laboratory department. A result can now be entered only by someone with a result permission, or, when result verification is on, by the department staff whose entries are then verified. |
| BUG-019 Auditor refused on imaging and ECG | Minor | **Fixed.** Read-only roles can view scans and ECGs; the prescription screen says when there is no live check. |
| BUG-020 Desk on a clinical address | Minor | **Fixed.** The desk is sent back to the chart with "Your role does not include …". |
| BUG-021 Conversations open to a role without AI | Minor | **Fixed.** Every conversation address needs AI permission. |

## Failed and blocked checks

### Sign-in, patients, desk

| Check | Result |
|---|---|
| T-AUTH-01 "Good morning, Clinic" | **Fixed.** The greeting uses the person's name (or the hospital's for a shared account). |
| T-AUTH-08 / S29-1 Recovery codes never shown | **Fixed.** The account switched to its "two-step on" view before the codes could show. They now show first, and the page changes only after **Done**. |
| T-AUTH-09 Tab title after sign-out | **Fixed.** "Sign in". |
| T-AUTH-04, -05, -10, -11 | **Round 2** (need long sessions). T-AUTH-11 is covered by BUG-020. |
| T-PAT-01 | BUG-002. |
| T-PAT-04 No "No known allergies" button | **Fixed.** **Patient confirms: no known allergies** records NKDA. The header shows it in green, the medicine checks ignore it, and a real allergy replaces it. |
| T-PAT-05 Edit / Delete only on hover | **Fixed.** Always shown (faint), full on hover or keyboard focus. |
| T-PAT-06 Same reason on four medicines | **Fixed.** Each medicine gets the diagnosis that matches its class. |
| T-PAT-07 Raw names and "abc" in vitals | **Fixed.** Vitals are checked on entry, both on screen and by the server; names are shown in words. |
| T-PAT-08 "More" on its own line, problem cut off | **Fixed.** A grouped tab shows only the open page's name; the header gives problem names more room and shows the full name on hover. |
| T-DESK-05 | BUG-020. |
| D-02, D-24 Future birth and report dates | **Fixed.** Refused on screen and by the server; a guessed future date on a report is dropped, with a note. |
| D-25 Same file for two patients | **Fixed.** The second upload is marked as a possible wrong-patient document. |
| D-12 No cancel-consultation | **Fixed.** **Cancel visit** (with a reason) closes it as cancelled, discards the draft prescription and keeps the reason in the audit log. |
| D-23 µmol/L read as mg/dL | **Fixed.** Units are converted; trends keep one unit per line and show what was reported. |
| D-45 No warning for a wrong PC clock | **Fixed.** A banner when the PC's clock is 5 minutes or more off the server's. All "today" logic uses the clinic's time zone. |
| D-47 Same account in two browsers | **By design.** A person may be signed in on several devices; Profile → *Where you are signed in* lists them and signs them out. |
| D-21, D-43 | **Round 2** (large data set; disk nearly full). |

### Tokens, consent, prescribing, orders

| Check | Result |
|---|---|
| T-TOKENS-04, S04-3, S04-4 Counts disagree | **Fixed** (BUG-010, and the clinic's own calendar day everywhere). |
| S04-5 | BUG-011. |
| S04-7 / T-PUBLIC-02 Board looks live when offline, wrong key shows a board | **Fixed.** An offline banner, and "Screen not found" for a wrong key. |
| T-TOKENS-01, -02 | **Round 2** (two doctors at once). |
| T-CONSENT-03, -04, T-SET-13 | BUG-001. |
| T-CONSENT-05 Four "Print this answer" buttons | **Fixed.** Each says which answer it prints (date and purpose). |
| T-CONSENT-06 | BUG-003. |
| T-RX-01 | T-PAT-07; SpO₂ under 92 is marked low, under 88 "very low". |
| T-RX-10 Liver warning only with a diagnosis | **Fixed.** ALT or AST above twice the upper limit also warns. |
| T-RX-13 Old AI review stays after a change | **Fixed.** A review of different medicines is hidden, with "Review again". |
| T-RX-14, S02-6 "Same as last visit" duplicates | **Fixed.** Medicines already on the draft are skipped. |
| T-RX-15 No Edit on templates | **Fixed.** |
| T-RX-16 No Discard button | **Fixed.** **Discard draft**. |
| T-RX-18 Pictures still shown when off | **Fixed.** |
| T-RX-21, T-PUBLIC-01, G-12 Verify links go to sign-in | **Fixed.** `/verify/…` is a public page. |
| T-ORD-02 One click should order | **By design.** The chip fills the order in and puts the cursor in the question box; **Order** places it, so a mis-click never orders a test. The test plan now says so. |
| T-ORD-08, S03-8 "Your scan has been reviewed" on a lab report | The test AI's fixed wording; it now says "Your report has been reviewed". **Round 2** with the real model. |
| T-ORD-03, -06, -07, S27-3 | **Round 2** (not run). |

### Documents, results, imaging, ECG

| Check | Result |
|---|---|
| T-RES-01 "162mg/dL" | **Fixed.** A space between value and unit everywhere. |
| S26-2 / T-DOC-10 Large PDF blank | A 120-page PDF previews correctly here. If a page cannot be drawn, the viewer now says so and offers **Open the file** instead of a white page. |
| Report zoom in steps | **Fixed.** ± 25 % steps, the percentage shown (click to fit), Ctrl + wheel. |
| T-IMG-03, S03-5 | BUG-005. **CT window presets** added (lung, mediastinum, soft tissue, liver, bone, brain, subdural), drawn by the server from Hounsfield units. |
| Eye photo read as a radiograph | **Fixed.** With **Detect**, a study the file does not name is now read as "say what kind of image this is first". The hint says to choose the kind for photos (eye, skin, slide). |
| X-ray not on the Overview; doctor can't upload a scan there | **Fixed.** The Overview says how many scans there are, with **Open scans** and **Upload a scan**. |
| "The report section must be easy to read" | **Fixed.** The imaging report starts with **At a glance**: urgent findings, the impression in bold, abnormal findings with their area, key words (side, size, consolidation …) marked, and normal areas on one line. |
| E2-g Report comparison | Works when the patient has two processed reports; with fewer it now says so instead of showing empty boxes. |
| E3-03 Some AI answers cannot be approved | **Fixed.** Every AI draft card (brief, diagnosis check, order help, prescription review) has **Accept** and **Reject**, kept in the audit log. |
| T-ECG-05, S09-2, S09-3 | BUG-007; "1 beat was relabelled". |
| ECG CSV fails | **Fixed.** CSV from Excel (decimal commas with ";", a "Time_ms" column) reads, and a missing sampling rate is explained. |
| ECG "already uploaded" for another patient | **By design, message fixed.** The check is on the recording itself, not its file name: the same signal in two patients' charts is a wrong-patient risk. A different recording with the same file name uploads fine. The message now names the chart it is already in. |
| T-LIVE-01..04, S11-4, T-CLI-11 | BUG-008. |
| T-IMG-04, -06, -07, -09, -11, T-ECG-03, -06, -FEED, -HL7, T-DOC-02, -03, -06, -12 | **Round 2** (not run, or need Docker / the real vision model). |

### AI, inbox, letters

| Check | Result |
|---|---|
| T-AI-02, S13-7 | BUG-006. |
| T-AI-04 Guideline Q&A missing, "activeR" | **Fixed.** Guideline Q&A is in the chart's tools with a question box; citation chips have a real space. |
| Assistant from the top bar answers nothing / no library answers without a patient | **Fixed.** Greetings get a helpful reply; library questions answer from the library. |
| S13-6 | BUG-014. |
| T-INBOX-03 Badge and list disagree | **Fixed.** The Inbox opens on **Need attention**, the same items the badge counts. |
| T-INBOX-04 "Items need attention" covers the preview | **Fixed.** A small badge until clicked; dismissing it lasts for the session. |
| T-LET-01 Blank investigations, "Kavita Joshi, 61 years" | **Fixed.** "Kavita Joshi (aged 61)"; recent results fill *Investigations done*. |
| S25-1 Clinical health "Online" when the model is off | **Fixed.** It follows the main model when the clinical model is the main one. |
| S13-3, S13-5, S06-3, T-AI-03, -07..-10, T-CLI-10, S23-2 | **Round 2** (real AI, Docker). |

### Settings and administration

| Check | Result |
|---|---|
| T-SET-06 Branding "nothing works" | Name, organisation, disclaimer and sign-in message save and show at once (header, footer, sign-in page). The colour defaults that did not seem to work are gone (decision 3). Product name and tagline need the white-label option. |
| T-SET-10 Department modules | **Fixed.** Ticked = used in that department; unticked is struck through and marked *off*. |
| T-SET-14 "1 doctors", "working.." | **Fixed.** |
| T-SET-18, S28-1, "Messages" | BUG-015. |
| T-SET-24 Set-up wizard reappears | **Fixed.** Once closed, it stays closed for the session. |
| S27-4, S29-2 Toasts cover buttons | **Fixed.** Toasts appear at the top right, under the header, and go after 3.5 s. |
| S29-2 18 sessions | **Fixed.** The latest five, with **Show all**. |
| D-44 Backups fail after a restart mid-backup | **Fixed.** A lock left by a backup whose process has gone is cleared, with its half-written files. |
| "I did not understand this section" (Integrations) | **Fixed.** The page starts with "Do you need this page?" and explains keys, webhooks and the spreadsheet in plain words. |
| "The report button should print the prescription" | **Fixed.** On the front desk's day list a seen patient with a finalised prescription has **Prescription** (prints it). The old button is now **Upload report**. |
| Settings search | **Fixed.** A search box above the settings list (also finds words like "password", "logo", "SMTP", "token"). |
| "Clinical tools" in the left rail | **Removed.** Tools open from the chart (More → Clinical tools). |
| T-CONSOLE-07 "did not understand" | Reworded in the test plan (hosted installations only). |
| S29-3, S30-2, S30-3, T-CLI-05..07, Another hospital's data, Installation | **Round 2** (skipped on purpose, or need a second hospital / VM). |

### Look, layout and printing

| Check | Result |
|---|---|
| Sidebar sticks, lower settings out of reach | **Fixed.** The settings list keeps to the window's height. |
| Unnecessary scrolls (Assistant, chart) | **Fixed.** The chart's Assistant fits the window; the documents panel was shortened. |
| Password show / hide | **Fixed** on every password field. |
| Dialogs "stutter from right to left" | **Fixed.** The opening animation replaced the dialog's centring, so it started half a width to the right. |
| ECG ↔ Imaging moves the top menu | **Fixed.** Room for the scrollbar is kept on every page. |
| S22-1 Skip link over the logo | **Fixed.** It appears above the header instead. |
| S08-1 Score popup covers cards | **Fixed.** "How it's calculated" opens inside the score card. |
| F-06 Print includes buttons | **Fixed.** Browser printing leaves out menus, buttons, banners and toasts, and prints scrolling panels in full. |
| F-01 Small windows | At 1024 × 700 and 1280 × 720 no buttons overlap and nothing scrolls sideways (checked on 9 main screens). |
| F-03 Safari, F-08 real printer, F-10 NVDA | **Round 2** (needs a Mac, a printer, and NVDA on Windows). |

## What to re-test first in Round 2

1. Sign in as **Administrator** and as **Doctor + administrator**: menus, and that the administrator cannot consult,
   prescribe, sign or use AI (Part C of the test plan was updated).
2. In the console, switch a hospital's **AI settings** off; its administrator sees AI pages read-only.
3. Kavita Joshi: Metformin with the disagreeing kidney results; a patient with ALT 128 and Nimesulide.
4. Queue: call several patients; the Queues card, My queue and Today's patients agree.
5. Consent with **valid for 1 day**; change the PC date, see *Expired* and the clock banner.
6. The imaging report **At a glance**, CT window presets, and printing a screen.
7. Everything marked **Round 2** above, with the real AI key.
