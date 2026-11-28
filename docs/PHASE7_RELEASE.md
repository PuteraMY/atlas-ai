# Phase 7 release handoff

## Review deployment

The Singapore Render Free service runs one container with Caddy at the public ingress and the original Node process on loopback. Render terminates external HTTPS. Caddy requires HTTP Basic authentication, replaces the upstream identity and token, removes browser authorization and disables shared caching. Node generates deterministic evidence and limits diagnosis requests. The startup supervisor generates a fresh process-only ingress token, probes Node before starting Caddy and stops both children if either exits. Supply the bcrypt hash for the preview account through the service environment. Auto-deploy is off. The service may spin down after 15 idle minutes. [Owner website](https://atlas-ai-owner-preview.onrender.com) · [Render service](https://dashboard.render.com/web/srv-dc5df061egvs73bhog10)

Render built and served `9fa23747b0b3681b85fadebc18e083dd23b9ce85` in deployment `dep-dc5df0u1egvs73bhoi50`. External verification used the real HTTPS origin. Anonymous access returned 401. Authenticated health and readiness returned 200. All four scenarios passed against v1 and v2. Invalid input returned 400 and a cross-site diagnosis request returned 403. A 390-pixel touch browser followed the first crossing and the latest citation, obtained server confirmation and switched to BM without horizontal overflow. All seven video scenes ran against the preview in rehearsal mode.

Two local Docker builds stopped inside npm's dependency install. The same pinned Dockerfile built successfully on Render. The local native Caddy/Node check also passed. To repeat the external test, set `DEMO_URL`, `DEMO_JUDGE_PASSWORD`, and the Chromium executable, then run `node tests/hosted-release.mjs`. The optional `ATLAS_PREVIEW_PROXY` supports environments that require an HTTPS egress proxy.

A previously attempted Vercel review project classified its first explicitly requested preview as production and assigned aliases. Cancellation reached an already-ready deployment. The isolated project was paused and the alias returned HTTP 503. Use the Render URL for review.

## Integration and release controls

1. At rehearsal, main was `2290a344cd47ec2c000fb009c5ea391d9173c137`. PR #59 has head `d45a894f8796ea6610c1dbc72f917c1ca43c5eff`. PR #60 has head `886a66dd9bceda62bb8b32b7d75edb00dfd1c73b` and targets #59. Both showed green checks and clean mergeability. A local merge-tree rehearsal produced the exact #60 tree, `c231552f48bd71a304b95521ab3a4795d6c097dc`.
2. With owner merge approval, merge #59 into main using a merge commit and keep its branch available. Retarget #60 to main, compare its tree, require combined CI, then merge #60. Repeat the retarget and CI check for the Phase 7 preparation PR. This preserves the stack's ancestry. Check main and all heads again immediately before acting.
3. Obtain visual approval and explicit production approval. Verify the approved HTTPS website from outside the hosting account, including judge authentication, both API contracts and the actual incident flow. Store judge credentials privately.
4. Record the actual final site. Check full playback, 1920×1080 video, narration, captions, duration and anonymous playback on the final embed. The recorder derives the research card from the frozen ML qualification file. No final video was recorded during rehearsal.
5. Obtain visibility approval before making the repository public. Check anonymous access to the repo, setup instructions and code. Confirm the solo roster and participant form. Update the existing Devpost project only with approval for the public changes. Obtain explicit final submission approval.

## Public-source and licensing review

Gitleaks 8.30.1 scanned 171 reachable commits at the start of Phase 7. Its only match was the pinned tokenizer SHA-256 used by the offline model loader. The Phase 7 branch has a separate diff scan. The repository has no top-level license. Public GitHub access is an event requirement. Granting a permissive license for the entrant's own code is a separate decision for the rights holder.

The lockfile supplies a license identifier for all 322 package entries. The six production dependency entries use MIT or ISC terms, including Feather-derived icons in Lucide. The release bundles notices for these dependencies and the Space Grotesk OFL text in the distributed JavaScript, including the single-file review export. The globe uses public-domain Natural Earth geographic outlines. The offline language-model setup references pinned external artifacts; the tracked tree contains no GGUF or ONNX weights. Confirm rights to entrant materials before public release. [Notices](../public/THIRD-PARTY-NOTICES.txt) · [Artwork and font provenance](PHASE6C_RELEASE.md) · [Model download provenance](../evaluation/phase6a/hybrid/README.md)

## Event status

Official submission close is **28 November 2026, 23:00 UTC / 29 November, 07:00 MYT**. The event requires a public GitHub repository, five written answers, a 2–4 minute actual-project video on YouTube or Vimeo with embedding enabled, the complete public team roster and one private participant form per person. Sponsor opt-in is optional. The connected account has both registered and submitted relationships. The existing project was published, marked in progress and had an empty video URL when checked. These signals do not confirm the final package or the separate Google Form. Two receipt searches found no matching message. [Existing entry](https://devpost.com/software/atlas-ai-autonomous-cloud-intelligence) · [Rules](https://global-ai-builders-challenge.devpost.com/rules) · [Private participant form](https://docs.google.com/forms/d/e/1FAIpQLSfMvBawsnQSa3WbX7ufHlLOCLcOqA0aF-LeaeS-iEPCdujM4g/viewform)
