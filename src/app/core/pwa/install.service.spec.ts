import { describe, expect, it } from 'vitest';
import { detectPlatform } from './install.service';

describe('instalar la app', () => {
  it('reconoce cuando ya corre instalada', () => {
    expect(detectPlatform({ userAgent: 'x' }, true)).toBe('installed');
    expect(detectPlatform({ userAgent: 'iPhone', standalone: true }, false)).toBe('installed');
  });

  it('reconoce iPhone y iPad (también el iPad que se presenta como Mac)', () => {
    expect(detectPlatform({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }, false)).toBe('ios');
    expect(detectPlatform({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 }, false)).toBe('ios');
    expect(detectPlatform({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 }, false)).toBe('other');
    expect(detectPlatform({ userAgent: 'Mozilla/5.0 (Linux; Android 15)' }, false)).toBe('other');
  });
});
