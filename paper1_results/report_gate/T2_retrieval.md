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
