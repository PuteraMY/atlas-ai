# Phase 6A offline hybrid

The input is up to 24 five-minute samples. Only the prefix available at decision time enters selection. The feature rows contain each lane's current breach duration, its duration relative to competitors, two-interval drift and normalized threshold excess. A lane-shared ridge-penalized logistic model was fitted on 51 lane examples from the public Phase 2C development fixtures. Its sigmoid output is a ranking score. The old four-minute fixture display timestamps are converted to a five-minute experimental grid without changing the observations.

The second arm performs genuine CPU inference with SmolLM2-135M-Instruct. It receives the eligible lane names and breach durations in fitted rank order. ONNX Runtime evaluates the full prompt and greedily chooses one permitted next token, including 0 for abstention. There is no network model API, prompt cache or stored answer table. Both arms independently match a selected lane to source values, require a current repeated breach, and reject conflicting onset, recent missing evidence, declining primary signals and a specified load-associated CPU pattern. Two exact source bins accompany an accepted investigation. A model abstention withholds the check. On error, timeout or an unsupported choice, the deterministic fallback permits only a single independently supported lane. Fallback decisions and no-call cases earn no language-model acceptance credit.

## Reproduce locally

Run these commands from the repository root after installing the lockfile. Python 3.11+ and local storage for the model are required.

```bash
python -m venv /tmp/atlas-hybrid-env
/tmp/atlas-hybrid-env/bin/pip install onnxruntime==1.23.2 tokenizers==0.22.1
mkdir -p /tmp/atlas-hybrid-model
base=https://huggingface.co/onnx-community/SmolLM2-135M-Instruct-ONNX/resolve/b8a5c0f183b78c55955a5364f610c36668b5e681
curl --fail --location "$base/onnx/model_int8.onnx" -o /tmp/atlas-hybrid-model/model.onnx
curl --fail --location "$base/tokenizer.json" -o /tmp/atlas-hybrid-model/tokenizer.json
/tmp/atlas-hybrid-env/bin/python evaluation/phase6a/hybrid/model_server.py --weights /tmp/atlas-hybrid-model/model.onnx --tokenizer /tmp/atlas-hybrid-model/tokenizer.json --port 18761
```

In a separate terminal, run `ATLAS_PHASE6A_LLM_PORT=18761 npx --no-install tsx evaluation/phase6a/hybrid/pilot.ts` to replay public development fixtures. The loader checks both SHA-256 digests before inference. The pinned model revision, weights digest, runtime version, and `GET /health` identify the backend. To reproduce the ranker weights, run `npx --no-install tsx evaluation/phase6a/hybrid/train.ts` and compare stdout to `weights.json`. The development pilot includes training examples and cannot establish independent performance. The application remains outside the offline service. Its optional integration and production latency require separate qualification.
