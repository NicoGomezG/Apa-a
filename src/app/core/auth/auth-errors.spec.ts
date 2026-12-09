import { authErrorMessage, authUrlError, CALLBACK_CANCELLED, CALLBACK_EXPIRED, NETWORK_ERROR_MESSAGE } from './auth-errors';

describe('authErrorMessage', () => {
  it('traduce los códigos nuevos', () => {
    expect(authErrorMessage({ code: 'validation_failed' })).toContain('no es válido');
    expect(authErrorMessage({ code: 'email_provider_disabled' })).toContain('correo y contraseña');
    expect(authErrorMessage({ code: 'provider_disabled' })).toContain('no está disponible');
    expect(authErrorMessage({ code: 'user_banned' })).toContain('bloqueada');
  });

  it('reconoce los errores de red', () => {
    expect(authErrorMessage({ name: 'AuthRetryableFetchError', status: 0 })).toBe(NETWORK_ERROR_MESSAGE);
    expect(authErrorMessage({ status: 0 })).toBe(NETWORK_ERROR_MESSAGE);
  });

  it('cae en el mensaje genérico', () => {
    expect(authErrorMessage({ code: 'otro', status: 500 })).toBe('No pudimos completar la operación. Intenta de nuevo.');
    expect(authErrorMessage(null)).toBe('No pudimos completar la operación. Intenta de nuevo.');
  });
});

describe('authUrlError', () => {
  it('sin error en la URL devuelve null', () => {
    expect(authUrlError('?code=abc', '')).toBeNull();
    expect(authUrlError('', '')).toBeNull();
  });

  it('cancelar en Google', () => {
    expect(authUrlError('?error=access_denied&error_description=denied', '')).toBe(CALLBACK_CANCELLED);
  });

  it('enlace expirado, en la query o en el hash', () => {
    expect(authUrlError('', '#error=access_denied&error_code=otp_expired&error_description=x')).toBe(CALLBACK_EXPIRED);
    expect(authUrlError('?error=server_error', '')).toBe(CALLBACK_EXPIRED);
  });
});
