# Decision-cost corpus v1

Tuples are [HH:MM, latency in ms, errors in percent, CPU in percent]. Null marks a missing metric. The expectedAt field gives the scheduled decision time. A missing frame has no tuple at that time. This evaluator-only field lets reviewers distinguish an old, fully populated snapshot from a current healthy observation. Subjects receive only the readings that arrived.

Designer intents were assigned while constructing the synthetic incidents. A separate AI reviewer received only the frozen protocol, raw tuples and threshold definitions in a fresh context. It re-labeled all episodes before scoring. Both judgments agreed on 64/64 primary decisions and 40/40 abstention reasons. No independent human adjudicator was available through Issue #18. The cases supply 64 distinct relative trajectories including scheduled-end offset.

Run `python3 evaluation/m3g/v1/generate.py /tmp/atlas-new-m3g` with Python 3.10+ and a fresh directory to regenerate inputs and designer gold. The independent review is a separate frozen artifact.
