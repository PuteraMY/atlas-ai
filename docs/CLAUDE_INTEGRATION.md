# Claude automation plan

The previously verified VELA GitHub Actions audit workflow lives in the separate private repository PuteraMY/OpenCode. It does **not** automatically apply to ATLAS.

For ATLAS, first test a read-only, manually dispatched Claude audit on this repository using a dedicated Actions secret. Keep model calls off by default, cap execution time, and prohibit writes, pushes, merges and deployments.

A future ChatGPT-to-Claude trigger is **not connected**. GitHub connector permissions currently allow repository edits and review, but not dispatching new workflow runs. Do not promise hands-free triggering until an authorized and tested mechanism exists.

ClassAI credentials belong in GitHub Actions secrets, never source files. The existing OpenCode Codespaces secret is separate from Actions secrets.
