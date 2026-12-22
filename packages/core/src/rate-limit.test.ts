// clientAddress and createLimiter: who a request counts as, and the count.
import { describe, expect, it } from 'vitest';

import { clientAddress, createLimiter } from './rate-limit.ts';

describe('clientAddress', () => {
  it('takes the client address from the last X-Forwarded-For entry, else X-Real-IP', () => {
    const at = (headers: Record<string, string>) => clientAddress(new Request('http://site.test', { headers }));
    expect(at({ 'x-forwarded-for': '6.6.6.6, 1.1.1.1' })).toBe('1.1.1.1');
    expect(at({ 'x-forwarded-for': '1.1.1.1', 'x-real-ip': '2.2.2.2' })).toBe('1.1.1.1');
    expect(at({ 'x-real-ip': '2.2.2.2' })).toBe('2.2.2.2');
    expect(at({})).toBeUndefined();
  });
});

describe('createLimiter', () => {
  it('counts per key in fixed windows', () => {
    let t = 0;
    const hit = createLimiter(2, 1000, () => t);
    expect([hit('a'), hit('a'), hit('a')]).toEqual([0, 0, 1000]);
    t = 400;
    expect(hit('a')).toBe(600);
    expect(hit('b')).toBe(0);
    t = 1000;
    expect(hit('a')).toBe(0);
  });
});
