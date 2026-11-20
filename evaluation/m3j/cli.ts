import { evaluateTrust } from './benchmark';

const report = await evaluateTrust();
console.log(JSON.stringify(report, null, 2));
if (!report.passed) process.exitCode = 1;
