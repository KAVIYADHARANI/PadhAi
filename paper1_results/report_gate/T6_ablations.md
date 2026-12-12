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
