import { evaluateDecisionCost } from './benchmark';
const result = await evaluateDecisionCost();
console.log(JSON.stringify(result, null, 2));
if (!result.engineeringPassed) process.exitCode = 1;
