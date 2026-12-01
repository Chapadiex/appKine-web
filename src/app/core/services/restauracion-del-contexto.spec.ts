import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { ContratacionStore } from './contratacion.store';
import { FuncionesIaStore } from './funciones-ia.store';
import { MarcaStore } from './marca.store';
import { SessionService } from './session.service';
import { provideApi } from '../../api/generated/provide-api';

/**
 * Recarga de la pagina con un contexto en el token (27/11/2026): el contexto nace provisorio y
 * solo despues de `/me/contexts` se sabe si el centro esta sin acceso por falta de pago. Los
 * stores atados al contexto esperan a que termine la restauracion para leer una sola vez con el
 * valor final de `soloPago`; en modo solo pago esas lecturas darian 404.
 */
describe('restauracion del contexto al recargar', () => {
  let http: HttpTestingController;
  let session: SessionService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideApi('')],
    });
    http = TestBed.inject(HttpTestingController);
    session = TestBed.inject(SessionService);
    TestBed.inject(ContratacionStore);
    TestBed.inject(FuncionesIaStore);
    TestBed.inject(MarcaStore);
  });

  function recargar(sinAcceso: boolean): void {
    session.iniciarRestauracion();
    TestBed.tick();
    http.expectOne('/api/v1/auth/refresh').flush({
      accessToken: 'jwt-ctx',
      scope: 'context',
      organizationId: 1,
      consultorioId: 10,
    });
    TestBed.tick();
    // Con el contexto provisorio todavia no se lee nada del centro.
    expect(http.match((r) => r.url.startsWith('/api/v1/organizations/1/'))).toEqual([]);
    http.expectOne('/api/v1/me/contexts').flush([
      {
        organizationId: 1,
        consultorioId: 10,
        organizationName: 'Centro',
        consultorioName: 'Sede',
        sinAcceso,
      },
    ]);
    TestBed.tick();
  }

  const lecturas = () =>
    http.match((r) => /\/organizations\/1\/(contratacion|marca|funciones-ia|ia)/.test(r.url));

  it('sin acceso: no lee contratacion, marca ni funciones de IA', () => {
    recargar(true);

    expect(lecturas()).toEqual([]);
    http.verify();
  });

  it('centro normal: cada lectura sale una sola vez al terminar la restauracion', () => {
    recargar(false);

    const urls = lecturas().map((r) => r.request.url);
    expect(urls.filter((u) => u.includes('/contratacion')).length).toBe(1);
    expect(urls.filter((u) => u.includes('/marca')).length).toBe(1);
    expect(urls.filter((u) => /funciones-ia|\/ia/.test(u)).length).toBe(1);
  });
});
