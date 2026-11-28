import { expect, it } from 'vitest';
import { canonicalInstant } from './transport';
it('preserves explicitly zoned instants across midnight and date boundaries',()=>{
  expect(canonicalInstant('2028-03-01T01:05+02:00')).toBe('2028-02-29T23:05:00.000Z');
  expect(canonicalInstant('2028-02-29T23:05:00.3Z')).toBe('2028-02-29T23:05:00.300Z');
});
it.each(['2027-02-29T05:00Z','2030-01-01T01:00','03:15','2031-02-10T24:05Z','2030-01-01T00:00-00:00'])('rejects unverifiable time %s',time=>expect(canonicalInstant(time)).toBeNull());
