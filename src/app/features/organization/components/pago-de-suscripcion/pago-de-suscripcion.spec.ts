import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

import { PagoDeSuscripcion, etiquetaDeLinea } from './pago-de-suscripcion';
import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { ContratacionStore } from '../../../../core/services/contratacion.store';
import { SessionService } from '../../../../core/services/session.service';
import { PerfilPropioStore } from '../../../../core/services/perfil-propio.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';

const BASE = '/api/v1/organizations/1/subscription';

function crear(
  query: Record<string, string> = {},
  session: object = {},
  debito: object | null = null,
) {
  TestBed.configureTestingModule({
    imports: [PagoDeSuscripcion],
    providers: [
      provideHttpClient(withInterceptors([errorInterceptor])),
      provideHttpClientTesting(),
      provideApi(''),
      provideRouter([]),
      {
        provide: ActivatedRoute,
        useValue: { snapshot: { queryParamMap: convertToParamMap(query) } },
      },
      {
        provide: ContratacionStore,
        useValue: { contratacion: signal(null), recargar: () => undefined },
      },
      { provide: SessionService, useValue: session },
      {
        provide: PerfilPropioStore,
        useValue: { perfil: signal(null), asegurarCargado: () => undefined },
      },
    ],
  });
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(PagoDeSuscripcion);
  fixture.componentRef.setInput('orgId', 1);
  fixture.detectChanges();
  // La tarjeta del debito automatico pide el suyo al montarse: sin debito vivo.
  http
    .match((r) => r.url === `${BASE}/debito-automatico`)
    .forEach((r) =>
      debito ? r.flush(debito) : r.flush({ status: 404 }, { status: 404, statusText: 'Not Found' }),
    );
  return { http, fixture };
}

const texto = (f: { nativeElement: HTMLElement }) => f.nativeElement.textContent ?? '';

describe('PagoDeSuscripcion', () => {
  it('con el pago automático autorizado no ofrece pagar por período', () => {
    const { http, fixture } = crear(
      {},
      {},
      { referencia: 'd-1', estado: 'AUTORIZADO', montoArs: 1000 },
    );
    http.expectOne((r) => r.url === `${BASE}/pagos`).flush([]);
    http
      .expectOne((r) => r.url === `${BASE}/cotizacion`)
      .flush({ meses: 1, mensualUsd: 1, arsPorUsd: 1000, totalUsd: 1, totalArs: 1000 });
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-testid="pago-con-debito"]')).not.toBeNull();
    expect(texto(fixture)).not.toContain('Pagar con Mercado Pago');
    http.verify();
  });

  it('sinPreciosMuestraNoDisponible', async () => {
    const { http, fixture } = crear();
    http.expectOne((r) => r.url === `${BASE}/pagos`).flush([]);
    http
      .expectOne((r) => r.url === `${BASE}/cotizacion`)
      .flush(
        { type: 'https://akine.app/problems/precio-no-definido', status: 409 },
        {
          status: 409,
          statusText: 'Conflict',
          headers: { 'Content-Type': 'application/problem+json' },
        },
      );
    fixture.detectChanges();

    expect(texto(fixture)).toContain('El pago en línea no está disponible; comunicate con AKINE');
    expect(fixture.nativeElement.querySelector('button.boton:not(.boton--secundario)')).toBeNull();
    http.verify();
  });

  it('retornoIgnoraStatusDeLaUrl', async () => {
    const { http, fixture } = crear({
      pago: 'ref-1',
      status: 'approved',
      collection_status: 'approved',
    });
    await new Promise((r) => setTimeout(r, 20));
    http.expectOne((r) => r.url === `${BASE}/pagos`).flush([]);
    http
      .expectOne((r) => r.url === `${BASE}/cotizacion`)
      .flush({ meses: 1, totalUsd: 1, totalArs: 1000 });
    http
      .expectOne((r) => r.url === `${BASE}/pagos/ref-1`)
      .flush({ intentoId: 'ref-1', estado: 'PENDIENTE', meses: 1 });
    fixture.detectChanges();

    const t = texto(fixture);
    expect(t).toContain('Pendiente de acreditación');
    expect(t).not.toContain('Pago aprobado');
    fixture.destroy();
  });

  it('descarta la cotizacion de una cantidad de meses que ya no es la elegida', () => {
    const { http, fixture } = crear();
    http.expectOne((r) => r.url === `${BASE}/pagos`).flush([]);
    const inicial = http.expectOne((r) => r.url === `${BASE}/cotizacion`);
    const botones = Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('button'));
    const boton = (t: string) => botones.find((b) => b.textContent?.trim() === t)!;

    boton('3 meses').click();
    boton('6 meses').click();
    const pedidas = http.match((r) => r.url === `${BASE}/cotizacion`);
    expect(pedidas.map((p) => p.request.params.get('meses'))).toEqual(['3', '6']);

    // Llegan fuera de orden: primero la de 6 meses (la vigente) y despues las viejas.
    pedidas[1].flush({ meses: 6, totalUsd: 1, totalArs: 6000 });
    pedidas[0].flush({ meses: 3, totalUsd: 1, totalArs: 3000 });
    inicial.flush({ meses: 1, totalUsd: 1, totalArs: 1000 });
    fixture.detectChanges();

    const t = texto(fixture);
    expect(t).toContain('6.000');
    expect(t).not.toContain('3.000');
    expect(t).not.toContain('1.000,00');
    http.verify();
  });
});

function problema(status: number, tipo: string) {
  return [
    { type: `https://akine.app/problems/${tipo}`, status, detail: 'Algo falló.' },
    { status, statusText: 'X', headers: { 'Content-Type': 'application/problem+json' } },
  ] as const;
}

/** Arranca sin referencia en la URL, con la cotizacion de 1 mes y el historial vacio. */
function crearCotizado() {
  const r = crear();
  r.http.expectOne((q) => q.url === `${BASE}/pagos`).flush([]);
  r.http
    .expectOne((q) => q.url === `${BASE}/cotizacion`)
    .flush({ meses: 1, totalUsd: 1, totalArs: 1000 });
  r.fixture.detectChanges();
  return r;
}

function botonPorTexto(f: { nativeElement: HTMLElement }, t: string): HTMLButtonElement {
  return Array.from<HTMLButtonElement>(f.nativeElement.querySelectorAll('button')).find((b) =>
    b.textContent?.trim().includes(t),
  )!;
}

/** Centro sin acceso por falta de pago, volviendo de Mercado Pago con `?pago=ref-1`. */
function crearEnSoloPago(session: object) {
  const r = crear({ pago: 'ref-1' }, session);
  TestBed.inject(TenantContextStore).select({
    organizationId: 1,
    organizationName: 'C',
    consultorioId: 2,
    soloPago: true,
  });
  vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  return r;
}

/** Responde la carga inicial y una consulta del intento con `estado`. */
function responderIntento(
  http: HttpTestingController,
  fixture: { detectChanges: () => void },
  estado: string,
): void {
  vi.advanceTimersByTime(0);
  http.expectOne((q) => q.url === `${BASE}/pagos` && q.method === 'GET').flush([]);
  http
    .expectOne((q) => q.url === `${BASE}/cotizacion`)
    .flush({ meses: 1, totalUsd: 1, totalArs: 1000 });
  http
    .expectOne((q) => q.url === `${BASE}/pagos/ref-1`)
    .flush({ intentoId: 'ref-1', estado, meses: 1 });
  fixture.detectChanges();
}

describe('etiquetaDeLinea', () => {
  it('muestra nombres y no códigos', () => {
    expect(etiquetaDeLinea('PLAN', 'BASE')).toBe('Plan Inicial');
    expect(etiquetaDeLinea('PLAN', 'CRECIMIENTO', 'AMBOS')).toBe(
      'Plan Consultorio · Ambos servicios',
    );
    expect(etiquetaDeLinea('PLAN', 'RED', 'KINESIOLOGIA')).toBe('Plan Centro · Kinesiología');
    expect(etiquetaDeLinea('PLAN', 'OTRO')).toBe('Plan OTRO');
    expect(etiquetaDeLinea('PLAN', undefined)).toBe('Plan');
    expect(etiquetaDeLinea('ADICIONAL', 'IA')).toBe('Inteligencia artificial');
    expect(etiquetaDeLinea('ADICIONAL', 'X')).toBe('Adicional · X');
    expect(etiquetaDeLinea(undefined, undefined)).toBe('Concepto');
  });
});

describe('PagoDeSuscripcion — precios en dólares', () => {
  it('muestra el desglose en US$, el total en pesos y el tipo de cambio', () => {
    const { http, fixture } = crear();
    http.expectOne((q) => q.url === `${BASE}/pagos`).flush([]);
    http
      .expectOne((q) => q.url === `${BASE}/cotizacion`)
      .flush({
        meses: 12,
        mensualUsd: 80,
        subtotalUsd: 960,
        porcentajeDescuento: 15,
        descuentoUsd: 144,
        totalUsd: 816,
        arsPorUsd: 1200,
        tipoDeCambioDesde: '2026-11-28T12:00:00Z',
        totalArs: 979200,
        desglose: [
          { concepto: 'PLAN', codigo: 'CRECIMIENTO', servicios: 'AMBOS', mensualUsd: 65 },
          { concepto: 'ADICIONAL', codigo: 'IA', mensualUsd: 15 },
        ],
      });
    fixture.detectChanges();

    const t = texto(fixture).replace(/\s/g, ' ');
    expect(t).toContain('Consultorio · Ambos servicios');
    expect(t).toContain('US$ 65 por mes');
    expect(t).toContain('Inteligencia artificial');
    expect(t).toContain('− US$ 144');
    expect(t).toContain('US$ 816');
    expect(t).toContain('Total a pagar: $ 979.200,00');
    expect(t).toContain('Tipo de cambio: 1 US$ = $ 1.200,00 (al 28/11/2026)');
    expect(t.match(/IVA incluido/g)?.length).toBe(1);
    http.verify();
  });

  it('el historial muestra lo cobrado en pesos y, si viene, en dólares', () => {
    const { http, fixture } = crear();
    http
      .expectOne((q) => q.url === `${BASE}/pagos`)
      .flush([{ intentoId: 'c', estado: 'APROBADO', meses: 3, total: 162000, totalUsd: 135 }]);
    http
      .expectOne((q) => q.url === `${BASE}/cotizacion`)
      .flush({ meses: 1, totalUsd: 1, totalArs: 1 });
    fixture.detectChanges();
    const t = texto(fixture).replace(/\s/g, ' ');
    expect(t).toContain('$ 162.000,00');
    expect(t).toContain('(US$ 135)');
  });
});

describe('PagoDeSuscripcion — pagar, reintentos y retorno', () => {
  afterEach(() => vi.useRealTimers());

  it('pagar con un initPoint de Mercado Pago deja el botón en "Abriendo"', () => {
    const { http, fixture } = crearCotizado();
    botonPorTexto(fixture, 'Pagar con Mercado Pago').click();
    const pedido = http.expectOne((q) => q.url === `${BASE}/pagos` && q.method === 'POST');
    expect(pedido.request.headers.get('Idempotency-Key')).toBeTruthy();
    pedido.flush({ intentoId: 'r1', initPoint: 'https://www.mercadopago.com.ar/checkout/x' });
    fixture.detectChanges();
    expect(texto(fixture)).toContain('Abriendo Mercado Pago');
    expect(texto(fixture)).not.toContain('No pudimos completar');
  });

  it('pagar con un initPoint ajeno no redirige y avisa', () => {
    const { http, fixture } = crearCotizado();
    botonPorTexto(fixture, 'Pagar con Mercado Pago').click();
    http
      .expectOne((q) => q.url === `${BASE}/pagos` && q.method === 'POST')
      .flush({ intentoId: 'r1', initPoint: 'https://evil.com/checkout' });
    fixture.detectChanges();
    expect(texto(fixture)).toContain('El pago en línea no está disponible');
    expect(botonPorTexto(fixture, 'Pagar con Mercado Pago').disabled).toBe(false);
  });

  it('pagar con error de Mercado Pago muestra el motivo y libera el botón', () => {
    const { http, fixture } = crearCotizado();
    botonPorTexto(fixture, 'Pagar con Mercado Pago').click();
    http
      .expectOne((q) => q.url === `${BASE}/pagos` && q.method === 'POST')
      .flush(...problema(502, 'pago-no-disponible'));
    fixture.detectChanges();
    expect(texto(fixture)).toContain('Mercado Pago no respondió');
    expect(botonPorTexto(fixture, 'Pagar con Mercado Pago').disabled).toBe(false);
  });

  it('una cotización que falla por otra causa ofrece reintentar', () => {
    const { http, fixture } = crear();
    http.expectOne((q) => q.url === `${BASE}/pagos`).flush([]);
    http.expectOne((q) => q.url === `${BASE}/cotizacion`).flush(...problema(500, 'internal-error'));
    fixture.detectChanges();
    expect(botonPorTexto(fixture, 'Pagar con Mercado Pago').disabled).toBe(true);
    botonPorTexto(fixture, 'Reintentar').click();
    http
      .expectOne((q) => q.url === `${BASE}/cotizacion`)
      .flush({ meses: 1, totalUsd: 1, totalArs: 1000 });
    fixture.detectChanges();
    expect(botonPorTexto(fixture, 'Pagar con Mercado Pago').disabled).toBe(false);
    expect(texto(fixture)).not.toContain('Reintentar');
  });

  it('el historial oculta los intentos sin completar', () => {
    const { http, fixture } = crear();
    http
      .expectOne((q) => q.url === `${BASE}/pagos`)
      .flush([
        { intentoId: 'a', estado: 'CREADO', meses: 1, total: 1 },
        { intentoId: 'b', estado: 'VENCIDO', meses: 1, total: 2 },
        { intentoId: 'c', estado: 'APROBADO', meses: 3, total: 3 },
      ]);
    http
      .expectOne((q) => q.url === `${BASE}/cotizacion`)
      .flush({ meses: 1, totalUsd: 1, totalArs: 1000 });
    fixture.detectChanges();
    const filas = fixture.nativeElement.querySelectorAll('.pago__historial li');
    expect(filas.length).toBe(1);
    expect(filas[0].textContent).toContain('Aprobado');
  });

  it('A_REVISAR deja de consultar, dice que no vuelva a pagar y limpia la URL', () => {
    vi.useFakeTimers();
    const { http, fixture } = crear({ pago: 'ref-1' });
    const navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    responderIntento(http, fixture, 'A_REVISAR');
    http.expectOne((q) => q.url === `${BASE}/pagos`).flush([]);
    fixture.detectChanges();

    expect(texto(fixture)).toContain('AKINE lo está revisando');
    expect(texto(fixture)).toContain('no vuelvas a pagar');
    expect(texto(fixture)).not.toContain('Todavía estamos confirmando');
    expect(navegar).toHaveBeenCalledWith(
      [],
      expect.objectContaining({ queryParams: { pago: null }, replaceUrl: true }),
    );
    vi.advanceTimersByTime(10_000);
    http.expectNone((q) => q.url === `${BASE}/pagos/ref-1`);
    fixture.destroy();
  });

  it('RECHAZADO se muestra pero se sigue consultando: un reintento puede aprobarse', () => {
    vi.useFakeTimers();
    const { http, fixture } = crear({ pago: 'ref-1' });
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    responderIntento(http, fixture, 'RECHAZADO');
    expect(texto(fixture)).toContain('Mercado Pago informó un rechazo');
    expect(texto(fixture)).not.toContain('No se cobró nada');

    vi.advanceTimersByTime(3000);
    http
      .expectOne((q) => q.url === `${BASE}/pagos/ref-1`)
      .flush({ intentoId: 'ref-1', estado: 'APROBADO', meses: 1 });
    http.expectOne((q) => q.url === `${BASE}/pagos`).flush([]);
    fixture.detectChanges();
    expect(texto(fixture)).toContain('Pago aprobado');
    fixture.destroy();
  });

  it('RECHAZADO hasta el minuto queda rechazado, con Reintentar', () => {
    vi.useFakeTimers();
    const { http, fixture } = crear({ pago: 'ref-1' });
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    responderIntento(http, fixture, 'RECHAZADO');
    for (let t = 0; t < 60_000; t += 3000) {
      vi.advanceTimersByTime(3000);
      for (const p of http.match((q) => q.url === `${BASE}/pagos/ref-1`)) {
        p.flush({ intentoId: 'ref-1', estado: 'RECHAZADO', meses: 1 });
      }
    }
    http.match((q) => q.url === `${BASE}/pagos`).forEach((p) => p.flush([]));
    fixture.detectChanges();
    expect(texto(fixture)).toContain('Mercado Pago informó un rechazo');
    expect(texto(fixture)).not.toContain('Todavía estamos confirmando');
    botonPorTexto(fixture, 'Reintentar').click();
    fixture.detectChanges();
    expect(texto(fixture)).not.toContain('Mercado Pago informó un rechazo');
    fixture.destroy();
  });

  it('entrarAlCentro con el acceso acreditado navega al centro', () => {
    vi.useFakeTimers();
    const session = {
      cargarContextos: () => of([]),
      seleccionarContexto: () => {
        TestBed.inject(TenantContextStore).select({
          organizationId: 1,
          organizationName: 'C',
          consultorioId: 2,
        });
        return of(undefined);
      },
    };
    const { http, fixture } = crearEnSoloPago(session);
    const navegar = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    responderIntento(http, fixture, 'APROBADO');
    http.expectOne((q) => q.url === `${BASE}/pagos`).flush([]);
    fixture.detectChanges();
    botonPorTexto(fixture, 'Entrar al centro').click();
    expect(navegar).toHaveBeenCalledWith('/organizacion');
    fixture.destroy();
  });

  it.each([
    ['sigue sin acceso', () => of([])],
    ['falla la red', () => throwError(() => new Error('red'))],
  ])('entrarAlCentro cuando %s avisa que pruebe de nuevo', (_caso, cargarContextos) => {
    vi.useFakeTimers();
    const session = { cargarContextos, seleccionarContexto: () => of(undefined) };
    const { http, fixture } = crearEnSoloPago(session);
    responderIntento(http, fixture, 'APROBADO');
    http.expectOne((q) => q.url === `${BASE}/pagos`).flush([]);
    fixture.detectChanges();
    botonPorTexto(fixture, 'Entrar al centro').click();
    fixture.detectChanges();
    expect(texto(fixture)).toContain('Todavía estamos acreditando el acceso');
    fixture.destroy();
  });
});
