import { previewProxy } from './preview-proxy.mjs';
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { URL } from 'node:url';

const rehearse = process.argv.includes('--rehearse');
const out = resolve(process.argv.slice(2).find(arg => arg !== '--rehearse') ?? 'test-results/demo');
if (!rehearse) await mkdir(out, { recursive: true });
const ffmpeg = process.env.FFMPEG ?? 'ffmpeg';
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });
const demoUrl = new URL(process.env.DEMO_URL ?? 'http://127.0.0.1:8080');
const username = process.env.DEMO_JUDGE_USER;
const password = process.env.DEMO_JUDGE_PASSWORD;
if (Boolean(username) !== Boolean(password) || (username && demoUrl.protocol !== 'https:')) {
  throw new Error('Judge authentication requires both environment values and an HTTPS origin');
}
const httpCredentials = username && password ? { origin: demoUrl.origin, username, password } : undefined;
const browser = await chromium.launch({ proxy: previewProxy(demoUrl), executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
const size = { width: 1920, height: 1080 };
const context = await browser.newContext({ viewport: size, httpCredentials, recordVideo: rehearse ? undefined : { dir: out, size }, reducedMotion: 'reduce' });
const page = await context.newPage();
const button = name => page.getByRole('button', { name });
const qualification = JSON.parse(await readFile(new URL('../docs/evaluation/phase6a/qualification.json', import.meta.url), 'utf8'));
const detector = qualification.numeric.subsets.all.ml.d;
const qualificationScene = [
  27,
  'On frozen synthetic telemetry, our learned detector identified about eighty-six percent of active observations.',
  'Fewer than one percent of inactive observations triggered false alerts. Recall missed our ninety percent target, so the demo uses rules.',
  async () => { await page.getByRole('heading', { name: 'Incident assessment' }).scrollIntoViewIfNeeded(); },
];
let qualificationWindow;
const scenes = [
  [20, 'When a cloud service starts failing, responders need more than another chart.', 'ATLAS connects each finding to the observation behind it. This dashboard uses simulated telemetry, not a live cloud account.', async () => { await page.goto(demoUrl.href, { waitUntil: 'networkidle' }); }],
  [25, 'Here is a simulated error surge. We can play the incident forward, pause it, and seek to an exact observation.', 'Moving the cursor manually stops playback. The timeline contains twelve observations spaced five minutes apart.', async () => { await button('Error surge').click(); await button('Play replay').click(); await page.waitForTimeout(2400); await button('Pause').click(); await page.getByRole('slider').press('End'); }],
  [24, 'The topology groups the available infrastructure signals. It does not infer real service dependencies.', 'Selecting CPU changes the chart while preserving the observation time. We can use that context to compare signals without confusing correlation with cause.', async () => { await page.getByRole('region', { name: 'Simulated topology' }).getByRole('button', { name: /CPU/ }).click(); }],
  [27, 'The timeline marks the first observed threshold crossing. At nine forty, errors reached six point one percent against a five percent threshold.', 'Selecting that event moves the cursor to the source observation. The actual crossing could have occurred between samples, and a root cause is not proven.', async () => { await button(/First threshold crossing/).click(); }],
  [27, 'Checking on the server sends a scenario identifier to the same origin Node application. The server validates it and uses deterministic rules.', 'The browser can investigate locally even when the server is unavailable. This release does not activate an experimental model or take action on infrastructure.', async () => { await button('Check on server').click(); await page.getByRole('status').filter({ hasText: 'Server confirmed' }).waitFor(); }],
  qualificationScene,
  [23, 'The same investigation is available in English and Bahasa Melayu. The evidence stays tied to the same observation.', 'ATLAS focuses on reproducible investigation: inspect the signal, follow the evidence, and keep infrastructure changes under human control.', async () => { await button(/Switch language to Bahasa Melayu/).click(); await page.evaluate(() => globalThis.scrollTo(0, 0)); }],
];
const cues = [];
const video = page.video();
const stamp = ms => new Date(ms).toISOString().slice(11, 23).replace('.', ',');
try {
  const epoch = performance.now();
  for (const scene of scenes) {
    const [seconds, first, second, action] = scene;
    const start = performance.now() - epoch;
    await action();
    if (rehearse) continue;
    const offset = Math.round(performance.now() - epoch + 400);
    if (scene === qualificationScene) qualificationWindow = [offset / 1000, start / 1000 + seconds];
    cues.push([offset, first], [Math.max(offset + 9000, Math.round(start + seconds * 520)), second]);
    await page.waitForTimeout(Math.max(0, start + seconds * 1000 - (performance.now() - epoch)));
  }
} finally {
  await context.close();
  await browser.close();
}
if (rehearse) {
  process.stdout.write(`Completed ${scenes.length} scenes without recording.\n`);
  process.exit(0);
}
const srt = [];
const inputs = [];
const filters = [];
for (const [i, [start, text]] of cues.entries()) {
  const wav = resolve(out, `cue-${i}.wav`);
  run(process.env.ESPEAK_NG ?? 'espeak-ng', ['-v', 'en-us', '-s', '155', '-w', wav, text]);
  // eSpeak writes mono 16-bit PCM at 22,050 Hz; match the caption to the spoken cue.
  const duration = Math.ceil(((await stat(wav)).size - 44) / 44.1);
  const end = start + duration;
  if (end > (cues[i + 1]?.[0] ?? Infinity)) throw new Error(`Narration cue ${i + 1} overlaps the next cue`);
  srt.push(`${i + 1}\n${stamp(start)} --> ${stamp(end)}\n${text}\n`);
  inputs.push('-i', wav);
  filters.push(`[${i + 1}:a]adelay=${start}:all=1[a${i}]`);
}
await writeFile(resolve(out, 'demo.srt'), srt.join('\n'));
filters.push(`${cues.map((_, i) => `[a${i}]`).join('')}amix=inputs=${cues.length}:normalize=0,alimiter=limit=0.85,apad[narration]`);
// This labeled editorial card is added during encoding. The website itself remains the recording source.
const during = `enable='between(t,${qualificationWindow.join(',')})'`;
const percent = n => (100 * n).toFixed(2) + '%';
const evidence = [
  'OFFLINE STUDY   /   FROZEN SYNTHETIC QUALIFICATION',
  `Recall   ${detector.tp} / ${detector.tp + detector.fn}    (${percent(detector.recall)})`,
  `False alerts   ${detector.fp} / ${detector.fp + detector.tn}    (${percent(detector.falseRate)})`,
  '90% recall required  |  Learned model disabled in demo',
];
const card = ['drawbox=x=48:y=90:w=850:h=210:color=0x081521@0.98:t=fill:' + during];
for (const [index, line] of evidence.entries()) {
  card.push(`drawtext=text='${line}':expansion=none:x=72:y=${112 + index * 47}:fontsize=${index === 0 ? 22 : 28}:fontcolor=white:${during}`);
}
run(ffmpeg, ['-y', '-i', await video.path(), ...inputs, '-i', resolve(out, 'demo.srt'), '-filter_complex', filters.join(';'), '-map', '0:v', '-vf', card.join(','), '-map', '[narration]', '-map', `${cues.length + 1}:s`, '-r', '30', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-c:s', 'mov_text', '-metadata:s:s:0', 'language=eng', '-disposition:s:0', 'default', '-movflags', '+faststart', '-shortest', resolve(out, 'atlas-demo.mp4')]);
