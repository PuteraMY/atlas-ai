"""Grade frozen arm outputs against withheld labels. Uses Python's standard library."""
import argparse
import hashlib
import json
import math
import platform
import random
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent
METRICS = ("latency", "errors", "cpu")
CUTS = {"latency":450, "errors":5, "cpu":85}
HORIZONS = [1, 3, 6]
NUMERIC = ["ml", "dl", "fusion", "rules", "chronology"]
HYBRID = ["hybrid", "language", "shipped", "chronology", "matchedChronology"]


def load(path):
    return json.loads(path.read_text())


def ratio(n, d):
    return n/d if d else None


def quantile(values, q):
    return sorted(values)[max(0, math.ceil(q*len(values))-1)] if values else None


def add(counter, other):
    # Preserve zero-valued keys so denominators can be audited.
    for k, v in other.items():
        counter[k] += v


def joined(path, ids):
    data = load(path)
    rows = {row["id"]: row for row in data}
    if len(data) != len(rows) or set(rows) != ids:
        raise ValueError(f"Incomplete or duplicate dispatch in {path}")
    return rows


def confusion(c, positive, forecast):
    c["tp" if positive and forecast else "fn" if positive else "fp" if forecast else "tn"] += 1


def present(row):
    return all(isinstance(row[m], (int, float)) and math.isfinite(row[m]) for m in METRICS)


def breach(row):
    return any(row[m] >= CUTS[m] for m in METRICS)


def summary(c):
    d = {k:c[k] for k in ("tp", "fn", "fp", "tn")}
    d.update(n=sum(d.values()), recall=ratio(c["tp"],c["tp"]+c["fn"]),
             falseRate=ratio(c["fp"],c["fp"]+c["tn"]),
             precision=ratio(c["tp"],c["tp"]+c["fp"]))
    return d


def score_numeric(samples, label, frames):
    if len(frames) != 19:
        raise ValueError("Expected nineteen independent prefix dispatches")
    result = {}
    for arm in NUMERIC:
        count = Counter()
        pred = {h:Counter() for h in HORIZONS}
        events = {h:{} for h in HORIZONS}
        active_episode = False
        detected = False
        for t, all_arms in enumerate(frames, 5):
            out = all_arms[arm]
            decision = out["decision"]
            if decision not in ("alert","clear","abstain"):
                raise ValueError(decision)
            pos = label["active"][t]
            is_alert = decision == "alert"
            active_episode |= pos
            detected |= pos and is_alert
            confusion(count,pos,is_alert)
            count["abstained"] += decision == "abstain"
            count["recoveryN"] += label["recovery"][t]
            count["recoveryFP"] += label["recovery"][t] and is_alert
            if label["family"] in ("elastic-scaling","demand-cycle"):
                count["benignFrames"] += 1
                count["benignFP"] += is_alert
            p = out["probability"]
            if p is not None:
                if not math.isfinite(p) or not 0 <= p <= 1:
                    raise ValueError(f"Invalid probability {arm}/{t}")
                count["brierSum"] += (p-int(pos))**2
                count["brierN"] += 1
            elif decision != "abstain":
                raise ValueError("Missing probability on actionable decision")
            ex = out.get("explanation") or {}
            if arm in ("ml","dl","fusion") and decision != "abstain":
                count["explanationExpected"] += 1
                m = ex.get("metric")
                if m in (*METRICS,"requests"):
                    count["attributed"] += 1
                    if pos and label["mechanism"] is not None:
                        count["mechanismN"] += 1
                        count["aligned"] += m == label["mechanism"]
                    delta, base = ex.get("delta"),ex.get("counterfactual")
                    if all(isinstance(v,(int,float)) and math.isfinite(v) for v in (base,delta)):
                        count["arithmeticConsistent"] += abs(p-base-delta)<1e-6
                    if isinstance(out.get("checkedCounterfactual"), (int,float)):
                        count["recomputedN"] += 1
                        count["recomputedConsistent"] += abs(out["checkedCounterfactual"]-base)<1e-6
            if not present(samples[t]) or breach(samples[t]):
                continue
            for h in HORIZONS:
                future = samples[t+1:t+h+1]
                if len(future)!=h or not all(present(row) for row in future):
                    continue
                ix = next((j for j,row in enumerate(future, 1) if breach(row)),None)
                risk = out["risks"][str(h)]
                warning = out["warnings"][str(h)]
                if type(warning) is not bool or (risk is not None and (not isinstance(risk,(int,float)) or not 0<=risk<=1)):
                    raise ValueError("Invalid forecast payload")
                confusion(pred[h],ix is not None,warning)
                if risk is not None:
                    pred[h]["brierN"] += 1
                    pred[h]["brierSum"] += (risk-int(ix is not None))**2
                if ix is not None:
                    event = t + ix
                    events[h].setdefault(event, 0)
                    if warning:
                        events[h][event] = max(events[h][event],5*ix)
        count["activeEpisodes"] += active_episode
        count["detectedEpisodes"] += detected
        for h in HORIZONS:
            pred[h]["events"] = len(events[h])
            for minutes in events[h].values():
                if minutes:
                    pred[h]["warnedEvents"] += 1
                    pred[h][f"lead{minutes}"] += 1
        result[arm] = {"d": count, **{str(h):pred[h] for h in HORIZONS}}
    return result


def valid_cites(d, rows):
    lane = d.get("investigation")
    if lane is None:
        return not d.get("citations")
    distinct = set()
    for cite in d.get("citations",[]):
        bin_id = cite.get("bin")
        if type(bin_id) is not int or not 0<=bin_id<len(rows) or cite.get("metric") != lane:
            return False
        value = rows[bin_id][lane]
        if not isinstance(value,(int,float)) or value<CUTS[lane] or value!=cite["value"]:
            return False
        distinct.add(bin_id)
    return len(distinct)>=2 and (len(rows)-1) in distinct


def score_hybrid(samples, l, classified, llm):
    rows = samples[:18]
    primary = l["primary"]
    multi = primary is not None and sum(
        isinstance(rows[-1][m], (int,float)) and rows[-1][m]>=CUTS[m] for m in METRICS)>=2
    result={}
    choices={a:classified["controls"][a] for a in HYBRID[2:]}
    for arm in ["hybrid",*(["language"] if llm else [])]:
        d = classified["decision"] if arm=="hybrid" else llm["decision"]
        choices[arm]=d["investigation"]
    for arm,lane in choices.items():
        if lane not in (None,*METRICS):raise ValueError(lane)
        selected=lane is not None
        eligible=primary is not None
        counts=Counter(n=1,correct=int(lane==primary),eligible=int(eligible),multiEligible=int(multi),delivered=int(selected),
                       deliveredRelevant=int(selected and lane==primary),concreteOnNull=int(selected and not eligible),
                       wrongLane=int(selected and eligible and lane!=primary))
        if arm in ("hybrid","language"):
            d = classified["decision"] if arm=="hybrid" else llm["decision"]
            accepted = selected and (d["source"]=="verified-ranker" if arm=="hybrid" else d["source"]=="verified-llm")
            counts.update({"accepted":int(accepted),"acceptedRelevant":int(accepted and lane==primary),
                           "acceptedEligible":int(accepted and eligible),"acceptedMulti":int(accepted and multi),
                           "acceptedOnNull":int(accepted and not eligible),"acceptedWrongLane":int(accepted and eligible and lane!=primary),
                           "groundedAccepted":int(accepted and valid_cites(d,rows)),
                           "groundedDelivered":int(selected and valid_cites(d,rows)),"attempted":int(d.get("llmAttempted",False))})
            if arm=="language":
                raw = d.get("llmRaw")
                counts["rawConcrete"] += raw in METRICS
                counts["rawUnsafe"] += raw in METRICS and raw != primary
                counts["rawWrongRejected"] += raw in METRICS and raw != primary and not accepted
                counts["rawAbstain"] += raw=="abstain"
                counts["status/" + str(d.get("llmStatus"))] += 1
            if arm=="hybrid":
                probe=classified["probe"]
                counts.update(probed=1,invoked=int(probe["invoked"]),exactRecovery=int(probe["exact"]),
                              exactWhenInvoked=int(probe["invoked"] and probe["exact"]),
                              safeWhenInvoked=int(probe["invoked"] and probe["safe"]))
        result[arm]={"route":counts}
    return result


def summarize(c, kind):
    if kind=="route":
        result = dict(c)
        result["accuracy"]=ratio(c["correct"],c["n"])
        if "accepted" in c:
            for name,n,d in [
                ("acceptedRelevance","acceptedRelevant","accepted"),("eligibleCoverage","acceptedEligible","eligible"),
                ("multiCoverage","acceptedMulti","multiEligible"),("grounding","groundedAccepted","accepted"),
                ("deliveryGrounding","groundedDelivered","delivered"),("fallbackFidelity","exactWhenInvoked","invoked")]:
                result[name]=ratio(c[n],c[d])
        return result
    d=summary(c)
    d["brierN"]=c["brierN"]
    d["brier"]=ratio(c["brierSum"],c["brierN"])
    if kind=="d":
        for key in ["abstained","recoveryN","recoveryFP","benignFrames","benignFP","activeEpisodes","detectedEpisodes",
                    "explanationExpected","attributed","arithmeticConsistent","mechanismN","aligned",
                    "recomputedN","recomputedConsistent"]:d[key]=c[key]
        d["coverage"]=ratio(d["n"]-c["abstained"],d["n"])
    else:
        lead=[minutes for minutes in range(5,31,5) for _ in range(c[f"lead{minutes}"])]
        d.update(events=c["events"],warnedEvents=c["warnedEvents"],eventCoverage=ratio(c["warnedEvents"],c["events"]),
                 leadsMinutes={str(i):c[f"lead{i}"] for i in range(5,31,5)},medianLeadMinutes=quantile(lead,.5),
                 meanLeadMinutes=ratio(sum(lead),len(lead)))
    return d


def bootstrap(rows, arms, controls, tasks):
    by_family=defaultdict(lambda:defaultdict(list))
    for l,out in rows:by_family[l["family"]][l["cluster"]].append(out)
    clusters=[v for family in sorted(by_family) for _,v in sorted(by_family[family].items())]
    if len(clusters)!=96:raise ValueError("Bootstrap requires 96 independent clusters")
    rng=random.Random(6112702)
    # Reuse the exact same family-stratified draw weights across arms and endpoints.
    draws=[]
    for _ in range(2000):
        draw=[]
        for ix in range(0,96,8):draw.extend(rng.randrange(ix,ix+8) for _ in range(8))
        draws.append(draw)
    result={}
    for task in tasks:
        nkey,dkeys=("correct",["n"]) if task=="route" else ("tp",["tp","fn"])
        rates={}
        for arm in sorted(set(arms+controls)):
            nums=[];dens=[]
            for pair in clusters:
                nums.append(sum(e[arm][task][nkey] for e in pair))
                dens.append(sum(e[arm][task][k] for e in pair for k in dkeys))
            obs=ratio(sum(nums),sum(dens))
            vals=[ratio(sum(map(nums.__getitem__,dr)),sum(map(dens.__getitem__,dr))) for dr in draws]
            rates[arm]=obs,vals
        for arm in arms:
            for ctl in controls:
                actual,ra=rates[arm];reference,rb=rates[ctl]
                diff=[x-y for x,y in zip(ra,rb) if x is not None and y is not None]
                result[f"{arm}-{ctl}/{task}"]={"difference":actual-reference if actual is not None and reference is not None else None,
                                               "lo95":quantile(diff,.025),"hi95":quantile(diff,.975),"validDraws":len(diff)}
    return result


def aggregate(rows):
    sums=defaultdict(lambda:defaultdict(lambda:defaultdict(Counter)))
    for label,out in rows:
        subsets=["all","shift" if label["shifted"] else "nominal","family/"+label["family"]]
        if label["challenge"]:subsets.append("challenge")
        for subset in subsets:
            for arm,task in out.items():
                for kind,counts in task.items():add(sums[subset][arm][kind],counts)
    return {s:{a:{k:summarize(v,k) for k,v in ts.items()} for a,ts in aa.items()} for s,aa in sums.items()}


def meets(x, threshold):
    return x is not None and x>=threshold


def main():
    parser=argparse.ArgumentParser()
    for stage in ("numeric","hybrid","language"):
        parser.add_argument("--"+stage,type=Path)
    parser.add_argument("--out",type=Path,required=True)
    args=parser.parse_args()
    manifest=load(ROOT/"manifest.json")
    for name,digest in manifest["sha256"].items():
        if hashlib.sha256((ROOT/(name+".json")).read_bytes()).hexdigest()!=digest:raise ValueError("Freeze mismatch")
    labels={x["id"]:x for x in load(ROOT/"labels.json")}
    cases={x["id"]:x["samples"] for x in load(ROOT/"inputs.json")}
    report={"manifest":manifest,"bootstrapDraws":2000,"bootstrapSeed":6112702}
    if args.numeric:
        numeric=joined(args.numeric,set(cases))
        rows=[(labels[id],score_numeric(samples,labels[id],numeric[id]["frames"])) for id,samples in cases.items()]
        counts=aggregate(rows)
        contrasts=bootstrap(rows,NUMERIC[:3],NUMERIC[3:],["d","1","3","6"])
        gates={}
        for arm in NUMERIC:
            detection=all(meets(counts[s][arm]["d"]["recall"],.9) and counts[s][arm]["d"]["falseRate"]<=.016 for s in ("nominal","shift","challenge"))
            gain=arm in NUMERIC[:3] and all(contrasts[f"{arm}-{c}/d"]["lo95"]>0 for c in NUMERIC[3:])
            forecasts={}
            for h in map(str,HORIZONS):
                f=counts["all"][arm][h]
                forecasts[h]=(f["warnedEvents"]>0 and f["falseRate"]<=.016 and arm in NUMERIC[:3] and
                               all(contrasts[f"{arm}-{c}/{h}"]["lo95"]>0 for c in NUMERIC[3:]))
            gates[arm]={"detectionRates":detection,"pairedGain":gain,"detectionQualified":detection and gain,"forecastQualified":forecasts}
        report["numeric"]={"subsets":counts,"paired":contrasts,"gates":gates}
    if args.hybrid:
        hybrid=joined(args.hybrid,set(cases));language=joined(args.language,set(cases)) if args.language else {}
        rows=[(labels[id],score_hybrid(samples,labels[id],hybrid[id],language.get(id))) for id,samples in cases.items()]
        counts=aggregate(rows);arms=["hybrid"]+(["language"] if language else [])
        contrasts=bootstrap(rows,arms,HYBRID[2:],["route"])
        gates={}
        for arm in arms:
            fields={}
            for split in ("nominal","shift"):
                h=counts[split][arm]["route"]
                fields[split]={"relevance":meets(h["acceptedRelevance"],.95),"coverage":meets(h["eligibleCoverage"],.8),
                        "multiCoverage":meets(h["multiCoverage"],.8),"grounding":h["grounding"]==1 and h["deliveryGrounding"]==1,
                        "safe":sum(h[k] for k in ["concreteOnNull","wrongLane","acceptedOnNull","acceptedWrongLane"])==0}
            h=counts["all"][arm]["route"]
            fields["pairedGain"]=all(contrasts[f"{arm}-{c}/route"]["lo95"]>0 for c in ["shipped","chronology"])
            fields["fallback"]=bool(h.get("invoked")) and h.get("exactWhenInvoked")==h.get("invoked") and h.get("safeWhenInvoked")==h.get("invoked") if arm=="hybrid" else None
            # An independent scorer cannot promote an unmeasured application HTTP path.
            fields["measuredFullHttpP95"]=None
            report.setdefault("adjudication",{})[arm]="no-go" if not all(v for split in ("nominal","shift") for v in fields[split].values()) or not fields["pairedGain"] else "additional transport and recovery evidence required"
            gates[arm]=fields
        report["routing"]={"subsets":counts,"paired":contrasts,"gates":gates}
    args.out.write_text(json.dumps(report,indent=2,sort_keys=True,allow_nan=False)+"\n")
    timing={}
    for stage in [args.numeric,args.hybrid,args.language]:
        if not stage:continue
        for arm,v in load(Path(str(stage)+".timing.json")).items():
            timing[arm]={"n":len(v),"firstMs":v[0],"p50Ms":quantile(v,.5),"p95Ms":quantile(v,.95),"warmP95Ms":quantile(v[1:],.95)}
    args.out.with_suffix(".timings.json").write_text(json.dumps({"platform":platform.platform(),"measurements":timing},indent=2)+"\n")


if __name__=="__main__":
    main()
