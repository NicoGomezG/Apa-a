import { HttpErrorResponse } from '@angular/common/http';

/** Mensaje para mostrar al usuario a partir de un error de nuestra API. */
export function apiErrorMessage(error: unknown, fallback = 'No pudimos completar la operación. Intenta de nuevo.'): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) return 'No pudimos conectarnos. Revisa tu conexión a internet.';
    const message = (error.error as { message?: unknown } | null)?.message;
    if (typeof message === 'string' && message) return message;
    if (error.status === 429) return 'Hiciste muchas solicitudes seguidas. Espera un momento e intenta de nuevo.';
  }
  return fallback;
}

/**
 * Con `responseType: 'blob'`, el cuerpo de un error llega como Blob y apiErrorMessage no
 * puede leer el mensaje. Devuelve el mismo error con el JSON ya leído (o el original).
 */
export async function withJsonErrorBody(error: unknown): Promise<unknown> {
  if (!(error instanceof HttpErrorResponse) || !(error.error instanceof Blob)) return error;
  try {
    const body: unknown = JSON.parse(await error.error.text());
    return new HttpErrorResponse({
      error: body,
      headers: error.headers,
      status: error.status,
      statusText: error.statusText,
      url: error.url ?? undefined,
    });
  } catch {
    return new HttpErrorResponse({
      error: null,
      headers: error.headers,
      status: error.status,
      statusText: error.statusText,
      url: error.url ?? undefined,
    });
  }
}
