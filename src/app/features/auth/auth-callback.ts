import { Component, inject, signal, type OnInit } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { authUrlError, CALLBACK_EXPIRED } from '../../core/auth/auth-errors';
import { AuthService } from '../../core/auth/auth.service';
import { takeRedirect } from '../../core/auth/pending-redirect';

/** Retorno desde Google o desde el correo de confirmación (flujo PKCE). */
@Component({
  selector: 'app-auth-callback',
  imports: [RouterLink],
  template: `
    <main class="apana-auth-page">
      <div class="apana-auth-card text-center">
        @if (failed(); as message) {
          <section class="apana-card p-4">
            <h1 class="h4">No pudimos completar el ingreso</h1>
            <p>{{ message }}</p>
            <a class="btn btn-primary" routerLink="/auth/ingresar">Volver a ingresar</a>
          </section>
        } @else {
          <div class="spinner-border text-primary" role="status">
            <span class="visually-hidden">Ingresando…</span>
          </div>
        }
      </div>
    </main>
  `,
})
export class AuthCallback implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  /** Mensaje de error, o null mientras se ingresa. */
  protected readonly failed = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    // Supabase puede limpiar la URL al procesarla: primero lo que se leyó al cargar la app.
    const urlError = this.auth.landingError ?? authUrlError(location.search, location.hash);
    await this.auth.ready;
    if (this.auth.isAuthenticated()) {
      await this.router.navigateByUrl(takeRedirect(), { replaceUrl: true });
    } else {
      this.failed.set(urlError ?? CALLBACK_EXPIRED);
    }
  }
}
