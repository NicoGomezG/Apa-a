import { createRemoteJWKSet, errors, jwtVerify, type JWTPayload } from 'jose';
import type { Env } from '../../config/env.js';

export interface AuthUser {
  id: string;
  email: string | null;
  // Nombre que viene de Google u otro proveedor, si existe. Solo se usa como
  // valor inicial del perfil.
  suggestedName: string | null;
}

export type TokenVerifier = (token: string) => Promise<AuthUser>;

/** El token en sí no sirve (mal firmado, expirado, otro rol…): la respuesta es 401. */
export class InvalidTokenError extends Error {}

// Errores de jose que culpan al token. Los demás (JWKS caído, timeout, red) no son culpa
// de la persona: responder 401 la sacaría de la app sin motivo.
const TOKEN_ERROR_CODES = new Set([
  'ERR_JWT_CLAIM_VALIDATION_FAILED',
  'ERR_JWT_EXPIRED',
  'ERR_JWT_INVALID',
  'ERR_JWS_INVALID',
  'ERR_JWS_SIGNATURE_VERIFICATION_FAILED',
  'ERR_JOSE_ALG_NOT_ALLOWED',
  'ERR_JOSE_NOT_SUPPORTED',
  'ERR_JWKS_NO_MATCHING_KEY',
  'ERR_JWKS_MULTIPLE_MATCHING_KEYS',
]);

/** true si el error significa "token inválido" (401); false si no se pudo verificar (503). */
export function isInvalidTokenError(err: unknown): boolean {
  if (err instanceof InvalidTokenError) return true;
  const code = (err as { code?: unknown } | null)?.code;
  return err instanceof errors.JOSEError && typeof code === 'string' && TOKEN_ERROR_CODES.has(code);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function payloadToUser(payload: JWTPayload): AuthUser {
  if (typeof payload.sub !== 'string' || !UUID.test(payload.sub)) {
    throw new InvalidTokenError('token without a valid subject');
  }
  // Supabase emite tokens anónimos con `role: anon`; solo aceptamos usuarios autenticados.
  if (payload['role'] !== 'authenticated') {
    throw new InvalidTokenError('token is not for an authenticated user');
  }
  const metadata = (payload['user_metadata'] ?? {}) as Record<string, unknown>;
  const name = metadata['full_name'] ?? metadata['name'];
  return {
    id: payload.sub,
    email: typeof payload['email'] === 'string' ? payload['email'] : null,
    suggestedName: typeof name === 'string' && name.trim() ? name.trim().slice(0, 80) : null,
  };
}

/**
 * Valida los access tokens de Supabase Auth.
 * - Proyectos con claves de firma asimétricas: JWKS público del proyecto.
 * - Proyectos con el secreto HS256 heredado: SUPABASE_JWT_SECRET.
 */
export function createSupabaseTokenVerifier(env: Env): TokenVerifier {
  const issuer = `${env.SUPABASE_URL.replace(/\/$/, '')}/auth/v1`;
  const options = { issuer, audience: 'authenticated' };

  if (env.SUPABASE_JWT_SECRET) {
    const secret = new TextEncoder().encode(env.SUPABASE_JWT_SECRET);
    return async (token) => {
      const { payload } = await jwtVerify(token, secret, { ...options, algorithms: ['HS256'] });
      return payloadToUser(payload);
    };
  }

  const jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
  return async (token) => {
    const { payload } = await jwtVerify(token, jwks, { ...options, algorithms: ['ES256', 'RS256'] });
    return payloadToUser(payload);
  };
}
