import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { SubscriptionPage } from './subscription-page';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { provideApi } from '../../../../api/generated/provide-api';
import { PlanesService } from '../../../../api/generated/api/planes.service';
import { TerminosPendientesStore } from '../../../../core/services/terminos-pendientes.store';
import { EMPTY, of } from 'rxjs';

const URL_SUSCRIPCION = '/api/v1/organizations/1/subscription';
const URL_HISTORICO = '/api/v1/organizations/1/subscription/transitions?size=20';

const SUSCRIPCION_ACTIVA = {
  id: 1,
  organizationId: 1,
  planCode: 'BASE',
  planName: 'Inicial',
  status: 'ACTIVA',
  startedAt: '2026-01-15T13:45:00Z',
  version: 0,
  allowedTargets: ['SUSPENDIDA', 'CANCELADA'],
  limits: [
    { code: 'MAX_CONSULTORIOS', currentUsage: 2, limitValue: 3, exceeded: false },
    { code: 'MAX_PROFESIONALES', currentUsage: 2, exceeded: false },
  ],
};

/**
 * Spec de la pantalla de suscripcion (AKINE-01.01).
 *
 * <p>El caso que mas importa es SUSPENDIDA: el motivo <b>no viaja en la suscripcion</b> y
 * hay que sacarlo del historico. Se cubre tanto el camino en que el historico responde como
 * aquel en que falla, porque no poder recuperar una frase no puede dejar la pantalla en
 * blanco.
 */
describe('SubscriptionPage', () => {
  // Stubs mutables: cada test elige el catalogo y los terminos antes de crear la pantalla.
  const planes: { listPlans: () => unknown } = { listPlans: () => of([]) };
  const terminos = signal<object | null>(null);
  let httpMock: HttpTestingController;
  let tenantContext: TenantContextStore;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SubscriptionPage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
        // Catalogo y terminos (21/11/2026): sus lecturas no son de este spec.
        { provide: PlanesService, useValue: planes },
        {
          provide: TerminosPendientesStore,
          useValue: { terminos, cargar: () => EMPTY },
        },
      ],
    }).compileComponents();

    planes.listPlans = () => of([]);
    terminos.set(null);
    httpMock = TestBed.inject(HttpTestingController);
    tenantContext = TestBed.inject(TenantContextStore);
  });

  // La tarjeta del debito automatico (contrato 0.211.0) pide el suyo al montarse: no es de este spec.
  afterEach(() => {
    httpMock
      .match((r) => r.url.endsWith('/debito-automatico'))
      .filter((r) => !r.cancelled)
      .forEach((r) => r.flush({ status: 404 }, { status: 404, statusText: 'Not Found' }));
    httpMock.verify();
  });

  it('sin contexto elegido no pide nada y ofrece ir a elegirlo', () => {
    const fixture = TestBed.createComponent(SubscriptionPage);
    fixture.detectChanges();

    expect(texto(fixture)).toContain('Todavía no elegiste un contexto');
    httpMock.expectNone(() => true);
  });

  it('en un centro sin acceso (solo pago) muestra el pago y no pide nada mas', () => {
    let catalogos = 0;
    planes.listPlans = () => {
      catalogos++;
      return of([]);
    };
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro',
      consultorioId: 10,
      soloPago: true,
    });
    const fixture = TestBed.createComponent(SubscriptionPage);
    fixture.detectChanges();

    // Solo la pantalla de pago: ni suscripcion, ni catalogo, ni historico (todo eso da 404).
    expect(fixture.nativeElement.querySelector('app-pago-de-suscripcion')).not.toBeNull();
    expect(catalogos).toBe(0);
    httpMock.expectNone((r) => r.url === URL_SUSCRIPCION);
    // Las dos lecturas del propio bloque de pago salen de todas formas.
    httpMock.expectOne((r) => r.url === `${URL_SUSCRIPCION}/cotizacion`).flush({ meses: 1 });
    httpMock.expectOne((r) => r.url === `${URL_SUSCRIPCION}/pagos`).flush([]);
  });

  it('muestra el estado de carga antes de la respuesta', () => {
    seleccionar();
    const fixture = TestBed.createComponent(SubscriptionPage);
    fixture.detectChanges();

    expect(texto(fixture)).toContain('Cargando la suscripción');
    httpMock.expectOne(URL_SUSCRIPCION).flush(SUSCRIPCION_ACTIVA);
  });

  it('con la suscripción ACTIVA muestra plan y limites con su uso, sin pedir el historico', async () => {
    seleccionar();
    const fixture = await cargarCon(SUSCRIPCION_ACTIVA);

    expect(texto(fixture)).toContain('Activa');
    expect(texto(fixture)).toContain('Inicial');
    // Los codigos tecnicos no se muestran crudos.
    expect(texto(fixture)).toContain('Sedes habilitadas');
    expect(texto(fixture)).toContain('Profesionales');
    // Un limite sin limitValue es ilimitado, no cero.
    expect(texto(fixture)).toContain('Sin tope');
    // El historico solo se consulta cuando hace falta el motivo de una suspension.
    httpMock.expectNone(URL_HISTORICO);
  });

  it('marca el limite excedido', async () => {
    seleccionar();
    const fixture = await cargarCon({
      ...SUSCRIPCION_ACTIVA,
      limits: [{ code: 'MAX_CONSULTORIOS', currentUsage: 4, limitValue: 3, exceeded: true }],
    });

    expect(fixture.nativeElement.querySelector('.excedido')).toBeTruthy();
  });

  it('sin limites declarados lo dice, en vez de mostrar una lista vacía', async () => {
    seleccionar();
    const fixture = await cargarCon({ ...SUSCRIPCION_ACTIVA, limits: [] });

    expect(texto(fixture)).toContain('Este plan no declara límites');
    expect(fixture.nativeElement.querySelector('.limites-lista')).toBeNull();
  });

  it('con la suscripción SUSPENDIDA muestra el motivo del historico y avisa de solo lectura', async () => {
    seleccionar();
    const fixture = TestBed.createComponent(SubscriptionPage);
    fixture.detectChanges();

    httpMock.expectOne(URL_SUSCRIPCION).flush({ ...SUSCRIPCION_ACTIVA, status: 'SUSPENDIDA' });
    await fixture.whenStable();

    httpMock.expectOne(URL_HISTORICO).flush({
      content: [
        { id: 3, toStatus: 'SUSPENDIDA', reason: 'Falta de pago de tres periodos' },
        { id: 1, toStatus: 'ACTIVA' },
      ],
      page: 0,
      size: 20,
      totalElements: 2,
      totalPages: 1,
    });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(texto(fixture)).toContain('Falta de pago de tres periodos');
    expect(texto(fixture)).toContain('solo lectura');
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeTruthy();
  });

  it('si el historico falla igual se pinta la suscripción, sin el motivo', async () => {
    seleccionar();
    const fixture = TestBed.createComponent(SubscriptionPage);
    fixture.detectChanges();

    httpMock.expectOne(URL_SUSCRIPCION).flush({ ...SUSCRIPCION_ACTIVA, status: 'SUSPENDIDA' });
    await fixture.whenStable();

    httpMock
      .expectOne(URL_HISTORICO)
      .flush(
        { type: 'https://akine.app/problems/forbidden' },
        { status: 403, statusText: 'Forbidden' },
      );
    await fixture.whenStable();
    fixture.detectChanges();

    expect(texto(fixture)).toContain('No pudimos recuperar el motivo');
    // Lo importante -que esta suspendida y que es solo lectura- se muestra igual.
    expect(texto(fixture)).toContain('solo lectura');
    expect(texto(fixture)).toContain('Inicial');
  });

  it('con la suscripción CANCELADA lo dice como estado final', async () => {
    seleccionar();
    const fixture = await cargarCon({ ...SUSCRIPCION_ACTIVA, status: 'CANCELADA' });

    expect(texto(fixture)).toContain('Suscripción cancelada');
    expect(texto(fixture)).toContain('estado final');
  });

  it('un fallo de red se muestra como alerta con reintento', async () => {
    seleccionar();
    const fixture = TestBed.createComponent(SubscriptionPage);
    fixture.detectChanges();

    httpMock
      .expectOne(URL_SUSCRIPCION)
      .error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(texto(fixture)).toContain('No se pudo contactar al servidor');
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeTruthy();

    fixture.nativeElement
      .querySelector('button:not(.ayuda-contextual__boton):not(.ayuda-contextual__cerrar)')
      ?.click();
    fixture.detectChanges();
    httpMock.expectOne(URL_SUSCRIPCION).flush(SUSCRIPCION_ACTIVA);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(texto(fixture)).toContain('Activa');
  });

  it('un 403 de administracion explica el permiso, no habla de sesión', async () => {
    seleccionar();
    const fixture = TestBed.createComponent(SubscriptionPage);
    fixture.detectChanges();

    httpMock
      .expectOne(URL_SUSCRIPCION)
      .flush(
        { type: 'https://akine.app/problems/forbidden' },
        { status: 403, statusText: 'Forbidden' },
      );
    await fixture.whenStable();
    fixture.detectChanges();

    // Es informativo, no una falla: sin rojo, sin reintento, y dice a quien pedir el permiso.
    expect(texto(fixture)).toContain('El plan y los pagos los ve quien administra el centro');
    expect(texto(fixture)).toContain('Ver los datos y la suscripción del centro');
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[role="status"]')).toBeTruthy();
    expect(texto(fixture)).not.toContain('Reintentar');
    expect(texto(fixture)).not.toContain('No pudimos leer la suscripción');
  });

  it('sin permiso sobre el plan igual muestra los términos de la cuenta', async () => {
    terminos.set({ versionVigente: '2026-11-20', pendiente: true });
    seleccionar();
    const fixture = TestBed.createComponent(SubscriptionPage);
    fixture.detectChanges();

    httpMock
      .expectOne(URL_SUSCRIPCION)
      .flush(
        { type: 'https://akine.app/problems/forbidden' },
        { status: 403, statusText: 'Forbidden' },
      );
    await fixture.whenStable();
    fixture.detectChanges();

    // Los terminos son de la cuenta, no del plan: no dependen de `tenant:read`.
    expect(texto(fixture)).toContain('Términos y condiciones');
    expect(texto(fixture)).toContain('2026-11-20');
    expect(fixture.nativeElement.querySelector('a[href="/auth/aceptar-terminos"]')).toBeTruthy();
  });

  it('un missing-tenant-context ofrece elegir contexto en vez de reintentar', async () => {
    seleccionar();
    const fixture = TestBed.createComponent(SubscriptionPage);
    fixture.detectChanges();

    httpMock
      .expectOne(URL_SUSCRIPCION)
      .flush(
        { type: 'https://akine.app/problems/missing-tenant-context' },
        { status: 403, statusText: 'Forbidden' },
      );
    await fixture.whenStable();
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        'button:not(.ayuda-contextual__boton):not(.ayuda-contextual__cerrar)',
      ),
    ).toBeNull();
    expect(fixture.nativeElement.querySelector('a[href="/seleccionar-contexto"]')).toBeTruthy();
  });

  it('un 404 no distingue inexistente de ajena', async () => {
    seleccionar();
    const fixture = TestBed.createComponent(SubscriptionPage);
    fixture.detectChanges();

    httpMock
      .expectOne(URL_SUSCRIPCION)
      .flush(
        { type: 'https://akine.app/problems/not-found' },
        { status: 404, statusText: 'Not Found' },
      );
    await fixture.whenStable();
    fixture.detectChanges();

    expect(texto(fixture)).toContain('No encontramos esta organización');
  });

  it('ante otro error del servidor muestra el detail del backend', async () => {
    seleccionar();
    const fixture = TestBed.createComponent(SubscriptionPage);
    fixture.detectChanges();

    httpMock.expectOne(URL_SUSCRIPCION).flush(
      {
        type: 'https://akine.app/problems/internal-error',
        detail: 'Fallo al leer la suscripción',
      },
      { status: 500, statusText: 'Internal Server Error' },
    );
    await fixture.whenStable();
    fixture.detectChanges();

    expect(texto(fixture)).toContain('Fallo al leer la suscripción');
  });

  // --- Accesibilidad ---------------------------------------------------------------

  it(
    'no tiene violaciones de axe con la lista de limites en pantalla',
    async () => {
      seleccionar();
      const fixture = await cargarCon(SUSCRIPCION_ACTIVA);

      // La lista de limites con sus medidores es lo mas denso de la feature: la barra es
      // decorativa y el numero tiene que quedar legible sin ella.
      await esperarSinViolaciones(fixture.nativeElement);
    },
    TIMEOUT_AXE,
  );

  it(
    'no tiene violaciones de axe con el banner de suscripción suspendida',
    async () => {
      seleccionar();
      const fixture = TestBed.createComponent(SubscriptionPage);
      fixture.detectChanges();

      httpMock.expectOne(URL_SUSCRIPCION).flush({ ...SUSCRIPCION_ACTIVA, status: 'SUSPENDIDA' });
      await fixture.whenStable();
      httpMock.expectOne(URL_HISTORICO).flush({
        content: [{ id: 3, toStatus: 'SUSPENDIDA', reason: 'Falta de pago de tres periodos' }],
      });
      await fixture.whenStable();
      fixture.detectChanges();

      await esperarSinViolaciones(fixture.nativeElement);
    },
    TIMEOUT_AXE,
  );

  it('muestra que incluye el plan y los terminos aceptados', async () => {
    planes.listPlans = () => of([{ code: 'BASE', features: ['REPORTES_AVANZADOS'] }]);
    terminos.set({
      pendiente: false,
      aceptadaEn: '2026-11-21T10:00:00Z',
      versionVigente: '2026-11-19',
      url: null,
    });
    seleccionar();
    const fixture = await cargarCon(SUSCRIPCION_ACTIVA);

    expect(texto(fixture)).toContain('Hasta 3 sedes');
    expect(texto(fixture)).toContain('Sin tope');
    expect(texto(fixture)).toContain('Reportes avanzados');
    expect(texto(fixture)).toContain('No incluido');
    expect(texto(fixture)).toContain('Aceptados el');
    expect(texto(fixture)).toContain('2026-11-19');
  });

  it('con los terminos pendientes ofrece aceptarlos', async () => {
    terminos.set({
      pendiente: true,
      aceptadaEn: null,
      versionVigente: '2026-11-19',
      url: 'https://ejemplo.test/terminos',
    });
    seleccionar();
    const fixture = await cargarCon({
      ...SUSCRIPCION_ACTIVA,
      limits: [{ code: 'MAX_CONSULTORIOS', currentUsage: 1, limitValue: 1, exceeded: false }],
    });

    expect(texto(fixture)).toContain('Pendientes');
    expect(texto(fixture)).toContain('Aceptarlos');
    expect(texto(fixture)).toContain('Hasta 1 sede');
  });

  function seleccionar(): void {
    tenantContext.select({ organizationId: 1, organizationName: 'Centro Kinesico Belgrano' });
  }

  async function cargarCon(cuerpo: object) {
    const fixture = TestBed.createComponent(SubscriptionPage);
    fixture.detectChanges();
    httpMock.expectOne(URL_SUSCRIPCION).flush(cuerpo);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }
});

function texto(fixture: { nativeElement: HTMLElement }): string {
  return fixture.nativeElement.textContent ?? '';
}
