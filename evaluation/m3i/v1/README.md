# Synthetic source-clock holdout v1

The protocol (605449a) preceded case construction. Replay the frozen JSON files directly. Each episode has an explicit decision clock, three latest expected slots and a shuffled packet list. Pair IDs, strata, intent, and degraded/missing end labels live in a separate manifest. Only the grader sees them. The fixed replay source budgets are in the protocol.

The designer's labels agreed with a blind second AI reading on 72/72 intents, 72/72 degraded-end flags and 72/72 missing/stale/null flags. The reviewer saw only raw packets, schedules and the rubric. There were no disagreements. No independent human response was available at freeze. Budgets remain provisional and the study exploratory. [Pre-freeze request for independent review](https://github.com/PuteraMY/atlas-ai/issues/23#issuecomment-7044564075)
