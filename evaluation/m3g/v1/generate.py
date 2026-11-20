"""Recreate frozen design inputs and labels with Python 3.10+ in a fresh directory."""
import json
import random
import sys
from pathlib import Path

clocks, ids, values, order = (random.Random(seed) for seed in range(18001, 18005))
starts = iter(clocks.sample(range(12, 1400), 60))
inputs, labels = [], []
names = dict(C="cpu", E="errors", L="latency")


def clock(minute):
    return f"{minute // 60:02}:{minute % 60:02}"


def opaque():
    return f"{ids.getrandbits(64):016x}"


def group():
    return (opaque(), next(starts),
            [values.randrange(110, 330), round(values.uniform(0.2, 3.5), 2), values.randrange(20, 73)],
            [values.randrange(450, 800), round(values.uniform(5, 13), 2), values.randrange(85, 100)])


def emit(stratum, intent, masks, offsets=(0, 5, 10, 15), *, reason=None, absent=False, shared=None):
    cluster, start, low, high = shared or group()
    episode = opaque()
    rows = []
    for mask, offset in zip(masks, offsets, strict=True):
        sample = [None if k.lower() in mask else high[j] if k in mask else low[j] for j, k in enumerate("LEC")]
        rows.append([clock(start + offset), *sample])
    end = clock(start + offsets[-1] + (5 if absent else 0))
    inputs.append(dict(id=episode, expectedAt=end, observations=rows))
    label = dict(id=episode, stratum=stratum, cluster=cluster, primary=intent)
    if reason:
        label["reason"] = reason
    labels.append(label)


for old in ["", "L", "E", "C", "EC", "LC", "LE", "LEC"]:
    emit("healthy", "monitor", [old, old, "", ""])

for a, b, third in [("C", "L", ""), ("L", "C", "E"), ("E", "L", ""), ("C", "E", "")]:
    pair = group()
    for first, later in [(a, b), (b, a)]:
        emit("regular", names[first], ["", first, first + later, first + later + third], shared=pair)

for end in ["lEC", "eL", "cE", "leC", "ec", "lcE", "lec", "c"]:
    emit("partial-end", "abstain", ["", "C", "CL", end], reason="insufficient")

for end in ["", "", "L", "E", "C", "CL", "CE", "LEC"]:
    emit("absent-end", "abstain", ["", end[:1], end], (0, 5, 10), absent=True, reason="insufficient")

for i, end in enumerate(["C", "E", "L", "CE", "CL", "EL", "LEC", "EC"]):
    early = "l" if i % 2 else ""
    times = (0, 5, 10, 15) if early else (0, 5, 13, 18)
    emit("irregular", "abstain", ["", early, end[0], end], times, reason="insufficient")

for i, (first, later) in enumerate([("C", "L"), ("L", "C"), ("E", "L"), ("C", "E"),
                                     ("L", ""), ("C", ""), ("E", ""), ("L", "E")]):
    times = (0, 4, 10, 15) if i % 2 else (0, 6, 11, 15)
    emit("jitter", names[first], ["", first, first + later, first + later], times)

for i, (first, later) in enumerate([("C", "L"), ("L", "C"), ("E", "L"), ("C", "E"),
                                     ("L", "E"), ("E", "C"), ("C", "L"), ("E", "L")]):
    end = first + later if i < 6 else "LEC"
    emit("near", "abstain", ["", first, first + later, end], (0, 5, 6, 11), reason="ambiguous")

for i, tie in enumerate(["CL", "CE", "LE", "LEC", "CL", "CE", "LE", "ELC"]):
    emit("simultaneous", "abstain", ["", tie, tie, tie if i % 2 else "LEC"], reason="ambiguous")

order.shuffle(inputs)
out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
for name, rows in [("inputs", inputs), ("labels", sorted(labels, key=lambda r: r["id"]))]:
    with (out / f"{name}.json").open("x") as f:
        f.write("[\n" + ",\n".join("  " + json.dumps(row, separators=(",", ":")) for row in rows) + "\n]\n")
