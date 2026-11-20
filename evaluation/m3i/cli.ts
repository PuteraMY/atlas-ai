import { evaluateSources } from './benchmark';

const result = await evaluateSources();
console.log(JSON.stringify(result, null, 2));
if (!result.passed) process.exitCode = 1;
