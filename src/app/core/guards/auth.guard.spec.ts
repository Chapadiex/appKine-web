import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  RouterStateSnapshot,
  UrlTree,
  provideRouter,
} from '@angular/router';

import { signal } from '@angular/core';
import { Observable, firstValueFrom, from, isObservable, of } from 'rxjs';

import type { MisTerminosResponse } from '../../api/generated/model/mis-terminos-response';
import { TerminosPendientesStore } from '../services/terminos-pendientes.store';

import { authGuard } from './auth.guard';
import { contextGuard } from './context.guard';
import { primerosPasosGuard } from './primeros-pasos.guard';
import { DATA_PRECARGA_DE_DATOS } from './tras-restaurar-sesion';
import { DiaDeLaSede } from '../services/dia-de-la-sede';
import { SessionService } from '../services/session.service';
import { fijarReloj, soltarReloj } from '../testing/reloj';
import { provideApi } from '../../api/generated/provide-api';

/**
 * Verifica los guards de sesion y de contexto (AKINE-01.02).
 *
 * <p>Se prueba a donde empujan, no que "protejan": son UX. El backend rechaza igual a
 * quien llegue por URL directa, y ninguna aserto de este archivo es una garantia de
 * seguridad.
 */
describe('guards de sesión', () => {
  let session: SessionService;
  let httpMock: HttpTestingController;
  // Términos ya leídos y aceptados: el guard decide en el acto, como en la app.
  const terminos = signal<MisTerminosResponse | null>({ pendiente: false });

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideApi(''),
        provideRouter([]),
        { provide: TerminosPendientesStore, useValue: { terminos, pendiente: () => of(false) } },
      ],
    });

    session = TestBed.inject(SessionService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  describe('authGuard', () => {
    it('sin sesión manda al login recordando a donde queria ir', () => {
      const resultado = correr(authGuard, '/organizacion/1/suscripcion');

      expect(resultado).toBeInstanceOf(UrlTree);
      const url = (resultado as UrlTree).toString();
      expect(url).toContain('/auth/ingresar');
      // Sin esto el usuario vuelve a la home y tiene que buscar de nuevo donde estaba.
      expect(url).toContain('volverA=%2Forganizacion%2F1%2Fsuscripcion');
    });

    it('con sesión sin contexto deja pasar: eso lo decide contextGuard', () => {
      autenticar('pre_context');

      expect(correr(authGuard, '/seleccionar-contexto')).toBe(true);
    });

    it('con sesión activa deja pasar', () => {
      autenticar('context');

      expect(correr(authGuard, '/organizacion')).toBe(true);
    });

    it('con los términos vigentes sin aceptar manda a aceptarlos, recordando a dónde iba', () => {
      autenticar('context');
      terminos.set({ pendiente: true, versionVigente: '2026-11-19' });

      const resultado = correr(authGuard, '/organizacion');

      expect(resultado).toBeInstanceOf(UrlTree);
      const url = (resultado as UrlTree).toString();
      expect(url).toContain('/auth/aceptar-terminos');
      expect(url).toContain('volverA=%2Forganizacion');
      terminos.set({ pendiente: false });
    });
  });

  describe('primerosPasosGuard con el centro sin acceso (solo pago)', () => {
    function entrarSoloPago(): void {
      // El login descarta los contextos conocidos: se listan y se vuelve a elegir, como el selector.
      autenticar('pre_context');
      session.cargarContextos().subscribe();
      httpMock
        .expectOne('/api/v1/me/contexts')
        .flush([
          { organizationId: 1, consultorioId: 10, organizationName: 'Centro', sinAcceso: true },
        ]);
      session.seleccionarContexto(1, 10).subscribe();
      httpMock.expectOne('/api/v1/auth/context').flush({
        accessToken: 'jwt-ctx',
        scope: 'context',
        organizationId: 1,
        consultorioId: 10,
      });
    }

    it('confina cualquier pantalla a Suscripcion, sin pedir nada al servidor', async () => {
      entrarSoloPago();

      const resultado = await resolver(correr(primerosPasosGuard, '/agenda'));

      expect(resultado).toBeInstanceOf(UrlTree);
      expect((resultado as UrlTree).toString()).toBe('/organizacion/suscripcion');
      // afterEach verifica que no salio ninguna otra peticion (permisos, contratacion).
    });

    it('deja abrir Suscripcion, tambien con el retorno de Mercado Pago', async () => {
      entrarSoloPago();

      expect(await resolver(correr(primerosPasosGuard, '/organizacion/suscripcion?pago=abc'))).toBe(
        true,
      );
    });
  });

  describe('contextGuard', () => {
    it('sin contexto elegido manda al selector', () => {
      autenticar('pre_context');

      const resultado = correr(contextGuard, '/organizacion');

      expect(resultado).toBeInstanceOf(UrlTree);
      const url = (resultado as UrlTree).toString();
      // Con pre_context ningun endpoint de negocio responde: montar la pantalla solo
      // sirve para llenarla de 403 missing-tenant-context.
      expect(url).toContain('/seleccionar-contexto');
      expect(url).toContain('volverA=%2Forganizacion');
    });

    it('sin sesión manda al login, no al selector', () => {
      const resultado = correr(contextGuard, '/organizacion');

      expect((resultado as UrlTree).toString()).toContain('/auth/ingresar');
    });

    it('con contexto activo deja pasar sin esperar la zona, y corrige el default cuando llega', () => {
      // 00:25 UTC del 10/10 con el navegador en UTC: en Cordoba siguen siendo las 21:25 del 09/10.
      fijarReloj('2026-10-10T00:25:00Z', { navegadorEnUtc: true });
      try {
        autenticar('context');
        const dia = TestBed.inject(DiaDeLaSede);

        // No bloquea: deja pasar en el acto y, mientras tanto, "hoy" es el del navegador.
        expect(correr(contextGuard, '/organizacion')).toBe(true);
        expect(dia.hoy()).toBe('2026-10-10');
        let fecha = dia.hoy();
        TestBed.runInInjectionContext(() =>
          dia.alinear(
            () => fecha,
            (hoy) => (fecha = hoy),
          ),
        );

        httpMock
          .expectOne((req) => req.url === '/api/v1/organizations/1/consultorios')
          .flush({ content: [{ id: 10, timezone: 'America/Argentina/Cordoba' }] });

        expect(dia.hoy()).toBe('2026-10-09');
        expect(fecha).toBe('2026-10-09');
      } finally {
        soltarReloj();
      }
    });

    it('sin la sede en el listado cae a la zona de la organización, y un error no rompe nada', () => {
      autenticar('context');

      expect(correr(contextGuard, '/organizacion')).toBe(true);
      // Una segunda navegacion con la carga en vuelo no la repite.
      expect(correr(contextGuard, '/organizacion')).toBe(true);
      httpMock
        .expectOne((req) => req.url === '/api/v1/organizations/1/consultorios')
        .flush({ content: [] });
      httpMock
        .expectOne('/api/v1/organizations/1')
        .flush(null, { status: 500, statusText: 'Server Error' });

      expect(TestBed.inject(DiaDeLaSede).zona()).toBe('');
    });
  });

  // El arranque ya no espera la restauracion de la sesion (AKINE-LCP): la esperan los guards.
  describe('con la restauracion del arranque en vuelo', () => {
    it('authGuard espera el refresh en vez de mandar al login a quien tiene sesión', () => {
      session.iniciarRestauracion();
      const resultados: unknown[] = [];

      observar(correr(authGuard, '/agenda')).subscribe((r) => resultados.push(r));
      expect(resultados).toEqual([]);

      httpMock
        .expectOne('/api/v1/auth/refresh')
        .flush({ accessToken: 'jwt-restaurado', scope: 'pre_context' });

      expect(resultados).toEqual([true]);
    });

    it('contextGuard decide con los nombres ya rehidratados, no antes', () => {
      session.iniciarRestauracion();
      const resultados: unknown[] = [];

      observar(correr(contextGuard, '/agenda')).subscribe((r) => resultados.push(r));
      httpMock.expectOne('/api/v1/auth/refresh').flush({
        accessToken: 'jwt-ctx',
        scope: 'context',
        organizationId: 1,
        consultorioId: 10,
      });
      expect(resultados).toEqual([]);

      httpMock.expectOne('/api/v1/me/contexts').flush([]);
      expect(resultados).toEqual([true]);

      // Recien con el contexto resuelto dispara la zona de la sede, y no la espera para decidir.
      httpMock
        .expectOne((req) => req.url === '/api/v1/organizations/1/consultorios')
        .flush({ content: [{ id: 10, timezone: 'America/Argentina/Cordoba' }] });
      expect(TestBed.inject(DiaDeLaSede).zona()).toBe('America/Argentina/Cordoba');
    });

    it('sin cookie, terminada la restauracion, manda al login', () => {
      session.iniciarRestauracion();
      const resultados: unknown[] = [];

      observar(correr(authGuard, '/agenda')).subscribe((r) => resultados.push(r));
      httpMock
        .expectOne('/api/v1/auth/refresh')
        .flush(
          { type: 'https://akine.app/problems/invalid-refresh' },
          { status: 401, statusText: 'Unauthorized' },
        );

      expect(resultados).toHaveLength(1);
      expect((resultados[0] as UrlTree).toString()).toContain('/auth/ingresar');
    });

    it('mientras espera, precarga el componente de la pantalla de destino y sus datos', () => {
      session.iniciarRestauracion();
      const cargarPantalla = vi.fn(() => Promise.resolve(class {}));
      const precargarDatos = vi.fn();
      const pantalla = {
        routeConfig: {
          loadComponent: cargarPantalla,
          data: { [DATA_PRECARGA_DE_DATOS]: precargarDatos },
        },
        firstChild: null,
      };
      const destino = {
        routeConfig: null,
        firstChild: pantalla,
      } as unknown as ActivatedRouteSnapshot;

      observar(
        TestBed.runInInjectionContext(() =>
          authGuard(
            {} as ActivatedRouteSnapshot,
            {
              url: '/agenda',
              root: destino,
            } as RouterStateSnapshot,
          ),
        ),
      ).subscribe();

      // Adelanta el import que el router haria despues de los guards: no decide nada.
      expect(cargarPantalla).toHaveBeenCalledTimes(1);
      // Y la consulta principal de la pantalla, con su snapshot (AKINE-LCP).
      expect(precargarDatos).toHaveBeenCalledExactlyOnceWith(pantalla);
      httpMock
        .expectOne('/api/v1/auth/refresh')
        .flush({ accessToken: 'jwt-restaurado', scope: 'pre_context' });
    });

    it('sin restauracion en vuelo no precarga nada: el router lo hace a su tiempo', () => {
      const cargarPantalla = vi.fn(() => Promise.resolve(class {}));
      const destino = {
        firstChild: { routeConfig: { loadComponent: cargarPantalla }, firstChild: null },
      } as unknown as ActivatedRouteSnapshot;

      TestBed.runInInjectionContext(() =>
        authGuard(
          {} as ActivatedRouteSnapshot,
          {
            url: '/agenda',
            root: destino,
          } as RouterStateSnapshot,
        ),
      );

      expect(cargarPantalla).not.toHaveBeenCalled();
    });
  });

  // --- Ayudas ----------------------------------------------------------------------

  function observar(resultado: unknown): Observable<unknown> {
    expect(isObservable(resultado)).toBe(true);
    return resultado as Observable<unknown>;
  }

  /** Autentica de verdad, contra el flujo real, para no falsear el estado del servicio. */
  function autenticar(scope: 'pre_context' | 'context'): void {
    session.login('kine@akine.test', 'clave-sintetica').subscribe();
    httpMock.expectOne('/api/v1/auth/login').flush({ accessToken: 'jwt', scope: 'pre_context' });

    if (scope === 'context') {
      session.seleccionarContexto(1, 10).subscribe();
      httpMock.expectOne('/api/v1/auth/context').flush({
        accessToken: 'jwt-ctx',
        scope: 'context',
        organizationId: 1,
        consultorioId: 10,
      });
    }
  }

  function correr(
    guard: typeof authGuard | typeof primerosPasosGuard,
    url: string,
  ): boolean | UrlTree | Promise<boolean | UrlTree> {
    return TestBed.runInInjectionContext(() =>
      guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
    ) as boolean | UrlTree;
  }
});

/** El guard devuelve el resultado directo o diferido segun si la sesion se esta restaurando. */
function resolver<T>(r: T | Observable<T> | Promise<T>): Promise<T> {
  return isObservable(r) ? firstValueFrom(r) : firstValueFrom(from(Promise.resolve(r)));
}
