import { evaluateFactorial } from './benchmark';
const report = await evaluateFactorial();
console.log(JSON.stringify(report, null, 2));
if (!report.engineeringPassed) process.exitCode = 1;
