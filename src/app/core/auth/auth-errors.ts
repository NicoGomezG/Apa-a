import type { AuthError } from '@supabase/supabase-js';

export const NETWORK_ERROR_MESSAGE = 'No pudimos conectarnos. Revisa tu conexión a internet.';

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'El correo o la contraseña no coinciden.',
  email_not_confirmed: 'Todavía no confirmas tu correo. Revisa tu bandeja de entrada.',
  user_already_exists: 'Ya existe una cuenta con ese correo.',
  email_exists: 'Ya existe una cuenta con ese correo.',
  weak_password: 'La contraseña es muy débil. Usa al menos 8 caracteres y combina letras y números.',
  same_password: 'La nueva contraseña debe ser distinta de la anterior.',
  over_request_rate_limit: 'Demasiados intentos. Espera un momento y vuelve a intentarlo.',
  over_email_send_rate_limit: 'Ya te enviamos un correo hace poco. Espera unos minutos antes de pedir otro.',
  email_address_invalid: 'Ese correo no parece válido.',
  validation_failed: 'Revisa el correo y la contraseña: algún dato no es válido.',
  signup_disabled: 'El registro está deshabilitado por ahora.',
  email_provider_disabled: 'Por ahora no se puede entrar con correo y contraseña.',
  provider_disabled: 'Esa forma de ingresar no está disponible por ahora.',
  user_banned: 'Esta cuenta está bloqueada. Escríbenos si crees que es un error.',
  session_expired: 'Tu sesión expiró. Vuelve a ingresar.',
  flow_state_expired: 'El enlace expiró. Pide uno nuevo.',
  otp_expired: 'El enlace expiró. Pide uno nuevo.',
};

type AuthErrorLike = Partial<Pick<AuthError, 'code' | 'name' | 'status'>>;

export function authErrorMessage(error: AuthErrorLike | null | undefined): string {
  if (error?.code && MESSAGES[error.code]) return MESSAGES[error.code]!;
  // Sin respuesta del servidor (sin internet, Supabase caído): supabase-js usa status 0.
  if (error?.name === 'AuthRetryableFetchError' || error?.status === 0) return NETWORK_ERROR_MESSAGE;
  return 'No pudimos completar la operación. Intenta de nuevo.';
}

export const CALLBACK_CANCELLED = 'Cancelaste el ingreso con Google.';
export const CALLBACK_EXPIRED =
  'El enlace expiró o ya se usó. Si lo abriste en otro navegador, ábrelo en el mismo donde lo pediste.';

/**
 * Error que Supabase deja en la URL al volver de Google o de un enlace del correo
 * (`?error=…&error_description=…`, o en el hash). null si la URL no trae error.
 */
export function authUrlError(search: string, hash: string): string | null {
  for (const raw of [search, hash]) {
    const params = new URLSearchParams(raw.replace(/^[?#]/, ''));
    const error = params.get('error');
    const code = params.get('error_code');
    if (!error && !code) continue;
    return error === 'access_denied' && code !== 'otp_expired' ? CALLBACK_CANCELLED : CALLBACK_EXPIRED;
  }
  return null;
}
