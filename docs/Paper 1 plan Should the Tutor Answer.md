# Paper 1 plan: Should the Tutor Answer?

Dec 12, 2026 · @Nandy

## Sources and conflicts

This plan uses the project docs (PROJECT\_CONTEXT, ARCHITECTURE, EVALUATION), the Phase 1 paper PDF, and the code on the `fix/phase2-all` branch, which is the only branch that contains the commits EVALUATION.md cites (`12cc0e5`, `ff5c861`). `main` is older (`7856920`).

**review.md was not found.** It is not in the project files, not in any branch of the repository, and the Phase 1 PDF has no reviewer annotations or marks. The review table below is therefore built from three stand-in sources, each labelled: your own instructions in this request, EVALUATION.md §5 ("What is still missing for a paper"), and my own reviewer-style reading of the old paper. If you share review.md, the table will be redone against it.

**Conflicts found between files** (not resolved silently):

| Topic | Old paper says | Current docs say | Use |
| --- | --- | --- | --- |
| Retrieval results | Table II: Hit@3/5/8 0% (0/20), top-1 page 0%, refusal 60%, gate P 33.3%, R 10% | EVALUATION §2.1: Hit@3 95–100%, refusal 0–90%, gate P 66.7–83.3%; all runs marked **INVALID** (fake embedder) | Neither. Both are invalid; re-run needed |
| Router accuracy | 100% (35/35) as a result | EVALUATION §2.3: the 5 LLM cases are correct by construction; dataset is AI-generated and unreviewed | Not usable in Paper 1 |
| Test counts | 201 backend, 139 frontend | 295 backend, 164 frontend | Neither: tests are not research results |
| Buddy lines | "native-speaker-reviewed lines" | All lines marked review pending | Docs are correct; this belongs to Paper 2 anyway |
| Sufficiency gate | "generation is skipped in favor of a structured refusal" when evidence is weak | §4.5: the gate never blocks in practice (top RRF score ≥ 1/61 > 0.010) | Docs are correct, and this is the paper's central finding |
| Chunk size | 400–800 tokens "preserving page context" | Chunks never span pages since `ff5c861`; short pages give smaller chunks | Docs |

**Your web or LLM fallback: designed, offered, but not built.** I checked the tutor code. When the gate fails, the reply is a fixed refusal that ends "Would you like me to search other documents or answer from general knowledge?". Nothing handles a "yes": the old design document planned an opt-in fallback, and both the old paper and PROJECT\_CONTEXT §7 item 7 list it as not working. Web search (DuckDuckGo or Tavily) exists only in the lesson generator, not in tutor chat. There is also no "course boundary" check: the system cannot currently tell "in the course but not in these notes" from "off-topic". The plan below treats this as a third action to build and test, not as an existing feature.

## 1. Review points

Of 26 points, 24 are accepted and 2 are partly disputed. Nine need an experiment, two move to Paper 2, and the rest are rewriting or deletion. Source key: **U** = your request, **E** = EVALUATION.md §5, **C** = my reading of the old paper (stand-in for the missing review.md).

| # | Review point | Src | Agree? | Fix | Action |
| --- | --- | --- | --- | --- | --- |
| 1 | The system is called NeuroLearn | U | Agree | Use PadhAI everywhere; drop the "implemented as" phrasing | Rewrite |
| 2 | Scope covers three unrelated contributions (RAG, learning engine, webcam) | U, C | Agree | Paper 1 = retrieval, citation accuracy, answer/abstain decision only | Rewrite |
| 3 | Webcam, EAR, PERCLOS, calibration, break engine, Fig. 2 and Fig. 4 | U | Agree | Remove from Paper 1 entirely | Move to Paper 2 |
| 4 | Privacy section on biometric data, GDPR/DPDP for video | C | Agree | Paper 1 keeps only a short ethics note on sending note text to LLM providers | Move to Paper 2 |
| 5 | Quizzes, mastery, SM-2, planner take several pages | U | Agree | One paragraph in the system overview, no equations | Rewrite |
| 6 | Fig. 1 capability coverage comparison | U, C | Agree | Self-scored feature checklist, not a measurement; delete | Delete |
| 7 | Test counts (201/139 or 295/164) reported as results | U, E | Agree | Tests show the code runs, not that it works well; delete from Results | Delete |
| 8 | File, class and variable names throughout | U | Agree | Describe components by function; methods as equations | Rewrite |
| 9 | Section VI.C bug list (endpoint mismatch, mascot artwork) | U | Agree | Delete; keep only limitations that affect the claims | Delete |
| 10 | Results section has no measured quality numbers | C | Agree | Fill only from the new runs; \[RESULT NEEDED\] until then | Experiment |
| 11 | Table II retrieval numbers came from a fake embedder on 5 toy paragraphs | E | Agree | Discard; re-run with BGE-M3 on Postgres/pgvector | Experiment |
| 12 | No real dataset of course PDFs and human-written questions | E | Agree | Build one: real course PDFs, answerable, in-course-unanswerable and off-topic questions, in English and Tanglish | Experiment |
| 13 | Sufficiency threshold never blocks (top RRF ≥ 1/61 > 0.010) | E | Agree | Report as a finding; compare gate off, current, calibrated | Experiment |
| 14 | Answer faithfulness not measured | E | Agree | Human ratings plus an automatic support check | Experiment |
| 15 | No baselines | E | Agree | Keyword-only, vector-only, hybrid; no-retrieval LLM | Experiment |
| 16 | Citation check compares page numbers only; uncited answers marked grounded | C | Agree | Measure citation precision and recall per sentence; report the uncited case | Experiment |
| 17 | Tanglish claimed but never evaluated | C | Agree | Separate Tanglish test set; report every metric per language | Experiment |
| 18 | Refusal offers a general-knowledge answer that does not work | U, C | Agree | Build the opt-in fallback as a third action and test it | Experiment |
| 19 | Router accuracy (35 AI-written messages, fake LLM) | E | Agree | Router is outside Paper 1's scope; drop it | Delete |
| 20 | Novelty not established | E | Agree | Claim is an evaluation finding, not "first system"; see §3 | Rewrite |
| 21 | Research gap stated as "these parts are rarely combined" | C | Agree | A combination is not a gap reviewers accept; reframe around abstention for code-mixed course QA | Rewrite |
| 22 | Related work is mostly knowledge tracing and drowsiness, with nothing on attribution, abstention or code-mixing | C | Agree | Replace with the literature in §2 | Rewrite |
| 23 | Contributions are features, not testable claims | C | Agree | Restate as measurable claims tied to the RQs | Rewrite |
| 24 | OCR evaluation planned (CER on handwriting) | C | Partly | Out of Paper 1's scope; restrict the dataset to text PDFs and state it as a limitation | Rewrite |
| 25 | Placeholder "Fig. 6 Example of a figure caption"; Tables I and II share one title | C | Agree | Delete and renumber | Delete |
| 26 | Old references (e.g. HICSS 2026, ENESET 2026) | C | Partly | Keep only those I could open; \[7\] Ye 2025 and \[1\] Vu-Minh may stay if verified | Rewrite |

On row 21, I disagree with the old paper's framing, not with the reviewer: "nobody combined RAG, spaced repetition and a webcam" is the weakest kind of novelty claim, and splitting the papers removes it anyway.

## 2. Related work and the gap

I opened 30 papers. Most of what PadhAI does is already well studied: hybrid retrieval, citation evaluation, and abstention in RAG all have strong prior work, and "answer, abstain, or fall back to the web" is essentially CRAG \[15\]. The remaining gap is narrow but real: nobody I found measures the answer/abstain/fallback decision for **course-PDF question answering when the student asks in Tanglish (Tamil-English code-mixed text) and the notes are in English**, with page-level citations checked.

**Honesty note.** For every paper below I read the abstract page (arXiv abstract, ACL Anthology page or the first page of the PDF), not the full text. Before writing the paper, each one we keep needs a full read; any detail beyond the abstract is marked \[CITATION NEEDED\] until then. Two old-paper references (Vu-Minh, HICSS 2026; Ye, ICCECE 2025) could not be found or opened, so they are dropped for now.

### Retrieval and fusion

| # | Paper | What it shows | Use in Paper 1 |
| --- | --- | --- | --- |
| 1 | [Lewis et al., RAG, NeurIPS 2020](https://arxiv.org/abs/2005.11401) | Retriever + generator beats parametric-only models on open-domain QA | Defines RAG |
| 2 | [Karpukhin et al., DPR, 2020](https://arxiv.org/abs/2004.04906) | Dense retrieval beats BM25 by 9–19% top-20 on open-domain QA | Dense baseline motivation |
| 3 | [Thakur et al., BEIR, NeurIPS 2021](https://arxiv.org/abs/2104.08663) | BM25 is a robust zero-shot baseline; dense models often fail out of domain | Why keyword-only is a serious baseline |
| 4 | [Cormack et al., RRF, SIGIR 2009](https://cormack.uwaterloo.ca/cormacksigir09-rrf.pdf) | Reciprocal rank fusion beats single systems and Condorcet | PadhAI's fusion method |
| 5 | [Bruch et al., Fusion functions, 2023](https://arxiv.org/abs/2210.11934) | Convex combination of scores beats RRF and needs few labels to tune | Explains why an RRF score is a poor sufficiency signal; candidate calibrated gate |
| 6 | [Chen et al., BGE M3-Embedding, 2024](https://arxiv.org/abs/2402.03216) | Multilingual embedder, 100+ languages, dense and sparse modes | PadhAI's embedder |

### Citation and attribution

| # | Paper | What it shows | Use |
| --- | --- | --- | --- |
| 7 | [Rashkin et al., AIS, 2021](https://arxiv.org/abs/2112.12870) | Annotation framework for "attributable to identified sources" | Human rating protocol for citation support |
| 8 | [Gao et al., ALCE, EMNLP 2023](https://arxiv.org/abs/2305.14627) | Citation recall/precision benchmark; best models lack full support \~50% of the time on ELI5 | Citation metrics definition |
| 9 | [Liu et al., Verifiability, Findings EMNLP 2023](https://arxiv.org/abs/2304.09848) | Only 51.5% of generative-search sentences fully supported; 74.5% of citations support their sentence | Motivation: fluent answers are often unsupported |
| 10 | [Wallat et al., Correctness is not faithfulness, 2024](https://arxiv.org/abs/2412.18004) | Up to 57% of citations are not what the model relied on | Limitation of page-number checking |
| 11 | [Min et al., FActScore, EMNLP 2023](https://arxiv.org/abs/2305.14251) | Atomic-fact scoring against a source | Automatic support check option |
| 12 | [Es et al., RAGAS, 2023](https://arxiv.org/abs/2309.15217) | Reference-free faithfulness and relevance metrics for RAG | Secondary automatic metric, validated against humans |

### Knowing when not to answer

| # | Paper | What it shows | Use |
| --- | --- | --- | --- |
| 13 | [Rajpurkar et al., SQuAD 2.0, 2018](https://arxiv.org/abs/1806.03822) | Adding unanswerable questions drops F1 from 86% to 66% | Unanswerable-question design |
| 14 | [Geifman & El-Yaniv, Selective classification, 2017](https://arxiv.org/abs/1705.08500) | Reject option traded off as risk vs coverage | Risk–coverage evaluation framing |
| 15 | [Yan et al., Corrective RAG, 2024](https://arxiv.org/abs/2401.15884) | Retrieval evaluator triggers correct / ambiguous / web-search actions | Closest prior work to your fallback idea |
| 16 | [Kamath et al., Selective QA under domain shift, 2020](https://arxiv.org/abs/2006.09462) | Trained calibrator answers 56% at 80% accuracy vs 48% for softmax | Calibrated abstention baseline idea |
| 17 | [Kadavath et al., LMs mostly know what they know, 2022](https://arxiv.org/abs/2207.05221) | Large LMs are fairly calibrated at self-evaluation | Supports "LLM self-decline" as a condition |
| 18 | [Feng et al., Don't hallucinate, abstain, 2024](https://arxiv.org/abs/2402.00367) | Multi-LLM probing improves abstention accuracy up to 19.3% | Alternative abstention methods |
| 19 | [Wen et al., Abstention survey, 2024](https://arxiv.org/abs/2407.18418) | Taxonomy of abstention methods, benchmarks and metrics | Framing and metric choice |
| 20 | [Asai et al., Self-RAG, 2023](https://arxiv.org/abs/2310.11511) | Model learns when to retrieve and critiques its output | Related adaptive design (needs training; not used) |
| 21 | [Mallen et al., When not to trust LMs, 2022](https://arxiv.org/abs/2212.10511) | Retrieve only when needed; LMs fail on long-tail facts | Motivates the no-retrieval condition |
| 22 | [Jeong et al., Adaptive-RAG, 2024](https://arxiv.org/abs/2403.14403) | Classifier routes queries to no / single / multi-step retrieval | Related routing design |
| 23 | [Chen et al., RGB benchmark, AAAI 2024](https://arxiv.org/abs/2309.01431) | LLMs struggle with negative rejection when retrieved text lacks the answer | Direct motivation for a pre-generation gate |
| 24 | [Thakur et al., NoMIRACL, 2023](https://arxiv.org/abs/2312.11361) | 18 languages; some LLMs hallucinate on >88% of non-relevant queries | Multilingual abstention; closest to the Tanglish angle |

### Code-mixed language

| # | Paper | What it shows | Use |
| --- | --- | --- | --- |
| 25 | [Khanuja et al., GLUECoS, 2020](https://arxiv.org/abs/2004.12376) | Code-switched benchmark, Hindi-English and Spanish-English only | Shows Tamil-English is absent from benchmarks |
| 26 | [Winata et al., Code-switching survey, 2022](https://arxiv.org/abs/2212.09660) | Decades of code-switching NLP; open challenges | Background |
| 27 | [Chakravarthi et al., Tamil-English corpus, 2020](https://arxiv.org/abs/2006.00206) | 15,744 Tamil-English YouTube comments for sentiment | Only Tamil-English resource found; not QA |
| 28 | [Sawhney & Goswami, FIRE CMIR 2025](https://ceur-ws.org/Vol-4173/T3-3.pdf) | Romanised English-Bengali code-mixed retrieval; BM25 + dense + reranker | Code-mixed retrieval exists for Bengali, not Tamil course QA |

### Course-grounded tutors

| # | Paper | What it shows | Use |
| --- | --- | --- | --- |
| 29 | [Nazar et al., CourseGPT, 2024](https://arxiv.org/abs/2407.18310) | Course-material tutor; 88.0% correctness, 66.6% faithfulness in a pilot | Closest system; reports no abstention or citation accuracy |
| 30 | [Hicke et al., AI-TA, 2023](https://arxiv.org/abs/2311.02775) | Open-source RAG teaching assistant on Piazza data; RAG matters most | Related system |

Also opened but probably not cited: [Kweon et al., real-world VTA deployment](https://arxiv.org/html/2506.17363v1) (no abstention), [Jain et al., KITE tutor, 2026](https://arxiv.org/html/2605.12988) (grounded, no abstention), [Gupta et al., Code Mixologist](https://arxiv.org/html/2602.11181v1) (survey; mentions Tanglish once), [Singh, Hinglish hallucination probes, 2026](https://arxiv.org/pdf/2609.22138) (more hallucination in Hinglish than English), and [Dror et al., significance testing, ACL 2018](https://aclanthology.org/P18-1128/) (methods reference for §4).

### What is done and what remains

Done by others: hybrid retrieval and RRF; citation precision and recall; abstention and selective QA; a web-search fallback when retrieval is weak (CRAG); course tutors with faithfulness scores; multilingual abstention in 18 languages.

Still open, as far as these 30 papers show: (a) course tutors report correctness but not whether they refuse correctly or cite the right page; (b) no study tests answer/abstain decisions on Tamil-English code-mixed questions against English course notes; (c) the specific failure we found, that an RRF score cannot act as an absolute relevance threshold, is predicted by \[5\] but not shown for a deployed tutor. The paper should claim (a)–(c) as an evaluation contribution, not as a new method. "First" should not appear: a 30-paper search cannot prove it.

## 3. Research questions and contribution

The paper asks three questions, and its contribution is an evaluation, not a new algorithm. Every claim below can be proven or disproven by the experiment in §4.

**Three question types.** The design rests on separating questions into three classes, which matches your idea of a course boundary:

- **Answerable (A):** the uploaded notes contain the answer on a known page.
- **In-course gap (G):** the topic belongs to the course syllabus but the uploaded notes do not cover it. The right action is either to abstain or to give a clearly labelled answer that is not from the notes.
- **Off-topic (O):** outside the course (for example, cricket). The right action is to abstain.

**RQ1 (retrieval).** How accurately do keyword, vector and hybrid search find the correct page for English and for Tanglish questions over English course PDFs?

**RQ2 (answer decision).** How well do three decision policies separate A, G and O questions: no gate (the LLM decides alone), the current gate, and a calibrated gate? What is the trade-off between wrong answers and wrong refusals, and does it differ between English and Tanglish?

**RQ3 (grounding).** How often do answers cite the right page and say only what that page supports, with retrieval versus without retrieval, and does a labelled fallback for G questions keep students from mistaking outside knowledge for notes content?

**Contribution we can prove** (written as testable claims):

1. A labelled test set of real course PDFs with human-written A, G and O questions in English and Tanglish, each A question tied to its page. Size and source: \[RESULT NEEDED\].
2. A comparison of keyword, vector and hybrid retrieval, and of three answer policies, reported separately for English and Tanglish with confidence intervals.
3. A diagnosis of why the current gate never blocks, with a short proof and an empirical check. With RRF constant k = 60, the top-ranked chunk always scores at least

```latex
\max_d \mathrm{RRF}(d) \ge \frac{1}{k+1} = \frac{1}{61} \approx 0.0164 > \tau = 0.010
```

So any non-empty result passes. This is a property of rank fusion, which discards score magnitude \[5\].

4. A calibrated gate on a score that keeps magnitude (top dense similarity, or a convex combination of normalised scores), with the threshold chosen on a held-out split, and its measured risk–coverage curve.
5. If built (see the decision below): a three-action policy (answer from notes, labelled fallback answer, abstain), evaluated on the G class.

**What we cannot claim:** learning gains, student trust, or anything about real users (there are none yet); anything about scanned or handwritten notes; and generality beyond the courses and two models tested.

**Title check.** The working title fits these RQs. Two risks: if the Tanglish set ends up small (under about 100 questions), "in English and Tanglish" may overstate it; and if the fallback is built, the paper is about three actions, which "Should the Tutor Answer?" still covers. No change suggested now.

## 4. Experiment spec

One harness, run on real course PDFs with the real embedder and database, answers all three RQs. The dataset is the slow part: people must write the questions, and that work can start today while the code is built.

### 4.1 Dataset

- **Courses:** 3 courses, each with 30–80 pages of text-based lecture PDFs used with the instructor's permission. Mixed subjects are better than three CSE courses.
- **Building the G class:** for each course, upload only some syllabus units (for example units 1–3) and write G questions about the withheld units. That gives in-course gaps with a known answer key.
- **Per course, English:** 60 A questions (each with gold page or pages), 20 G, 20 O. That is 300 English questions in total.
- **Tanglish:** a native speaker rewrites every English question in Tanglish, giving 300 parallel pairs. Add about 50 questions written in Tanglish from scratch, to check that translated questions behave like natural ones.
- **Writers:** at least two people who did not write the code. No LLM-generated questions.
- **Agreement:** a second person labels the gold page for a 20% sample; report Cohen's kappa.
- **Splits:** threshold tuning by leave-one-course-out (tune on two courses, test on the third, rotate). Never tune and test on the same course.

### 4.2 Conditions

| Factor | Levels |
| --- | --- |
| Retrieval | **K** keyword only (Postgres full-text); **V** vector only (BGE-M3, pgvector); **H** hybrid RRF (current, k = 60, top 6) |
| Sufficiency gate | **Off** (always generate; LLM may self-decline); **Current** (RRF ≥ 0.010 or dense ≥ 0.28, with one rewrite); **Calibrated** (threshold on top dense similarity, tuned per split) |
| Generation | **With retrieval** (notes in prompt, cite pages); **Without retrieval** (same model and prompt, no notes) |
| Fallback (if built) | **None** (abstain on G and O); **Labelled** (scope check, then a general-knowledge answer marked "Not from your notes", no citations, for G; abstain for O) |
| Language | English; Tanglish (every metric reported separately) |

Fixed: smart model Llama 3.3 70B via one pinned provider, temperature 0, same prompts as production. Record the commit hash and model ID in every result file. Repeat 50 random questions three times to check run-to-run variation.

The scope check for the fallback compares the question embedding with the course's topic descriptions (already stored) and calls the question in-course if the best similarity passes a threshold tuned on the same splits. An LLM classifier given the syllabus topic list is the alternative.

### 4.3 Metrics

- **Retrieval (A only):** Hit@1, Hit@3, Hit@6 (gold page among top k chunks), MRR@6, and top-1 page accuracy.
- **Decision (all classes):** 3×3 confusion of action (answer from notes, labelled fallback, abstain) against class (A, G, O). From it: answer rate on A, wrong-refusal rate on A, false-answer rate on O, and abstention precision, recall and F1. Risk–coverage curve and its area (AURC) for the calibrated gate.
- **Answer quality (A answered):** correctness against the gold page (correct, partial, wrong); per sentence, whether the cited page supports it; citation precision and recall as in ALCE \[8\]; rate of answers with no citation.
- **Raters:** two humans rate a stratified sample of 150 answers; an LLM judge from a different model family rates all, and its agreement with the humans is reported. If agreement is low, only human ratings are used.
- **Fallback:** share of G questions answered with the label, share of fallback answers carrying any fake citation (should be 0), and correctness of fallback answers.
- **Cost:** LLM calls, tokens and median latency per question for each policy.

### 4.4 Ablations

1. Query rewrite on versus off.
2. Gate signal: RRF score versus top dense similarity versus a convex combination of normalised scores \[5\].
3. Top-k of 3, 6 and 10.
4. Full-text configuration `english` versus `simple` (the English stemmer may hurt Tanglish words).
5. Citation check on versus off, to measure what it actually removes.

### 4.5 Statistics

- 95% confidence intervals by bootstrap (10,000 resamples of questions) for every number in every table.
- Paired binary outcomes (Hit@k, correct decision) between two systems, and between an English question and its Tanglish twin: McNemar's test.
- Paired continuous outcomes (MRR, AURC): paired bootstrap or Wilcoxon signed-rank.
- Holm–Bonferroni correction across the comparisons in each table.
- Report effect sizes. The word "significant" appears only for corrected p < 0.05 \[Dror et al.\].

### 4.6 Output tables

| Table | Rows | Columns |
| --- | --- | --- |
| T1 Dataset | Course × language | Pages, A/G/O counts, mean question length, kappa |
| T2 Retrieval | K, V, H × English, Tanglish | Hit@1, Hit@3, Hit@6, MRR@6, page accuracy (each with CI) |
| T3 Decision | Gate off, Current, Calibrated, Calibrated + fallback × language | Answer rate A, wrong-refusal A, false-answer O, G handled correctly, abstention F1, AURC |
| T4 Confusion | One 3×3 matrix per policy and language | Appendix |
| T5 Answer quality | Without retrieval, Current, Calibrated × language | Correct %, supported sentences %, citation precision, citation recall, uncited % |
| T6 Ablations | The five ablations | Change in the main metric of each, with CI |
| T7 Cost | Each policy | Calls, tokens, median latency |
| Fig. A | Score histograms of A, G and O questions for RRF and dense similarity | Shows why RRF cannot separate them |
| Fig. B | Risk–coverage curves per gate and language |  |

### 4.7 Prompt for your coding session

```markdown
Context: PadhAI repo, branch fix/phase2-all. I am writing Paper 1, "Should the Tutor Answer?". Do NOT reuse scripts/eval_retrieval.py or eval/retrieval_set.json (fake embedder, toy data; marked INVALID in EVALUATION.md). Never generate evaluation questions with an LLM.

Task 1 - Harness (new script scripts/eval_paper1.py):
- Runs against Postgres + pgvector with EMBED_PROVIDER=local (BGE-M3, pinned revision). Refuse to run with the fake embedder or SQLite.
- Input: a JSONL dataset, one row per question: id, course_id, lang (en|ta), pair_id, class (A|G|O), question, gold_pages (list, A only), unit.
- Retrieval modes: keyword-only, vector-only, hybrid RRF (current). Add a flag for the full-text config (english|simple) and top-k (3|6|10).
- Gate modes: off, current (as in sufficiency.py), calibrated (threshold on top dense cosine, or a convex combination of min-max normalised dense and keyword scores; threshold passed in).
- Query rewrite on/off.
- Generation modes: with retrieval (production tutor prompt and guard_out), without retrieval (same model, no chunks).
- For every question save: retrieved chunk ids, pages, RRF, dense and keyword scores, gate decision, final action (answer|fallback|abstain), answer text, citations, sources, LLM calls, tokens, latency.
- Write results to paper1_results/<run_id>/ as JSONL plus a run.json with commit hash, model IDs, provider, settings and timestamp. Commit these files (not under the gitignored eval/results/).

Task 2 - Fallback (only if I confirm): when the gate says insufficient, a scope check compares the question embedding with the course's topic descriptions; above a threshold, call the smart model for a general-knowledge answer that starts with a fixed label "Not from your notes:", has no citations or sources, and is stored with grounding_status "fallback". Otherwise abstain as now. Put it behind a setting, default off. Add unit tests.

Task 3 - Analysis script scripts/analyse_paper1.py: from saved results only, produce tables T1-T7 and figures A-B as specified in the plan (bootstrap 95% CIs with 10,000 resamples, McNemar for paired binary outcomes, Wilcoxon or paired bootstrap for MRR and AURC, Holm-Bonferroni per table, Cohen's kappa). Threshold tuning must be leave-one-course-out. Output Markdown and CSV tables.

Task 4 - Dataset template: create paper1_data/TEMPLATE.jsonl with 3 example rows (clearly fake, marked EXAMPLE) and paper1_data/WRITING_GUIDE.md explaining classes A/G/O and how to write Tanglish twins. Do not create real questions.

First do a dry run on one tiny real PDF and 6 questions I write, and show me the saved files. Do not report any number as a result until I give you the full dataset. Update EVALUATION.md with each run (date, commit, setup).
```

## 5. New IEEE outline and what to delete

The new paper is a six-page IEEE conference paper built around the three RQs; the system takes about half a page and every result slot stays \[RESULT NEEDED\] until the runs finish.

### Outline

1. **Abstract** (150–200 words). Problem, the three question classes, what was compared, headline numbers \[RESULT NEEDED\]. **Index Terms:** retrieval-augmented generation, abstention, citation accuracy, code-mixing, educational question answering.
2. **I. Introduction.** Students ask tutors about their own notes; a wrong answer and a wrong refusal both cost something. Define Tanglish at first use as Tamil-English code-mixed text. State RQ1–RQ3 and the testable contributions from §3.
3. **II. Related Work.** A. Retrieval and fusion \[1–6\]. B. Citation and attribution evaluation \[7–12\]. C. Abstention and selective answering, including CRAG \[13–24\]. D. Code-mixed language processing \[25–28\]. E. Course-grounded tutors \[29, 30\]. Close with the gap from §2.
4. **III. System Overview.** PadhAI in one paragraph and one pipeline figure: upload, page-exact chunking, indexing, question, retrieval, decision (answer, fallback, abstain), generation, citation check. One sentence that PadhAI also generates quizzes and flashcards and schedules review with SM-2 and a study planner, which this paper does not evaluate.
5. **IV. Method.** A. Chunking and indexing. B. Keyword, vector and hybrid retrieval, with equations for cosine similarity and RRF. C. The answer decision: current gate, the 1/(k+1) bound, the calibrated gate, the scope check and fallback. D. Grounded generation and citation verification, as a set operation on cited and retrieved pages.
6. **V. Experimental Setup.** Dataset (Table I), conditions, metrics, raters and agreement, statistical tests, models and hardware.
7. **VI. Results.** A. Retrieval (Table II). B. Answer decision (Table III, Figs. 2–3). C. Answer quality and citations (Table IV). D. Ablations (Table V). E. Cost and latency (Table VI). All \[RESULT NEEDED\].
8. **VII. Discussion.** English versus Tanglish; why rank fusion cannot gate; error analysis with real examples from the runs.
9. **VIII. Limitations.** Three courses, mostly translated Tanglish, one generator model, page-level (not sentence-level) citation checking, LLM judge, text PDFs only, no real users.
10. **IX. Ethics.** Instructor permission for PDFs; annotator consent and credit; note text is sent to third-party LLM providers; risk that students trust fallback answers; no student data collected.
11. **X. Conclusion.**
12. **Acknowledgment, with AI-use disclosure.** IEEE requires that AI-generated content be disclosed in the acknowledgments, naming the AI system, the sections affected and the level of use; pure editing and grammar help is outside the policy but disclosure is still recommended ([IEEE guidance](https://open.ieee.org/author-guidelines-for-artificial-intelligence-ai-generated-text/)). If you target a specific conference, its own rule wins.
13. **References** (IEEE numbered).

### Delete from the old paper

| Item in old paper | Why |
| --- | --- |
| Fig. 1 capability coverage comparison and the coverage score table (Table I) | Self-scored feature checklist, not a measurement |
| Table II "Verified offline evaluation", Sec. VIII.A and every test count (201, 139, 21/21, 60/60) | Passing tests are not research results |
| All retrieval and router numbers (0/20, 60%, 33.33%, 100% routing) | INVALID or from fake components |
| Fig. 5 router accuracy | Fake LLM, out of scope |
| Every file, class, variable and setting name (e.g. SignalManager, face-signals.worker.ts, RETRIEVAL\_MIN\_SCORE, guardrail\_events, eval\_retrieval.py, halfvec) | Describe by function; use equations |
| Sec. VI.C bug list and brand clearance item | Engineering to-do, not research |
| Sec. IV.B (mastery, SM-2, roadmap) and Sec. V layer-by-layer architecture | Shrink to one paragraph in III |
| Webcam: Sec. IV.C, V.B, Fig. 2, Fig. 4, EAR keywords, Related Work B and C, DPDP/GDPR text, contribution 3 | Move to Paper 2 |
| Related Work A (knowledge tracing, ITS reviews) and refs \[2\]–\[6\], \[8\], \[9\] | Off-topic for Paper 1; \[2\], \[6\] may go to Paper 2 after re-checking |
| Fig. 6 "Example of a figure caption" | Template placeholder |
| "Native-speaker-reviewed lines" claim | Contradicts the docs (review pending) |
| The name NeuroLearn and "implemented as PadhAI" | System is PadhAI |
| Phase history, shared `.env` paragraph, OCR engine details | Not relevant to the claims |
| Author list and affiliations | Not changed by me; please confirm who the authors of Paper 1 are |

## 6. Name check and next step

"PadhAI" is already used by at least four Indian education products, two of them AI study assistants very close to ours. This is not a legal opinion; it is what a web search and the opened pages show.

| Product | Who | What it does | Similarity |
| --- | --- | --- | --- |
| [PadhAI (UPSC app)](https://india.entrepreneur.com/news-and-trends/ai-app-padhai-clears-upsc-exam-scores-170-out-of-200-in/475768) | Indian startup (padhai.ai), reported June 2024 | AI chatbot, quizzes, doubt clearing, book summaries for UPSC | High |
| [PadhAI learning assistant](https://sites.google.com/nitrr.ac.in/padhai) | Hosted on an NIT Raipur site, 2025 | Answers questions from photos of notes and textbooks (OCR) | High |
| [PadhAI online school](https://analyticsindiamag.com/ai-news-updates/iit-madras-faculty-platform-padhai-to-offer-data-science-courses-at-affordable-costs) | One Fourth Labs (IIT Madras faculty), since 2020 | Paid AI and data science courses | Medium (same name, AI education, well known) |
| [PadhAI reading app](https://pratham.org.uk/pratham-launches-padhai-transforming-literacy-with-ai-powered-reading-assessments) | Pratham, March 2025 | AI reading assessment for children | Medium |

For a paper this is workable: say once that PadhAI is a research prototype unrelated to other products of that name. For a public launch, the name would likely need to change; the code already keeps brand names in one place, so a rename is a small job.

**Decision needed from you:** whether to build the fallback (labelled general-knowledge answer for in-course gaps) before the experiment. My recommendation is yes, LLM-only without web search, because web results change daily and would make the results impossible to reproduce.

**Next step:** start the dataset now. Pick the 3 courses, get the instructors' permission for their PDFs, and find two classmates to write the questions; the coding prompt in §4.7 can run in parallel.
