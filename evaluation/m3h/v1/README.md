# Synthetic freshness holdout v1

Protocol 56a26f4 preceded case construction. The immutable input contains 72 same-day synthetic episodes. Tuples contain observation time, latency in ms, error percentage and CPU percentage. Null denotes an absent reading. Only the evaluator joins opaque episode IDs to strata, clusters and labels. The seeds and strata are specified in the protocol; replay reads the frozen bytes directly.

Independent human thresholds were requested before freezing. No independent reviewer responded by freeze. The thresholds are provisional. A separate blind AI review received only the protocol, tuple schema and raw inputs. The review agreed with the designer on 72/72 primary intents, 72/72 freshness states and 72/72 latest-slot missingness indicators. There were no disagreements to resolve. Neither source represents human adjudication. [Review request](https://github.com/PuteraMY/atlas-ai/issues/20#issuecomment-7044100796)
