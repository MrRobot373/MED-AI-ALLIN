# MED-AI testing — step by step

The order to do everything in, as a day-by-day checklist. The details of each test are in
[TEST_PLAN.md](TEST_PLAN.md); setting up the PC is in [SETUP_WINDOWS.md](SETUP_WINDOWS.md).

**Easiest way:** open **`docs/testing-guide.html`** in Chrome or Edge (double-click it). It holds this guide, the
setup guide and the whole test plan. You tick each step and set each test to Pass, Fail, Blocked or N/A. It saves as
you go, counts your progress, writes bug reports, and exports the results to Excel (CSV). Your ticks stay in that
browser on that PC: use **Export backup** at the end of every day.

> **Buttons in the HTML page:** **✓** Pass · **✗** Fail (a note box opens: write what you saw) · **!** Blocked (could
> not be tested, e.g. no printer) · **N/A** does not apply · **✎** note · **+ Bug** writes a bug report for a failed
> test. Click a pressed button again to clear it. **Show → Not done yet** lists only what is left; the search box finds
> tests by word or ID. The **Results** tab shows progress by part and every failure.

About 9 working days for one tester. With two testers, split the scenarios and run Part C together.

---

## Day 0 — Prepare (half a day)

- [ ] Read [TEST_PLAN.md §1](TEST_PLAN.md#1-how-to-run-this-plan) (how to run it, and the severity levels S1 to S4) and §2 (accounts and patients).
- [ ] Install Python 3.12, Node 22, Git and the Visual C++ runtime ([SETUP §1](SETUP_WINDOWS.md#1-install-the-programs-once)).
- [ ] Download the code and run `scripts\setup.bat` ([SETUP §2–3](SETUP_WINDOWS.md#2-get-the-code)).
- [ ] Edit `.env`: console account and the two encryption keys ([SETUP §3.1](SETUP_WINDOWS.md#31-settings-in-env-once)). **No API key in `.env`.**
- [ ] Start with the test AI: `scripts\demo.bat --mock` ([SETUP §4](SETUP_WINDOWS.md#4-first-start-with-the-test-ai-no-api-key)).
- [ ] Do the 5-minute quick check ([SETUP §4.2](SETUP_WINDOWS.md#42-quick-check-5-minutes)).
- [ ] Sign in once as every account in [SETUP §4.1](SETUP_WINDOWS.md#41-demo-accounts) and write down the new passwords.
- [ ] Optional: run the automated tests ([SETUP §4.3](SETUP_WINDOWS.md#43-optional-the-automated-tests-on-windows)). All should pass.
- [ ] Prepare the extra files listed in [TEST_PLAN §2.3](TEST_PLAN.md#23-files-to-upload-during-tests).
- [ ] In the HTML guide: type your name as tester, choose **Round 1**.
- [ ] Stop the server and copy the `data` folder to `data-round1-start` (a clean point to go back to).

## Round 1 — Function, with the test AI (4 days)

### Day 1 — Clinic basics

- [ ] Morning checklist ([TEST_PLAN §1.4](TEST_PLAN.md#14-before-every-testing-day)).
- [ ] Scenarios **S01–S08** (walk-in patient, follow-up, order to result, tokens, wrong-patient report, pregnancy, kidney, AF).
- [ ] Features **B1–B5** (sign-in, patients, front desk and tokens, consent, prescriptions).
- [ ] **Part C** permission matrix: every role, every row.
- [ ] Write a bug report for every Fail. **Export backup** at the end of the day.

### Day 2 — Departments and AI screens

- [ ] Morning checklist.
- [ ] Scenarios **S09–S17** (Holter, critical ECG, Live Assist, scans, Assistant, end of day, staff, import, letters).
- [ ] Features **B6–B11** (orders, documents, results, imaging, ECG, Assistant and library).
- [ ] Export backup.

### Day 3 — Hospital, admin and failures

- [ ] Morning checklist.
- [ ] Scenarios **S18–S30** (second hospital, plan limits, phone upload, partners, keyboard, reading instructions, viewer, AI down, power cut, departments, messages, security, backups).
- [ ] Features **B12–B17** (inbox, letters, every settings page, console, public pages, command line).
- [ ] **Part D** mistakes, edge cases and failures.
- [ ] Export backup.

### Day 4 — Screens and wrap-up

- [ ] **Part F** screens, browsers (Chrome, Edge, Firefox), printing, keyboard.
- [ ] **Part G** security, the rows that work on a PC (G-01, G-04 to G-12).
- [ ] **H4** automated suites.
- [ ] Results page: check that every Fail has a bug report. Sort bugs by severity.
- [ ] Hand the bug list to development. **Export CSV** of results and bugs.

### Between rounds

- [ ] Every S1 and S2 bug fixed.
- [ ] Each fix re-tested in its test, and in the scenario where it was found. Mark it Pass only after the re-test.
- [ ] Update the code on the test PC (`git pull`, `scripts\setup.bat`) ([SETUP §8](SETUP_WINDOWS.md#8-reset-back-up-update)).

## Round 2 — The real AI and your API key (3 days)

### Day 5 — Switch to the real models

- [ ] In the HTML guide choose **Round 2** (Round 1 results are kept separately).
- [ ] Start on a clean data folder and enter the models and the key in **Settings → AI models**, then Test and Save ([SETUP §5](SETUP_WINDOWS.md#5-switch-to-your-real-ai-models-and-api-key)).
- [ ] System status: all green.
- [ ] Load the demo with the real AI ([SETUP §5.3](SETUP_WINDOWS.md#53-load-the-demo-hospital-with-the-real-models)), then the real-AI check ([SETUP §5.4](SETUP_WINDOWS.md#54-check-the-real-ai-5-minutes)).
- [ ] Scenarios **S01–S13** again. Write down every AI time.

### Day 6 — AI quality

- [ ] **E1** automatic suites, **three times** (server stopped). Keep all three reports.
- [ ] **E2** clinician review: book the doctor, the radiologist and the cardiologist for this.
- [ ] **E3** AI safety checks (all must pass).
- [ ] **E4** speed table.
- [ ] **S25** (AI goes down) with the real AI.

### Day 7 — The rest with the real AI

- [ ] The **(AI)** rows of Part B (T-RX-03, T-RX-13, T-RX-19, T-ORD-08, T-IMG-03, T-AI-04, T-AI-07 …).
- [ ] Scenarios **S14–S30** again where they use AI (S18 to S23 at least).
- [ ] Usability sessions with real users and the screen-reader checklist (Usability kit tab), if planned.
- [ ] Export CSV. Fix and re-test the new bugs.

## Round 3 — The customer's installation (2 days)

### Day 8 — Install like the customer

- [ ] Choose **Round 3**.
- [ ] **H1** installation tests on the kind of server the customer will have (Docker, HTTPS).
- [ ] **Part G** again on this installation: production checks, HTTPS, headers, security checklist all green.
- [ ] The starred scenarios: **S01, S03, S05, S10, S14, S18, S30**.
- [ ] **H2 / H3** if the customer is a large hospital.

### Day 9 — Decide

- [ ] Every bug fix re-tested.
- [ ] Coverage map: every row ticked ([TEST_PLAN §11](TEST_PLAN.md#11-coverage-map-every-feature--its-tests)).
- [ ] Release checklist ticked and signed ([TEST_PLAN §12](TEST_PLAN.md#12-release-decision-and-sign-off)).
- [ ] Results and bugs exported (CSV and backup), and attached to the release with the three AI evaluation reports.
- [ ] Remove the API key from the test PC ([SETUP §11](SETUP_WINDOWS.md#11-before-handing-the-pc-back)).

---

## Tips

- Two browsers side by side (desk and doctor) save a lot of signing in and out.
- If something looks slightly wrong, report it. Small oddities are often the first sign of a bigger bug.
- Take a screenshot before you click past an error. Make sure no API key is visible in it.
- If the test data gets messy, stop the server and copy back `data-round1-start`.
