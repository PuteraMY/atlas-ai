# Synthetic holdout v1

Each input has an opaque episode ID and zero or more observations in chronological order. Tuples contain local replay time, latency (ms), error rate (%), CPU (%) and requests (count). A JSON null denotes a missing measurement. All values were authored for this benchmark. The six matched pairs share terminal telemetry but differ in which metric crossed first. The four shipped demo scenarios remain the development set.

The separate label manifest records the preregistered primary investigation, stratum and bootstrap cluster. Only the evaluator and its integrity tests join the files by episode ID. The policy input contains neither file's metadata. Preserve both files byte-for-byte for v1 comparisons.
