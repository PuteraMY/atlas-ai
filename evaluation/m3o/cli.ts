import { evaluateWal } from './benchmark';
const result = await evaluateWal();
console.log(JSON.stringify(result, null, 2));
if (!result.passed) process.exitCode = 1;
