"""Reproduce the v1 synthetic inputs and designer labels in a new output directory."""
import json
import random
import sys
from pathlib import Path

clocks = random.Random(16001)
identifiers = random.Random(16002)
order = random.Random(16003)
values = random.Random(16004)
# Random assignment without replacement across singleton and paired clusters.
starts = iter(clocks.sample(range(5, 1410), 40))
inputs, labels = [], []


def opaque():
    return f"{identifiers.getrandbits(64):016x}"


def group():
    return opaque(), next(starts)


def levels():
    return ([values.randint(121, 359), values.choice([0.6, 1.5, 3.2]), values.randint(28, 74)],
            [values.randint(450, 790), values.choice([5.0, 5.8, 7.1, 10.3]), values.randint(85, 99)])


def emit(masks, primary, stratum, grouping, readings, offsets=(0, 5, 10, 15)):
    cluster, start = grouping
    eid = opaque()
    low, high = readings
    observations = []
    for mask, offset in zip(masks, offsets, strict=True):
        h, m = divmod(start + offset, 60)
        row = [None if k.lower() in mask else high[i] if k in mask else low[i] for i, k in enumerate("LEC")]
        observations.append([f"{h:02}:{m:02}", *row])
    inputs.append(dict(id=eid, observations=observations))
    labels.append(dict(id=eid, primary=primary, stratum=stratum, cluster=cluster))


names = dict(C="cpu", L="latency", E="errors")
for prior in ["", "C", "L", "E", "CE", "EL", "CL", "CLE"]:
    emit([prior, prior, "", ""], "monitor", "healthy", group(), levels())
for i, k in enumerate("CLECLECL"):
    readings = levels() if i % 2 else ([231, 1.1, 62], [450, 5, 85])
    emit([k, "", k if i % 2 else "", k], names[k], "single", group(), readings)

for i, (a, b, third) in enumerate([("C", "L", ""), ("L", "C", "E"), ("C", "L", ""),
                                    ("L", "C", ""), ("E", "C", ""), ("C", "E", "L"),
                                    ("E", "L", ""), ("L", "E", "C")]):
    grouping, readings = group(), levels()
    for first, later in [(a, b), (b, a)]:
        early = [first, first] if i % 2 else ["", first]
        emit([*early, first + later, first + later + third], names[first], "multi", grouping, readings)

for i, tie in enumerate(["CL", "CE", "LE", "CLE", "EC", "LC", "EL", "CLE"]):
    # Some ties persist from the left boundary or remain earliest after a third breach.
    end = "CLE" if i % 3 == 1 else tie
    emit([tie if i % 2 else "", tie, tie, end], "abstain", "ambiguous", group(), levels())

for i, end in enumerate(["C", "E", "L", "C", "CL", "CE", "EL", "CEL"]):
    masks = ["", "l" if i % 2 else "", end[0], end]
    offsets = (0, 5, 10, 15) if i % 2 else (0, 5, 15, 20)
    emit(masks, "abstain", "insufficient", group(), levels(), offsets)

order.shuffle(inputs)
out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
for name, rows in [("inputs", inputs), ("labels", sorted(labels, key=lambda r: r["id"]))]:
    with (out / f"{name}.json").open("x") as f:
        f.write("[\n" + ",\n".join("  " + json.dumps(r, separators=(",", ":")) for r in rows) + "\n]\n")
