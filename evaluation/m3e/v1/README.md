# History study v1

Protocol commit `196f71e` precedes corpus construction. The raw tuples are synthetic local clock, latency (ms), errors (%) and CPU (%), in chronological order. The decoder retains the last four frames and supplies the canonical synthetic source, observation IDs, inclusive thresholds and units. Null means unavailable. Historical IDs resolve within the episode. Only the evaluation loader sees episode identifiers and labels.

Author labels were assigned from the intended timelines before implementing the selector. A second AI reviewer in a fresh context independently re-labeled the shuffled raw inputs using only the frozen protocol, column definitions and thresholds. It received no author labels, selector code or arm outputs. Agreement was 36/36 on primary and 12/12 on abstention reason. The blind classifications are retained alongside the author manifest. This is an independent computational review. Human adjudication and real incident outcomes remain unmeasured.
