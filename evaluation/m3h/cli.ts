import { evaluateFreshness } from './benchmark';

const report = await evaluateFreshness();
console.log(JSON.stringify(report, null, 2));
if (!report.passed) process.exitCode = 1;
