import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { Session, User } from '@supabase/supabase-js';
import { SUPABASE } from '../supabase';
import { authErrorMessage, authUrlError } from './auth-errors';

export type AuthResult = { ok: true } | { ok: false; message: string };

const failure = (error: Parameters<typeof authErrorMessage>[0]): AuthResult => ({
  ok: false,
  message: authErrorMessage(error),
});

const RECOVERY_KEY = 'apana.recuperando';
/** Cuánto dura el permiso para cambiar la contraseña tras abrir el enlace del correo. */
export const RECOVERY_TTL_MS = 15 * 60 * 1000;

/** Vencimiento guardado (ms) o null si no hay, no se entiende o ya pasó. */
export function parseRecoveryExpiry(raw: string | null, now = Date.now()): number | null {
  const until = Number(raw);
  return raw && Number.isFinite(until) && until > now ? until : null;
}

function readRecovering(): number | null {
  try {
    return parseRecoveryExpiry(sessionStorage.getItem(RECOVERY_KEY));
  } catch {
    return null;
  }
}

/** Entra solo con Google: no tiene contraseña creada. */
export function isGoogleOnly(user: Pick<User, 'app_metadata'> | null | undefined): boolean {
  if (!user) return false;
  const providers = (user.app_metadata['providers'] as unknown[] | undefined) ?? [];
  return user.app_metadata.provider === 'google' && !providers.includes('email');
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  /**
   * Error que traía la URL al cargar la app (p. ej. /auth/callback?error=access_denied).
   * Se lee antes de que Supabase procese la URL.
   */
  readonly landingError =
    typeof location !== 'undefined' && location.pathname.startsWith('/auth/')
      ? authUrlError(location.search, location.hash)
      : null;

  private readonly supabase = inject(SUPABASE);
  private readonly router = inject(Router);

  private readonly sessionState = signal<Session | null>(null);
  readonly session = this.sessionState.asReadonly();
  readonly isAuthenticated = computed(() => this.sessionState() !== null);
  readonly email = computed(() => this.sessionState()?.user.email ?? null);
  readonly googleOnly = computed(() => isGoogleOnly(this.sessionState()?.user));
  private readonly initializedState = signal(false);
  readonly initialized = this.initializedState.asReadonly();

  private readonly signedOutListeners = new Set<() => void>();

  /** Se resuelve cuando ya se sabe si hay sesión (incluye el canje de ?code= de OAuth). */
  readonly ready: Promise<void>;

  /**
   * true solo si se llegó desde el enlace de recuperación del correo (evento PASSWORD_RECOVERY).
   * Cambiar la contraseña exige esto: con la sesión abierta no basta. Se guarda en sessionStorage
   * para sobrevivir una recarga de /auth/nueva-clave en la misma pestaña, con vencimiento
   * (RECOVERY_TTL_MS): pasado ese plazo hay que pedir otro enlace.
   */
  private readonly recoveringUntil = signal<number | null>(readRecovering());
  readonly recovering = computed(() => {
    const until = this.recoveringUntil();
    return until !== null && until > Date.now();
  });

  constructor() {
    this.ready = this.supabase.auth.getSession().then(({ data }) => {
      this.sessionState.set(data.session);
      this.initializedState.set(true);
    });

    this.supabase.auth.onAuthStateChange((event, session) => {
      this.sessionState.set(session);
      if (event === 'PASSWORD_RECOVERY') {
        this.setRecovering(true);
        void this.router.navigateByUrl('/auth/nueva-clave');
      } else if (event === 'SIGNED_OUT') {
        this.setRecovering(false);
        this.notifySignedOut();
      }
    });
  }

  /**
   * Avisa cuando se cierra la sesión (botón, 401 de la API, token que no se pudo renovar o
   * cuenta eliminada) para que cada servicio borre lo que tiene en memoria.
   * Devuelve una función para dejar de escuchar.
   */
  onSignedOut(listener: () => void): () => void {
    this.signedOutListeners.add(listener);
    return () => this.signedOutListeners.delete(listener);
  }

  private notifySignedOut(): void {
    for (const listener of [...this.signedOutListeners]) {
      try {
        listener();
      } catch {
        // Un servicio que falla al limpiar no debe impedir que los demás limpien.
      }
    }
  }

  async accessToken(): Promise<string | null> {
    // getSession renueva el token si está por expirar.
    const { data } = await this.supabase.auth.getSession();
    return data.session?.access_token ?? null;
  }

  async signIn(email: string, password: string): Promise<AuthResult> {
    const { error } = await this.supabase.auth.signInWithPassword({ email, password });
    return error ? failure(error) : { ok: true };
  }

  /**
   * Con "Confirm email" apagado en Supabase, la respuesta trae sesión y la persona queda dentro.
   * Si viene sin sesión (confirmación activa o correo ya registrado) hay que mostrar "revisa tu correo".
   */
  async signUp(email: string, password: string, fullName: string): Promise<AuthResult & { signedIn?: boolean }> {
    const { data, error } = await this.supabase.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName },
        emailRedirectTo: `${location.origin}/auth/callback`,
      },
    });
    if (error) return failure(error);
    if (data.session) this.sessionState.set(data.session);
    return { ok: true, signedIn: data.session !== null };
  }

  async signInWithGoogle(): Promise<AuthResult> {
    const { error } = await this.supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${location.origin}/auth/callback` },
    });
    return error ? failure(error) : { ok: true };
  }

  async sendPasswordReset(email: string): Promise<AuthResult> {
    const { error } = await this.supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${location.origin}/auth/nueva-clave`,
    });
    return error ? failure(error) : { ok: true };
  }

  /** Solo desde el enlace de recuperación (ver `recovering`). */
  async updatePassword(password: string): Promise<AuthResult> {
    const until = this.recoveringUntil();
    if (until === null || until <= Date.now()) {
      this.setRecovering(false);
      return { ok: false, message: 'Para cambiar tu contraseña, pide el enlace por correo.' };
    }
    const { error } = await this.supabase.auth.updateUser({ password });
    if (error) return failure(error);
    this.setRecovering(false);
    return { ok: true };
  }

  private setRecovering(value: boolean): void {
    const until = value ? Date.now() + RECOVERY_TTL_MS : null;
    this.recoveringUntil.set(until);
    try {
      if (until !== null) sessionStorage.setItem(RECOVERY_KEY, String(until));
      else sessionStorage.removeItem(RECOVERY_KEY);
    } catch {
      // Sin almacenamiento: vale solo mientras no se recargue la página.
    }
  }

  async signOut(): Promise<void> {
    // scope 'local': cierra este dispositivo aunque el servidor no responda.
    try {
      await this.supabase.auth.signOut({ scope: 'local' });
    } finally {
      this.sessionState.set(null);
      // Supabase también emite SIGNED_OUT; limpiar dos veces no hace daño.
      this.notifySignedOut();
    }
  }
}
