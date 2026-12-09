import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { authInterceptor, expiredSessionParams } from './auth.interceptor';
import { AuthService } from './auth.service';

describe('authInterceptor', () => {
  let http: HttpClient;
  let controller: HttpTestingController;
  const signOut = vi.fn(async () => undefined);
  const navigate = vi.fn(async () => true);
  let token: string | null = 'token-123';
  const router = { url: '/finanzas?mes=2026-11', navigate };

  beforeEach(() => {
    signOut.mockClear();
    navigate.mockClear();
    token = 'token-123';
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { accessToken: async () => token, signOut } },
        { provide: Router, useValue: router },
      ],
    });
    http = TestBed.inject(HttpClient);
    controller = TestBed.inject(HttpTestingController);
  });

  afterEach(() => controller.verify());

  // El token se resuelve de forma asíncrona antes de enviar la request.
  const flushMicrotasks = () => new Promise((resolve) => setTimeout(resolve));

  it('adjunta el token a las llamadas a nuestra API', async () => {
    const response = firstValueFrom(http.get('/api/me'));
    await flushMicrotasks();
    const req = controller.expectOne('/api/me');
    expect(req.request.headers.get('Authorization')).toBe('Bearer token-123');
    req.flush({});
    await response;
  });

  it('nunca envía el token a otros dominios ni a rutas parecidas', async () => {
    for (const url of ['https://otro.cl/api/me', '/apix/me']) {
      const response = firstValueFrom(http.get(url));
      await flushMicrotasks();
      const req = controller.expectOne(url);
      expect(req.request.headers.has('Authorization')).toBe(false);
      req.flush({});
      await response;
    }
  });

  it('cierra la sesión si la API responde 401', async () => {
    const response = firstValueFrom(http.get('/api/me'));
    await flushMicrotasks();
    controller.expectOne('/api/me').flush({ code: 'UNAUTHORIZED' }, { status: 401, statusText: 'Unauthorized' });
    await expect(response).rejects.toBeTruthy();
    await flushMicrotasks();
    expect(signOut).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(['/auth/ingresar'], {
      queryParams: { volver: '/finanzas?mes=2026-11', sesion: 'expirada' },
    });
  });

  it('no cierra la sesión con otros errores (503, 500, sin conexión)', async () => {
    for (const status of [503, 500, 0, 403]) {
      const response = firstValueFrom(http.get('/api/me'));
      await flushMicrotasks();
      controller.expectOne('/api/me').flush({ code: 'X' }, { status, statusText: 'Error' });
      await expect(response).rejects.toBeTruthy();
    }
    await flushMicrotasks();
    expect(signOut).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('sin sesión, un 401 no se trata como sesión expirada', async () => {
    token = null;
    const response = firstValueFrom(http.get('/api/me'));
    await flushMicrotasks();
    controller.expectOne('/api/me').flush({ code: 'UNAUTHORIZED' }, { status: 401, statusText: 'Unauthorized' });
    await expect(response).rejects.toBeTruthy();
    await flushMicrotasks();
    expect(signOut).not.toHaveBeenCalled();
  });
});

describe('expiredSessionParams', () => {
  it('vuelve a la ruta actual solo si es interna', () => {
    expect(expiredSessionParams('/salud?vista=remedios')).toEqual({ volver: '/salud?vista=remedios', sesion: 'expirada' });
    expect(expiredSessionParams('/')).toEqual({ sesion: 'expirada' });
    expect(expiredSessionParams('/auth/ingresar')).toEqual({ sesion: 'expirada' });
    expect(expiredSessionParams('//malo.cl')).toEqual({ sesion: 'expirada' });
  });
});
