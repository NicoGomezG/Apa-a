import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { environment } from '../../../environments/environment.generated';
import { safeRedirect } from './auth.guards';
import { AuthService } from './auth.service';

const isApiRequest = (url: string) => url === environment.apiUrl || url.startsWith(`${environment.apiUrl}/`);

/** Query params del login tras una sesión expirada: vuelve a donde estaba (si es seguro). */
export function expiredSessionParams(currentUrl: string): Record<string, string> {
  const volver = safeRedirect(currentUrl, '');
  return volver && volver !== '/' ? { volver, sesion: 'expirada' } : { sesion: 'expirada' };
}

/** Adjunta el token de sesión SOLO a nuestra API; nunca a otros dominios. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!isApiRequest(req.url)) return next(req);

  const auth = inject(AuthService);
  const router = inject(Router);

  return from(auth.accessToken()).pipe(
    switchMap((token) =>
      next(token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req).pipe(
        catchError((error: unknown) => {
          // Solo un 401 significa sesión inválida. Un 503 (no se pudo verificar) u otro
          // error no debe sacar a nadie de la app.
          if (token && error instanceof HttpErrorResponse && error.status === 401) {
            const queryParams = expiredSessionParams(router.url);
            void auth.signOut().then(() => router.navigate(['/auth/ingresar'], { queryParams }));
          }
          return throwError(() => error);
        }),
      ),
    ),
  );
};
