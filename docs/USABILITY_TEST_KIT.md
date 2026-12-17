# MED-AI — usability test kit and screen-reader checklist

For the two things that cannot be done by testing software: watching real people, and listening with a real screen reader.
Run it before the first customer, then once per release that changes screens.

## 1. Who and how

- **5 people per role, or 5 in total for a first round**: at least 2 doctors, 2 reception/desk staff, 1 radiology or
  ECG technician. Five people find most problems; more of the same role mostly repeats them.
- 30 minutes each, one at a time, on a **demo hospital with the seeded data** (`tools/qa/fresh.sh`), in their usual
  browser, at the screen size they really use (1366×768 is common: check it).
- One person facilitates, one takes notes. Do not help; say "what would you do next?". Ask them to think aloud.
- Say at the start: "We are testing the software, not you. Nothing you do is wrong." Ask permission to take notes or
  record the screen. Use only demo patients, never real ones. Thank them; note anything they asked for.

## 2. Tasks (read aloud one at a time; stop a task after 3 minutes)

| # | Role | Task | Success | Target |
|---|---|---|---|---|
| R1 | Desk | A new patient walks in. Register them and give them a token | Patient exists, token issued | under 90 s |
| R2 | Desk | Record the patient's consent for treatment and messages | Answer chosen, saved with a signature | under 90 s |
| R3 | Desk | Upload a lab report a patient brought; say who it belongs to | Filed on the right chart | under 2 min |
| R4 | Desk | The patient for 11:00 arrived; mark them and find their token slip | Arrived, slip opened | under 60 s |
| D1 | Doctor | Start the day: who is next? Open that patient | Right chart open | under 30 s |
| D2 | Doctor | Find out what is abnormal in this patient's recent tests | Names the abnormal values | under 60 s |
| D3 | Doctor | See and consult: write a prescription with 3 medicines and print it | Prescription signed, PDF opened | under 4 min |
| D4 | Doctor | Order a chest X-ray and an ECG | Both orders exist, with a reason | under 2 min |
| D5 | Doctor | A scan result came back: read the AI draft, correct one line and sign | Report signed | under 3 min |
| D6 | Doctor | Ask the assistant about the kidney values; say where the answer came from | Opens the source | under 90 s |
| T1 | Technician | Find today's orders for your department; start one; enter the result | Order verified | under 3 min |
| T2 | ECG | Upload an ECG, review the AI reading, change a finding, sign | Signed | under 3 min |

## 3. Observation sheet (one row per participant per task)

`Participant · role · task · done unaided (Y / with a hint / N) · time · wrong turns · errors made · quote · severity`

Mark: **S1** could not finish; **S2** finished with a wrong turn or a hint; **S3** slowed or irritated; **S4** wish.
Count a "wrong turn" when they open a screen that does not hold what they were looking for. Things to watch for:
where the cursor hesitates; where they read a label twice; a click that is not a button; scrolling for something;
confusion about **Orders & results / Medicines / History / More** (the grouped chart menus);
missing the consent choice; not noticing the AI draft must be checked and signed.

## 4. Afterwards (5 minutes)

Ask: what was easiest, what was most confusing, what would you not trust, what would you want on the first screen.
Rate 1–7: "I could do my work quickly with this" and "I understand what it is telling me" (SEQ per task is fine).

**Decide a pass:** every task done unaided by at least 4 of 5 people, no S1, and each S2 that two people hit gets fixed
before the next round. Record results in `docs/UX_REVIEW.md` §4 as new findings.

## 5. Screen-reader checklist (NVDA on Windows with Firefox or Chrome; JAWS; VoiceOver on Safari)

Do each with the monitor off or eyes closed, keyboard only. Pass = a blind user could finish it.

1. **Sign in:** fields are announced with their names; a wrong password is read out without searching for it.
2. **Page load:** the page title is read; Tab once reaches "Skip to main content" and Enter lands in the content.
3. **Landmarks:** the landmark list (NVDA `D`, VoiceOver rotor) shows Main navigation, Tools and settings, Main, and on a chart "Patient chart".
4. **Headings:** `H` moves through headings in a sensible order; one level-1 on each page.
5. **Dashboard:** "Today's patients" reads time, name, status and the Open button's patient; the queue count is announced.
6. **Chart menus:** the button says "Orders & results, now on Results"; arrow keys move through items; Escape closes and keeps focus on the button.
7. **Forms:** leave "First name" empty and submit: the message is read ("First name is required."), focus is on the field, and fixing it clears the message.
8. **Dialogs:** opening says the dialog's name; Tab stays inside; closing returns to the button that opened it.
9. **Consent:** the three answers read as a group; Save is announced as unavailable until one is chosen.
10. **Results:** an abnormal value is announced as abnormal (not by colour alone); charts have a text alternative.
11. **AI draft:** it is announced as an AI draft needing review; "Sign" says which report.
12. **Toasts:** a saved, failed or duplicate message is announced without moving focus.
13. **Tables and lists:** the worklist and patient list read row by row with column names.
14. **Sign out** is reachable at 1280 and 1024 px wide.

Record: reader and browser, version, what was said, what was missing. Add a finding for each miss.

## 6. What was checked by software instead (see UX_REVIEW.md §7)

axe on 14 screens, an accessibility-tree check of 7 screens, keyboard focus on 393 screens, Firefox and WebKit browser
runs, printing. These reduce the list above; they do not replace it.
