import { evaluateHoldout } from './harness';
const report = await evaluateHoldout();
console.log(JSON.stringify(report, null, 2));
if (!report.engineeringPassed) process.exitCode = 1;
