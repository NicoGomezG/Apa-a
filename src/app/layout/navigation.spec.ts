import { NAV_ITEMS, UPCOMING_MODULES, urlInSection } from './navigation';

describe('navegación', () => {
  it('Salud va antes que los módulos que todavía no existen, marcados como pronto', () => {
    const keys = NAV_ITEMS.map((item) => item.key);
    expect(keys.indexOf('salud')).toBeLessThan(keys.indexOf('compras'));
    expect(keys.indexOf('salud')).toBeLessThan(keys.indexOf('vehiculos'));
    expect(NAV_ITEMS.filter((item) => item.upcoming).map((item) => item.key)).toEqual(Object.keys(UPCOMING_MODULES));
  });

  it('urlInSection reconoce la ruta y sus subrutas, con query o hash', () => {
    const paths = ['/salud', '/ajustes'];
    expect(urlInSection('/salud', paths)).toBe(true);
    expect(urlInSection('/salud?vista=remedios', paths)).toBe(true);
    expect(urlInSection('/ajustes/algo#x', paths)).toBe(true);
    expect(urlInSection('/saludable', paths)).toBe(false);
    expect(urlInSection('/', paths)).toBe(false);
    expect(urlInSection('/finanzas', ['/'])).toBe(false);
  });
});
