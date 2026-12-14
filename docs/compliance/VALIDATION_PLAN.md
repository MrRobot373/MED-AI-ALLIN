# M10.1 — Real-model validation plan

Run on the server with the intended models configured (Settings → AI models), the demo seeded
(`python -m app.seed demo`) and the reference library loaded (`python -m app.seed knowledge`). Nothing here writes to
real patients: the suites create evaluation visits and patients and delete them, with their AI runs, afterwards.

```
python -m app.cli eval-data ptbxl --count 300     # once: PTB-XL test-fold ECGs from PhysioNet (CC BY 4.0)
python -m app.cli eval                            # every suite; or --suite imaging,ecg,medicine,brief
```

The report is saved in `data/evals/` with the model names, and shown in Settings → Clinical content.

| Suite | What is measured | Pass threshold | Needs |
|---|---|---|---|
| extraction | lab values read from real report PDFs | recall and precision ≥ 95 % | patient files |
| retrieval | right source in the top 5 | ≥ 90 % of questions | embedding (+ reranker) |
| abstention | declines what the library cannot answer | ≥ 90 % | language model |
| grounding | answers cite evidence and invent no citation | ≥ 95 % each | language model |
| imaging | main finding named on abnormal demo scans; normal scans not called abnormal | ≥ 80 % / ≥ 75 %; no failed drafts | vision model |
| ecg | engine vs cardiologists on 300 PTB-XL test ECGs, per class | AF sens ≥ 90 % spec ≥ 95 %; MI 70 / 90; CLBBB, CRBBB 85 / 97; LVH 50 / 90; 1AVB 70 / 95; normal 80 / 80 | none (engine) |
| medicine | relevant suggestion; nothing the patient must not have shown; unsafe proposals the engine had to stop | ≥ 80 %; 100 %; ≤ 15 % of lines | clinical model |
| brief | names what matters (incl. every recorded allergy); no number the model was not given | ≥ 85 %; ≥ 95 % | clinical model |

Honest limits, to state in the written report:

- **Imaging** uses 13 demo scans: a smoke test that the vision model reads each modality, not a validation. A
  validation needs a few hundred labelled studies per modality from the target hospitals, read by radiologists.
- **ECG** thresholds are a starting point for the cardiologist to confirm. Check that PTB-XL fold 10 was not used in
  training (`reference/cardiotic-ai/ml` training reports). Holter beat labelling (MIT-BIH) is not in this suite yet.
- **Medicine and brief** cases are the demo patients; the clinical lead should add cases from their own practice.
- Run each suite **three times**: model answers vary; report the worst run.
