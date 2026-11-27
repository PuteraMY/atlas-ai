import { benchmark, digest } from './benchmark';

const report = benchmark();
process.stdout.write(`${JSON.stringify({ ...report, reportSha256: digest(report) }, null, 2)}\n`);
