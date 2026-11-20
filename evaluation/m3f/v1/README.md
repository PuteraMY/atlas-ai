# Synthetic factorial corpus v1

Raw tuples contain replay clock, latency in ms, errors in percent and CPU in percent. A null records missing telemetry. Every episode contains four observations. Each matched pair shares a clock and terminal snapshot. Clock assignments were sampled without replacement across the 40 clusters. Independent PRNG streams generated opaque cluster and episode IDs, row order and incidental metric values. Only the scorer sees the manifests and grouping.

The design labels and a second AI review were frozen before scoring. The blind reviewer received the raw tuples, threshold definitions and preregistration alone. It classified all 48 primary decisions and all 16 abstention reasons in agreement with the designer. No human adjudications were available. No disagreements were discarded. The file hashes are pinned by the loader.

To reproduce inputs and designer labels, run `python3 evaluation/m3f/v1/generate.py /tmp/atlas-factorial-new` with Python 3.10 or later and compare the two JSON files against this directory. Use a fresh output path. The blind review is a separate frozen artifact.
