import { evaluateHistory } from './benchmark';
const report = await evaluateHistory();
console.log(JSON.stringify(report, null, 2));
if (!report.engineeringPassed) process.exitCode = 1;
