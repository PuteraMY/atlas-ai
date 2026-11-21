import { evaluateCompleteness } from './benchmark';

const result = await evaluateCompleteness();
console.log(JSON.stringify(result, null, 2));
if (!result.passed) process.exitCode = 1;
