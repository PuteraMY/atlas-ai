import { evaluateProvenance } from './benchmark';

const result = await evaluateProvenance();
console.log(JSON.stringify(result, null, 2));
if (!result.passed) process.exitCode = 1;
