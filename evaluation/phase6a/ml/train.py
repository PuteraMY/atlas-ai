"""Fit four causal heads on development streams. No final qualification files are imported."""
import json
import os
from pathlib import Path
import subprocess

# Fix reduction order on CPU before importing NumPy.
os.environ.update(OPENBLAS_NUM_THREADS="1", OMP_NUM_THREADS="1", MKL_NUM_THREADS="1")
import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]


def split(name):
    raw = subprocess.check_output([ROOT/"node_modules/.bin/tsx", HERE/"development.ts", name])
    rows = json.loads(raw)
    x = np.array([r["x"] for r in rows])
    y = np.array([r["y"] for r in rows])
    mask = np.array([[r["usable"]] + [r["usable"] and r["pre"]]*3 for r in rows])
    return x, y, mask, np.array([r["ep"] for r in rows])


def sigmoid(x):
    return 1 / (1 + np.exp(-np.clip(x, -50, 50)))


def forward(x, weights, biases):
    activations = [x]
    for j, (w, b) in enumerate(zip(weights, biases)):
        z = activations[-1] @ w + b
        activations.append(np.maximum(z, 0) if j+1 < len(weights) else z)
    return activations


def fit(x, y, mask, widths):
    rng = np.random.default_rng(602912)
    sizes = [x.shape[1], *widths, y.shape[1]]
    weights = [rng.normal(0, np.sqrt(2/a), (a,b)) for a,b in zip(sizes,sizes[1:])]
    biases = [np.zeros(w.shape[1]) for w in weights]
    params = weights + biases
    first = [np.zeros_like(p) for p in params]
    second = [np.zeros_like(p) for p in params]
    step = 0
    for _ in range(32):
        for idx in np.array_split(rng.permutation(len(x)), np.ceil(len(x)/256).astype(int)):
            step += 1
            a = forward(x[idx],weights,biases)
            grad = (sigmoid(a[-1])-y[idx])*mask[idx]/np.maximum(mask[idx].sum(axis=0),1)
            gw, gb = [], []
            for k in reversed(range(len(weights))):
                gw.insert(0, a[k].T @ grad + .0003*weights[k])
                gb.insert(0, grad.sum(axis=0))
                if k:
                    grad = (grad @ weights[k].T)*(a[k]>0)
            for p, g, m, v in zip(params, gw+gb, first, second):
                m *= .9
                m += .1*g
                v *= .999
                v += .001*g*g
                p -= .002*(m/(1-.9**step))/(np.sqrt(v/(1-.999**step))+1e-8)
    return weights, biases


def calibration(scores, y, mask, episode):
    # Disjoint calibration episodes for Platt fitting and selection of operating points.
    heads = []
    for j in range(4):
        fit_mask = mask[:, j] & (episode < 120)
        z = scores[fit_mask,j]
        a = np.c_[z, np.ones(len(z))]
        coeff = np.array([1.,0.])
        for _ in range(16):
            p = sigmoid(a@coeff)
            g = a.T@(p-y[fit_mask,j]) + .01*(coeff-[1,0])
            h = a.T@(a*(p*(1-p))[:,None]) + .01*np.eye(2)
            coeff -= np.linalg.solve(h,g)
        sel = mask[:,j] & (episode >= 120)
        prob = sigmoid(scores[sel,j]*coeff[0]+coeff[1])
        gold = y[sel,j].astype(bool)
        negative = np.sort(prob[~gold])[::-1]
        # Include at most 1% false positives on calibration. Strictly exclude the boundary tie.
        cutoff = float(np.nextafter(negative[int(.01*len(negative))],np.inf))
        alert = prob>=cutoff
        heads.append(dict(slope=float(coeff[0]),intercept=float(coeff[1]),threshold=cutoff,
                          n=int(sel.sum()),positives=int(gold.sum()),tp=int((alert&gold).sum()),
                          fp=int((alert&~gold).sum()),brier=float(((prob-gold)**2).mean())))
    return heads


def main():
    x,y,mask,_ = split("train")
    c,cy,cm,ep = split("calibration")
    mean = x.mean(axis=0)
    scale = np.maximum(.04,x.std(axis=0))
    norm = lambda data: np.clip((data-mean)/scale,-8,8)
    scores = {}
    models = {}
    for arm,hidden in (("ml",[]),("dl",[32,12])):
        w,b = fit(norm(x),y,mask,hidden)
        scores[arm] = forward(norm(c),w,b)[-1]
        models[arm] = dict(weights=[v.tolist() for v in w],biases=[v.tolist() for v in b])
    scores["fusion"] = (scores["ml"]+scores["dl"])/2
    artifact = dict(version="phase6a-temporal-v1",mean=mean.tolist(),scale=scale.tolist(),
                    models=models,calibration={k:calibration(s,cy,cm,ep) for k,s in scores.items()})
    dest = HERE/"weights.json"
    dest.write_text(json.dumps(artifact,separators=(",",":"),allow_nan=False)+"\n")
    print(f"{len(x)} training origins; {len(c)} calibration origins; {dest.stat().st_size} bytes")


if __name__ == "__main__":
    main()
