# Present the diagnostic workspace in three minutes

Use Node 22, run `npm ci` and `npm run build`, then start `npm exec --offline -- vite preview --host 127.0.0.1`. Open the local address it prints in Chromium. Keep the preview running for the server-confirmation step. Keep the already-loaded tab open during the offline segment. Before presenting, try one server confirmation and restore **No throttling**. The EN/BM control switches the diagnostic flow between English and Bahasa Melayu. Keep the [held-out scorecard](evaluation/M3D.md) open in a second tab for judging questions.

| Time | What to do | What to show |
|---|---|---|
| 0:00–0:25 | Start at **Healthy baseline**, then select **Error surge**. | The source notice identifies simulated data and disabled-by-default inference. The new scenario shows 12 observations from 09:00 to 09:55. The local rule assessment is available before any server request. |
| 0:25–1:00 | Select **Initial observation**, then **First threshold crossing** in the timeline. With the chart cursor focused, press Left, then Right. | The first error sample is 0.2% at 09:00. The 09:35 sample is 4.1%. At 09:40 the observed value reaches 6.1%, the first sample meeting the 5% error threshold. The critical severity comes from the latest error rate meeting the existing deterministic rule. The precise crossing time between samples is unknown. |
| 1:00–1:35 | Choose **Latest observation**. In **Incident assessment**, select the CPU citation, then the error-rate citation. Open **Observation table**. | The latest error rate is 11.8% at 09:55. Each citation selects its own metric, timestamp and value. Show the observation ID in the chart readout. The table gives the same values and threshold comparisons without relying on the plot. |
| 1:35–2:00 | Read the hypothesis and uncertainty. Choose **Check on server**. | The hypothesis mentions possible application or upstream failures. The dashboard has no logs proving a cause. The local Node handler regenerates the scenario evidence and confirms the rule result. This check uses no model. |
| 2:00–2:35 | In Chromium DevTools → Network, set throttling to **Offline** while the page stays open. Choose **Check on server**. Restore **No throttling**, then **Retry server check**. | The request fails, the local finding and evidence remain visible, and retry confirms the result. This is a real browser network interruption. |
| 2:35–3:00 | Select **BM**, review **Siasatan baca sahaja**, then return to **EN**. | Say “Semak log aplikasi dan kesihatan kebergantungan.” Point to the human approval notice. Close with the evidence for choosing rules in this demo. Rules and both scripted selectors matched 20 of 32 held-out synthetic episodes. No live model was evaluated. |

The browser captures below show the built application at the first observed threshold crossing. Both captures use the local rule engine and a successful request to the preview handler.

- [English desktop replay](demo/error-surge-en.png)
- [Bahasa Melayu mobile replay](demo/error-surge-ms-mobile.png)

If asked about the CPU result, use the scorecard’s w09/w10 example. Both finish at 98% CPU and 509 ms latency. Different onset orders justify different first investigations. The dashboard offers the four development scenarios. The 32 evaluation episodes run from the CLI.

## Reproduce the checks

Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`. For the browser suite, install Chromium with `npx playwright install chromium` and run `npm run test:browser`. On a machine with Chromium already installed, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to its executable path. The suite starts its own loopback preview on port 4197 and checks the built dashboard, the real HTTP route, keyboard navigation, mobile touch, reduced motion, language switching, timeout, failure and retry.

Static-only hosting supports local exploration. Server confirmation requires the Node handler described in the README. The AI-selected investigation state is covered by an injected test adapter. The demo has no model provider or cloud credentials.
