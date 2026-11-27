"""Reproduce the pre-registered independent synthetic qualification worlds."""
import hashlib
import json
import math
import random
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SEED = 6112701
FAMILIES = [
    "queue-build-up", "retry-cascade", "compute-staircase", "flapping-capacity",
    "traffic-collapse", "elastic-scaling", "demand-cycle", "residual-recovery",
    "incomplete-observations", "synchronous-conflict", "queue-before-compute", "compute-before-failures",
]
LANES = ["latency", "errors", "cpu"]
CHALLENGE = {3, 5, 7, 8}
CUTOFFS = dict(zip(LANES, (450, 5, 85)))


def render(family, phase, start, onset, intensity, perturbations, shifted):
    samples, active, recovery = [], [], []
    for t, (n1, n2, n3, n4) in enumerate(perturbations):
        p = t - onset
        season = math.sin((t + phase) * (0.59 if shifted else 0.44))
        demand = math.sin((t + phase) * .28) ** 2
        latency = 137 + 33 * season + 21 * n1 + (53 if shifted else 0)
        errors = .55 + .33 * demand + .2 * n2 + (.65 if shifted else 0)
        cpu = 33 + 8 * season + 5 * n3 + (12 if shifted else 0)
        requests = (830 + 185 * season + 80 * n4) * (1.45 if shifted else 1)
        amplitude = intensity * (.83 if shifted else 1)
        inc = p >= 0 and family not in (5, 6)
        if family == 7:
            inc = 0 <= p and t <= 13
        ramp = max(0, min(1, (p + 1) / (5 if shifted else 4)))
        if family == 0:
            latency += 525 * amplitude * ramp ** 1.35
            requests += 130 * ramp
        elif family == 1:
            errors += 8.7 * amplitude * ramp ** 2
            latency += 58 * ramp
        elif family == 2:
            cpu += (67 + 5 * (t % 3)) * amplitude * ramp
        elif family == 3 and inc:
            strong = t % 5 in (1, 2, 3)
            cpu = (91 + n3 * 2 if strong else 66 + 6 * n3) + int(shifted)
            latency += (170 if strong else 35) * amplitude
        elif family == 4:
            requests *= 1 - .76 * ramp
            errors += 8.4 * amplitude * ramp ** 1.25
            cpu -= ramp * 8
        elif family == 5:
            busy = max(0, math.sin((t + phase) * .71))
            cpu += busy * (53 if shifted else 47)
            latency += busy * (210 if shifted else 170)
            requests += busy * 690
        elif family == 6:
            requests += 720 * demand
            latency += 175 * demand
            cpu += 36 * demand
        elif family == 7:
            if inc:
                latency += 590 * amplitude * min(1, (p + 1) / 2)
                errors += 3.1 * ramp
            if t >= 14:
                latency += 265 * math.exp(-(t - 14) / (5 if shifted else 3))
                cpu += 24 * math.exp(-(t - 14) / 7)
        elif family == 8:
            errors += 8.1 * amplitude * ramp
        elif family == 9 and inc:
            latency = 490 + 22 * n1 + 2 * p
            errors = 7 + .37 * n2 + .095 * p
        elif family == 10 and inc:
            latency = 502 + 20 * n1 + p * 5
            if p >= 4:
                cpu = 89 + n3 * 2 + .25 * p
        elif family == 11 and inc:
            cpu = 90 + 2 * n3 + .25 * p
            if p >= 4:
                errors = 6.4 + .22 * p + .25 * n2
        sample = dict(time=(start + timedelta(minutes=5*t)).isoformat(timespec="minutes"),
                      latency=round(max(1, latency), 2), errors=round(max(0, errors), 3),
                      cpu=round(max(1, min(99.9, cpu)), 2), requests=round(max(1, requests)))
        if family == 8 and t in (10, 15, 17, 21):
            sample["errors" if t != 15 else "cpu"] = None
        samples.append(sample)
        active.append(inc)
        recovery.append(family == 7 and t >= 14)
    return samples, active, recovery


def main():
    rng = random.Random(SEED)
    cases, labels = [], []
    for f, family in enumerate(FAMILIES):
        for replicate in range(8):
            cluster = f"p{rng.getrandbits(52):013x}"
            start = datetime(2020, 1, 1, tzinfo=timezone.utc) + timedelta(minutes=rng.randrange(4_000_000))
            onset = rng.choice([7, 8, 9, 10])
            phase, amp = rng.uniform(0, 5), rng.uniform(1.01, 1.14)
            perturb = [[rng.uniform(-1, 1) for _ in range(4)] for _ in range(30)]
            for shifted in (False, True):
                samples, active, recovery = render(f, phase, start, onset, amp, perturb, shifted)
                case = f"s{rng.getrandbits(52):013x}"
                target = ["latency","errors","cpu","cpu","errors",None,None,None,None,None,"latency","cpu"][f]
                if target:
                    assert all(samples[i][target] >= CUTOFFS[target] for i in (16, 17))
                cases.append({"id":case,"samples":samples})
                labels.append({"id":case,"cluster":cluster,"family":family,"shifted":shifted,
                               "challenge":f in CHALLENGE,"active":active,"recovery":recovery,
                               "mechanism":["latency","errors","cpu","cpu","requests",None,None,"latency","errors",None,"latency","cpu"][f],
                               "primary":target})
    rng.shuffle(cases)
    labels.sort(key=lambda x:x["id"])
    assert len(set(x["id"] for x in cases)) == 192
    assert len(set(json.dumps(x["samples"]) for x in cases)) == len(cases)
    assert len(set(x["cluster"] for x in labels)) == 96
    hashes = {}
    for name, values in (("inputs",cases),("labels",labels)):
        data = "[\n" + ",\n".join(json.dumps(x,separators=(",",":")) for x in values) + "\n]\n"
        (ROOT / f"{name}.json").write_text(data)
        hashes[name] = hashlib.sha256(data.encode()).hexdigest()
    (ROOT/"manifest.json").write_text(json.dumps({"seed":SEED,"cases":192,"pairs":96,"protocolCommits":["a77f6f3","f196d12"],"sha256":hashes},indent=2)+"\n")


if __name__ == "__main__":
    main()
