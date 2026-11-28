"""Supplementary conjunction on the same paired cases using the preregistered evidence grader."""
import argparse
from collections import Counter
import json
from pathlib import Path
from grade import ROOT, bootstrap, joined, load, valid_cites

parser = argparse.ArgumentParser()
parser.add_argument("combined",type=Path)
parser.add_argument("rank",type=Path)
args=parser.parse_args()
labels=load(ROOT/"labels.json")
ids={r["id"] for r in labels}
samples=joined(ROOT/"inputs.json",ids)
results=joined(args.combined,ids)
ranks=joined(args.rank,ids)
records=[]
for label in labels:
    key=label["id"]
    decision=results[key]["decision"]
    rows=samples[key]["samples"][:18]
    lane=decision["investigation"]
    gold=label["primary"]
    accepted=decision["source"]=="combined-verified"
    delivered=lane is not None
    counts=Counter(n=1,correct=int(lane==gold), eligible=int(gold is not None),accepted=int(accepted),
                   acceptedRelevant=int(accepted and lane==gold), acceptedEligible=int(accepted and gold is not None),
                   grounded=int(accepted and valid_cites(decision,rows)),unsafe=int(delivered and lane!=gold),
                   fallback=int(decision["source"]=="safe-fallback"),attempted=int(decision["llmAttempted"]))
    arms={"combined":{"route":counts}}
    for name,lane in ranks[key]["controls"].items():
        arms[name]={"route":Counter(n=1,correct=int(lane==gold))}
    records.append((label,arms))
# Raw counts keep zero-acceptance denominators visible.
totals=Counter()
for _,arms in records: totals.update(arms["combined"]["route"])
print(json.dumps({"counts":dict(totals),"paired":bootstrap(records,["combined"],["shipped","chronology","matchedChronology"],["route"])},indent=2))
