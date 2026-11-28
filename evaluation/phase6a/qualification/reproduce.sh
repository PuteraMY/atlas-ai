#!/usr/bin/env bash
# Raw-wire qualification requires no live provider: all raw routing inputs withheld before dispatch.
set -euo pipefail
out=${1:?Supply an output directory}
mkdir -p "$out"
unset ATLAS_PHASE6A_LLM_PORT
q=evaluation/phase6a/qualification
for stage in numeric hybrid language; do
  ./node_modules/.bin/tsx "$q/score.ts" "$stage" "$out/$stage.json"
done
python3 "$q/grade.py" --numeric "$out/numeric.json" --hybrid "$out/hybrid.json" --language "$out/language.json" --out "$out/report.json"
./node_modules/.bin/tsx "$q/combine.ts" raw "$out/numeric.json" "$out/hybrid.json" "$out/language.json" > "$out/combined.json"
PYTHONDONTWRITEBYTECODE=1 python3 "$q/combined_grade.py" "$out/combined.json" "$out/hybrid.json" > "$out/combined-report.json"
./node_modules/.bin/tsx "$q/fallback.ts" > "$out/fallback.json"
cmp "$out/fallback.json" docs/evaluation/phase6a/fallback.json
python3 - "$out" <<'PY'
import json, math, sys
from pathlib import Path
def compare(a,b,path):
    if isinstance(a,dict) and isinstance(b,dict) and a.keys()==b.keys():
        for k in a: compare(a[k],b[k],path+'/'+k)
    elif isinstance(a,float) and isinstance(b,float) and math.isclose(a,b,rel_tol=1e-10,abs_tol=1e-12): return
    elif a!=b: raise ValueError("Mismatch at "+path)
ref=Path('docs/evaluation/phase6a')
for report,reference in [('report.json','qualification.json'),('combined-report.json','combined.json')]:
    compare(json.loads((Path(sys.argv[1])/report).read_text()),json.loads((ref/reference).read_text()),report)
print("Reproduced frozen decisions, counts, gates and paired intervals")
PY
