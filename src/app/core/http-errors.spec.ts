import { HttpErrorResponse } from '@angular/common/http';
import { apiErrorMessage, withJsonErrorBody } from './http-errors';

describe('withJsonErrorBody', () => {
  it('lee el mensaje de un error que llegó como Blob', async () => {
    const error = new HttpErrorResponse({
      status: 429,
      error: new Blob([JSON.stringify({ code: 'RATE_LIMITED', message: 'Demasiadas solicitudes, intenta en un momento' })], {
        type: 'application/json',
      }),
    });
    expect(apiErrorMessage(await withJsonErrorBody(error))).toBe('Demasiadas solicitudes, intenta en un momento');
  });

  it('si el Blob no es JSON, usa el mensaje según el status', async () => {
    const error = new HttpErrorResponse({ status: 429, error: new Blob(['<html>']) });
    expect(apiErrorMessage(await withJsonErrorBody(error))).toContain('Espera un momento');
    const server = new HttpErrorResponse({ status: 500, error: new Blob(['x']) });
    expect(apiErrorMessage(await withJsonErrorBody(server), 'genérico')).toBe('genérico');
  });

  it('deja intactos los demás errores', async () => {
    const error = new Error('x');
    expect(await withJsonErrorBody(error)).toBe(error);
  });
});
