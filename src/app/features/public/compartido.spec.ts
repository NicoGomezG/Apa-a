import { publicLinkErrorMessage } from './compartido';

describe('publicLinkErrorMessage', () => {
  it('distingue enlace inexistente, exceso de visitas, falla del servidor y sin conexión', () => {
    expect(publicLinkErrorMessage(404)).toContain('no existe');
    expect(publicLinkErrorMessage(429)).toBe('Demasiadas visitas seguidas. Espera un minuto.');
    expect(publicLinkErrorMessage(500)).toBe('Algo falló de nuestro lado.');
    expect(publicLinkErrorMessage(503)).toBe('Algo falló de nuestro lado.');
    expect(publicLinkErrorMessage(0)).toContain('conexión');
  });
});
