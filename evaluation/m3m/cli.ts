import { evaluateFailover } from './benchmark';

const result = await evaluateFailover();
console.log(JSON.stringify(result, null, 2));
if (!result.passed) process.exitCode = 1;
