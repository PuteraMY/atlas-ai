import { evaluate } from './harness';

const report = await evaluate();
console.log(JSON.stringify(report, null, 2));
if (!report.offlineChecksPassed) process.exitCode = 1;
