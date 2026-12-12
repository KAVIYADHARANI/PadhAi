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
