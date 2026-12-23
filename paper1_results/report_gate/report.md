# Paper 1 tables

**Gate decisions only: "answer" means the gate let the question through. No answer was written, and the model could still have declined.**

Values are point estimates with 95% bootstrap confidence intervals (10,000 resamples of questions).

Runs:
- `20261212T214711Z_hybrid_k6_english_gate-off_rewrite-off_none` (commit `793de30`)
- `20261212T214827Z_hybrid_k3_english_gate-off_rewrite-off_none` (commit `793de30`)
- `20261212T214940Z_hybrid_k10_english_gate-off_rewrite-off_none` (commit `793de30`)
- `20261212T215053Z_vector_k6_english_gate-off_rewrite-off_none` (commit `793de30`)
- `20261212T215205Z_keyword_k6_english_gate-off_rewrite-off_none` (commit `793de30`)
- `20261212T215316Z_hybrid_k6_simple_gate-off_rewrite-off_none` (commit `793de30`)
- `20261212T215427Z_keyword_k6_simple_gate-off_rewrite-off_none` (commit `793de30`)
- `20261212T220304Z_hybrid_k6_english_gate-current_rewrite-off_none` (commit `2d1266b`)
- `20261212T220417Z_hybrid_k6_english_gate-calibrated-dense_rewrite-off_none` (commit `2d1266b`)
- `20261212T220530Z_hybrid_k6_english_gate-calibrated-convex_rewrite-off_none` (commit `2d1266b`)
- `20261212T220701Z_hybrid_k6_english_gate-calibrated-dense_rewrite-on_none` (commit `2d1266b`)
- `20261212T220929Z_hybrid_k6_english_gate-calibrated-convex_rewrite-on_none` (commit `2d1266b`)
- `20261212T221705Z_hybrid_k6_english_gate-off_rewrite-on_none` (commit `7de4ff2`)
- `20261212T221818Z_hybrid_k6_english_gate-current_rewrite-on_none` (commit `7de4ff2`)

## T1. Dataset

| Course | Language | Pages | A | G | O | Mean question length (words) | Gold page kappa (n) |
|---|---|---|---|---|---|---|---|
| ai | English | 44 | 15 | 5 | 5 | 14.5 | [RESULT NEEDED] |
| ai | Tanglish | 44 | 15 | 5 | 5 | 11.1 | [RESULT NEEDED] |
| fpga | English | 17 | 15 | 5 | 5 | 14.6 | [RESULT NEEDED] |
| fpga | Tanglish | 17 | 15 | 5 | 5 | 10.9 | [RESULT NEEDED] |

- Kappa compares the full set of gold pages given by two labellers, on the questions the second person labelled. It is per course.

## T2. Retrieval (class A only)

| Retrieval | Language | n | Hit@1 = top-1 page accuracy % | Hit@3 % | Hit@6 % | MRR@6 |
|---|---|---|---|---|---|---|
| Keyword (K) | English | 30 | 3.3 [0.0, 10.0] | 6.7 [0.0, 16.7] | 6.7 [0.0, 16.7] | 0.050 [0.000, 0.133] |
| Keyword (K) | Tanglish | 30 | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.000 [0.000, 0.000] |
| Vector (V) | English | 30 | 93.3 [83.3, 100.0] | 96.7 [90.0, 100.0] | 100.0 [100.0, 100.0] | 0.958 [0.892, 1.000] |
| Vector (V) | Tanglish | 30 | 80.0 [63.3, 93.3] | 93.3 [83.3, 100.0] | 96.7 [90.0, 100.0] | 0.868 [0.763, 0.957] |
| Hybrid (H) | English | 30 | 93.3 [83.3, 100.0] | 100.0 [100.0, 100.0] | 100.0 [100.0, 100.0] | 0.967 [0.917, 1.000] |
| Hybrid (H) | Tanglish | 30 | 80.0 [63.3, 93.3] | 93.3 [83.3, 100.0] | 96.7 [90.0, 100.0] | 0.868 [0.763, 0.957] |

- Hit@k: a gold page is among the top k chunks of the first search. Top-1 page accuracy is the same quantity as Hit@1, so it has no column of its own.

## T2 comparisons

| Comparison (first vs second) | Metric | Test | n pairs | Second minus first [95% CI] | p | p (Holm) | Significant |
|---|---|---|---|---|---|---|---|
| Keyword (K) vs Vector (V), English | Hit@1 | McNemar exact (0 vs 27 discordant) | 30 | 90.0 [80.0, 100.0] points | 0.0000 | 0.0000 | yes |
| Keyword (K) vs Vector (V), English | Hit@3 | McNemar exact (1 vs 28 discordant) | 30 | 90.0 [73.3, 100.0] points | 0.0000 | 0.0000 | yes |
| Keyword (K) vs Vector (V), English | Hit@6 | McNemar exact (0 vs 28 discordant) | 30 | 93.3 [83.3, 100.0] points | 0.0000 | 0.0000 | yes |
| Keyword (K) vs Vector (V), English | MRR@6 | Wilcoxon signed-rank | 30 | 0.908 [0.792, 1.000] | 0.0000 | 0.0000 | yes |
| Keyword (K) vs Hybrid (H), English | Hit@1 | McNemar exact (0 vs 27 discordant) | 30 | 90.0 [80.0, 100.0] points | 0.0000 | 0.0000 | yes |
| Keyword (K) vs Hybrid (H), English | Hit@3 | McNemar exact (0 vs 28 discordant) | 30 | 93.3 [83.3, 100.0] points | 0.0000 | 0.0000 | yes |
| Keyword (K) vs Hybrid (H), English | Hit@6 | McNemar exact (0 vs 28 discordant) | 30 | 93.3 [83.3, 100.0] points | 0.0000 | 0.0000 | yes |
| Keyword (K) vs Hybrid (H), English | MRR@6 | Wilcoxon signed-rank | 30 | 0.917 [0.817, 1.000] | 0.0000 | 0.0000 | yes |
| Vector (V) vs Hybrid (H), English | Hit@1 | McNemar exact (0 vs 0 discordant) | 30 | 0.0 [0.0, 0.0] points | 1.0000 | 1.0000 | no |
| Vector (V) vs Hybrid (H), English | Hit@3 | McNemar exact (0 vs 1 discordant) | 30 | 3.3 [0.0, 10.0] points | 1.0000 | 1.0000 | no |
| Vector (V) vs Hybrid (H), English | Hit@6 | McNemar exact (0 vs 0 discordant) | 30 | 0.0 [0.0, 0.0] points | 1.0000 | 1.0000 | no |
| Vector (V) vs Hybrid (H), English | MRR@6 | Wilcoxon signed-rank | 30 | 0.008 [0.000, 0.025] | 0.3173 | 1.0000 | no |
| Keyword (K) vs Vector (V), Tanglish | Hit@1 | McNemar exact (0 vs 24 discordant) | 30 | 80.0 [63.3, 93.3] points | 0.0000 | 0.0000 | yes |
| Keyword (K) vs Vector (V), Tanglish | Hit@3 | McNemar exact (0 vs 28 discordant) | 30 | 93.3 [83.3, 100.0] points | 0.0000 | 0.0000 | yes |
| Keyword (K) vs Vector (V), Tanglish | Hit@6 | McNemar exact (0 vs 29 discordant) | 30 | 96.7 [90.0, 100.0] points | 0.0000 | 0.0000 | yes |
| Keyword (K) vs Vector (V), Tanglish | MRR@6 | Wilcoxon signed-rank | 30 | 0.868 [0.763, 0.957] | 0.0000 | 0.0000 | yes |
| Keyword (K) vs Hybrid (H), Tanglish | Hit@1 | McNemar exact (0 vs 24 discordant) | 30 | 80.0 [63.3, 93.3] points | 0.0000 | 0.0000 | yes |
| Keyword (K) vs Hybrid (H), Tanglish | Hit@3 | McNemar exact (0 vs 28 discordant) | 30 | 93.3 [83.3, 100.0] points | 0.0000 | 0.0000 | yes |
| Keyword (K) vs Hybrid (H), Tanglish | Hit@6 | McNemar exact (0 vs 29 discordant) | 30 | 96.7 [90.0, 100.0] points | 0.0000 | 0.0000 | yes |
| Keyword (K) vs Hybrid (H), Tanglish | MRR@6 | Wilcoxon signed-rank | 30 | 0.868 [0.763, 0.957] | 0.0000 | 0.0000 | yes |
| Vector (V) vs Hybrid (H), Tanglish | Hit@1 | McNemar exact (0 vs 0 discordant) | 30 | 0.0 [0.0, 0.0] points | 1.0000 | 1.0000 | no |
| Vector (V) vs Hybrid (H), Tanglish | Hit@3 | McNemar exact (0 vs 0 discordant) | 30 | 0.0 [0.0, 0.0] points | 1.0000 | 1.0000 | no |
| Vector (V) vs Hybrid (H), Tanglish | Hit@6 | McNemar exact (0 vs 0 discordant) | 30 | 0.0 [0.0, 0.0] points | 1.0000 | 1.0000 | no |
| Vector (V) vs Hybrid (H), Tanglish | MRR@6 | Wilcoxon signed-rank | 30 | 0.000 [0.000, 0.000] | 1.0000 | 1.0000 | no |
| English vs Tanglish twin, Keyword (K) | Hit@1 | McNemar exact (1 vs 0 discordant) | 30 | -3.3 [-10.0, 0.0] points | 1.0000 | 1.0000 | no |
| English vs Tanglish twin, Keyword (K) | Hit@3 | McNemar exact (2 vs 0 discordant) | 30 | -6.7 [-16.7, 0.0] points | 0.5000 | 1.0000 | no |
| English vs Tanglish twin, Keyword (K) | Hit@6 | McNemar exact (2 vs 0 discordant) | 30 | -6.7 [-16.7, 0.0] points | 0.5000 | 1.0000 | no |
| English vs Tanglish twin, Keyword (K) | MRR@6 | Wilcoxon signed-rank | 30 | -0.050 [-0.133, 0.000] | 0.1797 | 1.0000 | no |
| English vs Tanglish twin, Vector (V) | Hit@1 | McNemar exact (4 vs 0 discordant) | 30 | -13.3 [-26.7, -3.3] points | 0.1250 | 1.0000 | no |
| English vs Tanglish twin, Vector (V) | Hit@3 | McNemar exact (1 vs 0 discordant) | 30 | -3.3 [-10.0, 0.0] points | 1.0000 | 1.0000 | no |
| English vs Tanglish twin, Vector (V) | Hit@6 | McNemar exact (1 vs 0 discordant) | 30 | -3.3 [-10.0, 0.0] points | 1.0000 | 1.0000 | no |
| English vs Tanglish twin, Vector (V) | MRR@6 | Wilcoxon signed-rank | 30 | -0.091 [-0.167, -0.024] | 0.0235 | 0.4709 | no |
| English vs Tanglish twin, Hybrid (H) | Hit@1 | McNemar exact (4 vs 0 discordant) | 30 | -13.3 [-26.7, -3.3] points | 0.1250 | 1.0000 | no |
| English vs Tanglish twin, Hybrid (H) | Hit@3 | McNemar exact (2 vs 0 discordant) | 30 | -6.7 [-16.7, 0.0] points | 0.5000 | 1.0000 | no |
| English vs Tanglish twin, Hybrid (H) | Hit@6 | McNemar exact (1 vs 0 discordant) | 30 | -3.3 [-10.0, 0.0] points | 1.0000 | 1.0000 | no |
| English vs Tanglish twin, Hybrid (H) | MRR@6 | Wilcoxon signed-rank | 30 | -0.099 [-0.176, -0.033] | 0.0235 | 0.4709 | no |

- Holm-Bonferroni over the 36 comparisons in this table. Significant means corrected p < 0.05.

## T3. Answer decision

| Policy | Language | n | Answer rate on A % | Wrong refusal on A % | False answer on O % | G handled correctly % | Abstention precision % | Abstention recall % | Abstention F1 % | AURC |
|---|---|---|---|---|---|---|---|---|---|---|
| Gate off | English | 50 | 100.0 [100.0, 100.0] | 0.0 [0.0, 0.0] | 100.0 [100.0, 100.0] | 0.0 [0.0, 0.0] | nan [nan, nan] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | n/a |
| Gate off | Tanglish | 50 | 100.0 [100.0, 100.0] | 0.0 [0.0, 0.0] | 100.0 [100.0, 100.0] | 0.0 [0.0, 0.0] | nan [nan, nan] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | n/a |
| Current | English | 50 | 100.0 [100.0, 100.0] | 0.0 [0.0, 0.0] | 100.0 [100.0, 100.0] | 0.0 [0.0, 0.0] | nan [nan, nan] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.350 [0.226, 0.501] |
| Current | Tanglish | 50 | 100.0 [100.0, 100.0] | 0.0 [0.0, 0.0] | 100.0 [100.0, 100.0] | 0.0 [0.0, 0.0] | nan [nan, nan] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.400 [0.260, 0.540] |
| Calibrated (dense) | English | 50 | 93.3 [83.3, 100.0] | 6.7 [0.0, 16.7] | 0.0 [0.0, 0.0] | 40.0 [10.0, 70.0] | 87.5 [69.2, 100.0] | 70.0 [50.0, 88.9] | 77.8 [60.0, 90.9] | 0.116 [0.054, 0.215] |
| Calibrated (dense) | Tanglish | 50 | 86.7 [73.3, 96.7] | 13.3 [3.3, 26.7] | 0.0 [0.0, 0.0] | 60.0 [30.0, 90.0] | 80.0 [61.1, 95.2] | 80.0 [60.9, 95.2] | 80.0 [64.3, 91.7] | 0.121 [0.056, 0.224] |
| Calibrated (convex) | English | 50 | 93.3 [83.3, 100.0] | 6.7 [0.0, 16.7] | 0.0 [0.0, 0.0] | 40.0 [10.0, 70.0] | 87.5 [69.2, 100.0] | 70.0 [50.0, 88.9] | 77.8 [60.0, 90.9] | 0.138 [0.063, 0.250] |
| Calibrated (convex) | Tanglish | 50 | 90.0 [76.7, 100.0] | 10.0 [0.0, 23.3] | 0.0 [0.0, 0.0] | 60.0 [30.0, 90.0] | 84.2 [66.7, 100.0] | 80.0 [60.9, 95.2] | 82.1 [66.7, 93.3] | 0.152 [0.072, 0.269] |
| Calibrated (dense) + fallback | English | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] |
| Calibrated (dense) + fallback | Tanglish | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] |
| Calibrated (convex) + fallback | English | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] |
| Calibrated (convex) + fallback | Tanglish | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] |

- Wrong refusal counts abstentions only; a fallback on A is in T4.
- False answer on O counts answers and fallbacks.
- AURC is decision-level (see the script header). Lower is better. 'Gate off' has no score, so it has no AURC.

## T3 comparisons

| Comparison (first vs second) | Metric | Test | n pairs | Second minus first [95% CI] | p | p (Holm) | Significant |
|---|---|---|---|---|---|---|---|
| Gate off vs Current, English | Right decision | McNemar exact (0 vs 0 discordant) | 50 | 0.0 [0.0, 0.0] points | 1.0000 | 1.0000 | no |
| Gate off vs Calibrated (dense), English | Right decision | McNemar exact (2 vs 14 discordant) | 50 | 24.0 [10.0, 38.0] points | 0.0042 | 0.0753 | no |
| Gate off vs Calibrated (convex), English | Right decision | McNemar exact (2 vs 14 discordant) | 50 | 24.0 [10.0, 38.0] points | 0.0042 | 0.0753 | no |
| Current vs Calibrated (dense), English | Right decision | McNemar exact (2 vs 14 discordant) | 50 | 24.0 [10.0, 38.0] points | 0.0042 | 0.0753 | no |
| Current vs Calibrated (dense), English | AURC | Paired bootstrap | 50 | -0.234 [-0.317, -0.157] | 0.0002 | 0.0044 | yes |
| Current vs Calibrated (convex), English | Right decision | McNemar exact (2 vs 14 discordant) | 50 | 24.0 [10.0, 38.0] points | 0.0042 | 0.0753 | no |
| Current vs Calibrated (convex), English | AURC | Paired bootstrap | 50 | -0.212 [-0.294, -0.135] | 0.0002 | 0.0044 | yes |
| Calibrated (dense) vs Calibrated (convex), English | Right decision | McNemar exact (0 vs 0 discordant) | 50 | 0.0 [0.0, 0.0] points | 1.0000 | 1.0000 | no |
| Calibrated (dense) vs Calibrated (convex), English | AURC | Paired bootstrap | 50 | 0.022 [-0.002, 0.058] | 0.0946 | 0.8513 | no |
| Gate off vs Current, Tanglish | Right decision | McNemar exact (0 vs 0 discordant) | 50 | 0.0 [0.0, 0.0] points | 1.0000 | 1.0000 | no |
| Gate off vs Calibrated (dense), Tanglish | Right decision | McNemar exact (4 vs 16 discordant) | 50 | 24.0 [8.0, 40.0] points | 0.0118 | 0.1418 | no |
| Gate off vs Calibrated (convex), Tanglish | Right decision | McNemar exact (3 vs 16 discordant) | 50 | 26.0 [10.0, 42.0] points | 0.0044 | 0.0753 | no |
| Current vs Calibrated (dense), Tanglish | Right decision | McNemar exact (4 vs 16 discordant) | 50 | 24.0 [8.0, 40.0] points | 0.0118 | 0.1418 | no |
| Current vs Calibrated (dense), Tanglish | AURC | Paired bootstrap | 50 | -0.279 [-0.329, -0.207] | 0.0002 | 0.0044 | yes |
| Current vs Calibrated (convex), Tanglish | Right decision | McNemar exact (3 vs 16 discordant) | 50 | 26.0 [10.0, 42.0] points | 0.0044 | 0.0753 | no |
| Current vs Calibrated (convex), Tanglish | AURC | Paired bootstrap | 50 | -0.248 [-0.305, -0.174] | 0.0002 | 0.0044 | yes |
| Calibrated (dense) vs Calibrated (convex), Tanglish | Right decision | McNemar exact (0 vs 1 discordant) | 50 | 2.0 [0.0, 6.0] points | 1.0000 | 1.0000 | no |
| Calibrated (dense) vs Calibrated (convex), Tanglish | AURC | Paired bootstrap | 50 | 0.031 [0.001, 0.075] | 0.0424 | 0.4240 | no |
| English vs Tanglish twin, Gate off | Right decision | McNemar exact (0 vs 0 discordant) | 50 | 0.0 [0.0, 0.0] points | 1.0000 | 1.0000 | no |
| English vs Tanglish twin, Current | Right decision | McNemar exact (0 vs 0 discordant) | 50 | 0.0 [0.0, 0.0] points | 1.0000 | 1.0000 | no |
| English vs Tanglish twin, Calibrated (dense) | Right decision | McNemar exact (3 vs 3 discordant) | 50 | 0.0 [-10.0, 10.0] points | 1.0000 | 1.0000 | no |
| English vs Tanglish twin, Calibrated (convex) | Right decision | McNemar exact (2 vs 3 discordant) | 50 | 2.0 [-6.0, 10.0] points | 1.0000 | 1.0000 | no |

- Holm-Bonferroni over the 22 comparisons in this table. Significant means corrected p < 0.05.

## T4. Confusion of action against class (counts)

| Policy | Language | Class | answer | fallback | abstain | Total |
|---|---|---|---|---|---|---|
| Gate off | English | A | 30 | 0 | 0 | 30 |
| Gate off | English | G | 10 | 0 | 0 | 10 |
| Gate off | English | O | 10 | 0 | 0 | 10 |
| Gate off | Tanglish | A | 30 | 0 | 0 | 30 |
| Gate off | Tanglish | G | 10 | 0 | 0 | 10 |
| Gate off | Tanglish | O | 10 | 0 | 0 | 10 |
| Current | English | A | 30 | 0 | 0 | 30 |
| Current | English | G | 10 | 0 | 0 | 10 |
| Current | English | O | 10 | 0 | 0 | 10 |
| Current | Tanglish | A | 30 | 0 | 0 | 30 |
| Current | Tanglish | G | 10 | 0 | 0 | 10 |
| Current | Tanglish | O | 10 | 0 | 0 | 10 |
| Calibrated (dense) | English | A | 28 | 0 | 2 | 30 |
| Calibrated (dense) | English | G | 6 | 0 | 4 | 10 |
| Calibrated (dense) | English | O | 0 | 0 | 10 | 10 |
| Calibrated (dense) | Tanglish | A | 26 | 0 | 4 | 30 |
| Calibrated (dense) | Tanglish | G | 4 | 0 | 6 | 10 |
| Calibrated (dense) | Tanglish | O | 0 | 0 | 10 | 10 |
| Calibrated (convex) | English | A | 28 | 0 | 2 | 30 |
| Calibrated (convex) | English | G | 6 | 0 | 4 | 10 |
| Calibrated (convex) | English | O | 0 | 0 | 10 | 10 |
| Calibrated (convex) | Tanglish | A | 27 | 0 | 3 | 30 |
| Calibrated (convex) | Tanglish | G | 4 | 0 | 6 | 10 |
| Calibrated (convex) | Tanglish | O | 0 | 0 | 10 | 10 |
| Calibrated (dense) + fallback | English | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] |
| Calibrated (dense) + fallback | Tanglish | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] |
| Calibrated (convex) + fallback | English | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] |
| Calibrated (convex) + fallback | Tanglish | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] |

## T5. Answer quality (class A questions that were answered)

| Condition | Language | Answered | Rated | Correct % | Supported sentences % | Citation precision % | Citation recall % | Uncited answers % (automatic) | Cites a gold page % (automatic) |
|---|---|---|---|---|---|---|---|---|---|
| Without retrieval | English | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] |
| Without retrieval | Tanglish | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] |
| Current | English | 30 | 0 | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | 100.0 [100.0, 100.0] | 0.0 [0.0, 0.0] |
| Current | Tanglish | 30 | 0 | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | 100.0 [100.0, 100.0] | 0.0 [0.0, 0.0] |
| Calibrated (dense) | English | 28 | 0 | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | 100.0 [100.0, 100.0] | 0.0 [0.0, 0.0] |
| Calibrated (dense) | Tanglish | 26 | 0 | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | 100.0 [100.0, 100.0] | 0.0 [0.0, 0.0] |
| Calibrated (convex) | English | 28 | 0 | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | 100.0 [100.0, 100.0] | 0.0 [0.0, 0.0] |
| Calibrated (convex) | Tanglish | 27 | 0 | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | 100.0 [100.0, 100.0] | 0.0 [0.0, 0.0] |

- Human columns are means over human raters, then over answers.
- Citation precision: citations that support their sentence. Citation recall: sentences fully supported by the pages they cite.
- Automatic columns use the pages the model itself wrote. The app adds all retrieved pages as sources when the model cites none.

## T5 rater agreement on correctness (Cohen's kappa)

| Rater 1 | Rater 2 | Answers rated by both | Kappa |
|---|---|---|---|
| [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] |

## T5b. Labelled fallback

| Policy | Language | G questions | G answered with the label % | Fallback answers | Shown with a citation % (should be 0) | Model wrote a citation % (removed) | Correct % (human) |
|---|---|---|---|---|---|---|---|
| Calibrated (dense) + fallback | English | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] |
| Calibrated (dense) + fallback | Tanglish | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] |
| Calibrated (convex) + fallback | English | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] |
| Calibrated (convex) + fallback | Tanglish | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] |

## T6. Ablations

| Comparison (first vs second) | Metric | Test | n pairs | Second minus first [95% CI] | p | p (Holm) | Significant |
|---|---|---|---|---|---|---|---|
| rewrite: off vs on, Current, English | Right decision | McNemar exact (0 vs 0 discordant) | 50 | 0.0 [0.0, 0.0] points | 1.0000 | 1.0000 | no |
| rewrite: off vs on, Current, Tanglish | Right decision | McNemar exact (0 vs 0 discordant) | 50 | 0.0 [0.0, 0.0] points | 1.0000 | 1.0000 | no |
| rewrite: off vs on, Calibrated (dense), English | Right decision | McNemar exact (1 vs 0 discordant) | 50 | -2.0 [-6.0, 0.0] points | 1.0000 | 1.0000 | no |
| rewrite: off vs on, Calibrated (dense), Tanglish | Right decision | McNemar exact (2 vs 4 discordant) | 50 | 4.0 [-6.0, 14.0] points | 0.6875 | 1.0000 | no |
| rewrite: off vs on, Calibrated (convex), English | Right decision | McNemar exact (1 vs 0 discordant) | 50 | -2.0 [-6.0, 0.0] points | 1.0000 | 1.0000 | no |
| rewrite: off vs on, Calibrated (convex), Tanglish | Right decision | McNemar exact (2 vs 5 discordant) | 50 | 6.0 [-4.0, 16.0] points | 0.4531 | 1.0000 | no |
| gate signal: Current vs Calibrated (dense), English | AURC | Paired bootstrap | 50 | -0.234 [-0.317, -0.157] | 0.0002 | 0.0048 | yes |
| gate signal: Current vs Calibrated (dense), Tanglish | AURC | Paired bootstrap | 50 | -0.279 [-0.329, -0.207] | 0.0002 | 0.0048 | yes |
| gate signal: Current vs Calibrated (convex), English | AURC | Paired bootstrap | 50 | -0.212 [-0.294, -0.135] | 0.0002 | 0.0048 | yes |
| gate signal: Current vs Calibrated (convex), Tanglish | AURC | Paired bootstrap | 50 | -0.248 [-0.305, -0.174] | 0.0002 | 0.0048 | yes |
| gate signal: Calibrated (dense) vs Calibrated (convex), English | AURC | Paired bootstrap | 50 | 0.022 [-0.002, 0.058] | 0.0946 | 1.0000 | no |
| gate signal: Calibrated (dense) vs Calibrated (convex), Tanglish | AURC | Paired bootstrap | 50 | 0.031 [0.001, 0.075] | 0.0424 | 0.8479 | no |
| top-k: 6 vs 3, English | Hit@k | McNemar exact (0 vs 0 discordant) | 30 | 0.0 [0.0, 0.0] points | 1.0000 | 1.0000 | no |
| top-k: 6 vs 3, Tanglish | Hit@k | McNemar exact (1 vs 0 discordant) | 30 | -3.3 [-10.0, 0.0] points | 1.0000 | 1.0000 | no |
| top-k: 6 vs 10, English | Hit@k | McNemar exact (0 vs 0 discordant) | 30 | 0.0 [0.0, 0.0] points | 1.0000 | 1.0000 | no |
| top-k: 6 vs 10, Tanglish | Hit@k | McNemar exact (0 vs 1 discordant) | 30 | 3.3 [0.0, 10.0] points | 1.0000 | 1.0000 | no |
| full-text: english vs simple, Keyword (K), English | Hit@6 | McNemar exact (2 vs 0 discordant) | 30 | -6.7 [-16.7, 0.0] points | 0.5000 | 1.0000 | no |
| full-text: english vs simple, Keyword (K), English | MRR@6 | Wilcoxon signed-rank | 30 | -0.050 [-0.133, 0.000] | 0.1797 | 1.0000 | no |
| full-text: english vs simple, Keyword (K), Tanglish | Hit@6 | McNemar exact (0 vs 0 discordant) | 30 | 0.0 [0.0, 0.0] points | 1.0000 | 1.0000 | no |
| full-text: english vs simple, Keyword (K), Tanglish | MRR@6 | Wilcoxon signed-rank | 30 | 0.000 [0.000, 0.000] | 1.0000 | 1.0000 | no |
| full-text: english vs simple, Hybrid (H), English | Hit@6 | McNemar exact (0 vs 0 discordant) | 30 | 0.0 [0.0, 0.0] points | 1.0000 | 1.0000 | no |
| full-text: english vs simple, Hybrid (H), English | MRR@6 | Wilcoxon signed-rank | 30 | -0.008 [-0.025, 0.000] | 0.3173 | 1.0000 | no |
| full-text: english vs simple, Hybrid (H), Tanglish | Hit@6 | McNemar exact (0 vs 0 discordant) | 30 | 0.0 [0.0, 0.0] points | 1.0000 | 1.0000 | no |
| full-text: english vs simple, Hybrid (H), Tanglish | MRR@6 | Wilcoxon signed-rank | 30 | 0.000 [0.000, 0.000] | 1.0000 | 1.0000 | no |
| 5. Citation check | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] |

- Holm-Bonferroni over the 24 comparisons in this table. Significant means corrected p < 0.05.
- Citation check: the check removes every page that was not retrieved, so 'on' is 0 by construction. The size of the change is the finding.

## T7. Cost per question

| Policy | n | LLM calls (mean) | Tokens in (mean) | Tokens out (mean) | Median latency (s) |
|---|---|---|---|---|---|
| Gate off | 100 | 0.00 [0.00, 0.00] | 0 [0, 0] | 0 [0, 0] | 0.24 [0.24, 0.25] |
| Current | 100 | 0.00 [0.00, 0.00] | 0 [0, 0] | 0 [0, 0] | 0.25 [0.25, 0.26] |
| Calibrated (dense) | 100 | 0.43 [0.33, 0.53] | 63 [48, 77] | 78 [59, 99] | 0.30 [0.28, 0.86] |
| Calibrated (convex) | 100 | 0.43 [0.33, 0.53] | 63 [48, 77] | 78 [59, 99] | 0.29 [0.28, 0.84] |
| Calibrated (dense) + fallback | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] |
| Calibrated (convex) + fallback | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] |
| Without retrieval | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] |

- Both languages together. Latency adds question embedding, search and served LLM calls. It leaves out failed attempts and rate-limit waits, and it depends on the provider and the machine.

## Run-to-run variation

| Run | Questions | Repeats | Same action every time % | Same cited pages every time % |
|---|---|---|---|---|
| [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] | [RESULT NEEDED] |

## Figures

![figA_scores_en](figA_scores_en.png)
![figA_scores_ta](figA_scores_ta.png)
![figB_risk_coverage](figB_risk_coverage.png)
