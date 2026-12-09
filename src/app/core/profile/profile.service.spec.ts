import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { apiErrorMessage } from '../http-errors';
import { ProfileService } from './profile.service';

describe('ProfileService', () => {
  let signedOut: () => void = () => undefined;
  let service: ProfileService;
  let controller: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: AuthService,
          useValue: {
            onSignedOut: (fn: () => void) => {
              signedOut = fn;
              return () => undefined;
            },
          },
        },
      ],
    });
    service = TestBed.inject(ProfileService);
    controller = TestBed.inject(HttpTestingController);
  });

  afterEach(() => controller.verify());

  it('borra el perfil en memoria al cerrarse la sesión', async () => {
    const loading = service.load();
    controller.expectOne((req) => req.url.endsWith('/me')).flush({ id: 'u1', displayName: 'Ana', preferences: {} });
    await loading;
    expect(service.me()?.id).toBe('u1');
    signedOut();
    expect(service.me()).toBeNull();
  });

  it('muestra el mensaje real si la exportación falla (cuerpo Blob)', async () => {
    const download = service.downloadExport();
    controller
      .expectOne((req) => req.url.endsWith('/me/export'))
      .flush(new Blob([JSON.stringify({ code: 'RATE_LIMITED', message: 'Demasiadas solicitudes, intenta en un momento' })]), {
        status: 429,
        statusText: 'Too Many Requests',
      });
    const error = await download.catch((err: unknown) => err);
    expect(apiErrorMessage(error)).toBe('Demasiadas solicitudes, intenta en un momento');
  });
});
