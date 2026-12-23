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
