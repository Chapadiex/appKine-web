import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { MENSAJE_CENTRO_SUSPENDIDO, MENSAJE_YA_NO_ESTA_A_REVISAR, PagosPage } from './pagos-page';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { ContadoresDePlataformaStore } from '../../../../core/services/contadores-de-plataforma.store';

const LISTADO = '/api/v1/platform/pagos';

const pago = (referencia: string, estado = 'A_REVISAR') => ({
  referencia,
  estado,
  nombreCentro: 'Centro Sintético',
  planCode: 'BASE',
  meses: 3,
  total: 30000,
  creadoEn: '2026-11-27T12:00:00Z',
});

const pagina = (content: unknown[]) => ({
  content,
  page: 0,
  size: 10,
  totalPages: 1,
  totalElements: content.length,
  aRevisar: content.length,
});

type Pagina = Record<string, (...args: unknown[]) => unknown>;

/** Las dos acciones de un pago a revisar y el 409 de una suscripción suspendida. */
describe('PagosPage', () => {
  let httpMock: HttpTestingController;
  const refrescar = vi.fn();

  async function abrir(): Promise<ComponentFixture<PagosPage>> {
    const fixture = TestBed.createComponent(PagosPage);
    // Estos casos miran la bandeja de intentos de Mercado Pago, no el registro de pagos.
    (fixture.componentInstance as unknown as { vista: { set(v: string): void } }).vista.set(
      'mercado-pago',
    );
    fixture.detectChanges();
    httpMock
      .expectOne((r) => r.url === LISTADO)
      .flush(pagina([pago('ref-1'), pago('ref-2', 'APROBADO')]));
    await fixture.whenStable();
    return fixture;
  }

  beforeEach(async () => {
    refrescar.mockReset();
    await TestBed.configureTestingModule({
      imports: [PagosPage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
        { provide: ContadoresDePlataformaStore, useValue: { refrescar, valor: () => null } },
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('registra el cobro, relee la bandeja y refresca el contador', async () => {
    const fixture = await abrir();
    const p = fixture.componentInstance as unknown as Pagina;
    expect(fixture.nativeElement.textContent).toContain('A revisar');
    expect(p['total'](pago('x'))).toContain('30.000,00');

    p['registrarCobro'](pago('ref-1'));
    const req = httpMock.expectOne(`${LISTADO}/ref-1/registrar-cobro`);
    expect(req.request.method).toBe('POST');
    req.flush(pago('ref-1', 'APROBADO'));
    httpMock.expectOne((r) => r.url === LISTADO).flush(pagina([]));
    expect(refrescar).toHaveBeenCalled();
  });

  it('con la suscripción suspendida explica que hay que reactivar el centro', async () => {
    const fixture = await abrir();
    const p = fixture.componentInstance as unknown as Pagina;

    p['registrarCobro'](pago('ref-1'));
    httpMock
      .expectOne(`${LISTADO}/ref-1/registrar-cobro`)
      .flush(
        { type: 'conflict', title: 'Conflicto', status: 409 },
        { status: 409, statusText: 'Conflict' },
      );
    httpMock.expectOne((r) => r.url === LISTADO).flush(pagina([pago('ref-1')]));
    expect(refrescar).not.toHaveBeenCalled();
    const avisos = TestBed.inject(AvisosStore).avisos();
    expect(avisos.some((a) => a.descripcion === MENSAJE_CENTRO_SUSPENDIDO)).toBe(true);
  });

  it('un 409 por pago devuelto en Mercado Pago muestra el motivo del servidor, no que reactive el centro', async () => {
    const fixture = await abrir();
    const p = fixture.componentInstance as unknown as Pagina;
    const detalle =
      'Mercado Pago informo el pago 123 como refunded: no se registra el cobro. Resolvelo sin cobro.';

    p['registrarCobro'](pago('ref-1'));
    httpMock.expectOne(`${LISTADO}/ref-1/registrar-cobro`).flush(
      {
        type: 'https://akine.app/problems/conflict',
        title: 'Pago devuelto en Mercado Pago',
        status: 409,
        detail: detalle,
      },
      { status: 409, statusText: 'Conflict' },
    );
    httpMock.expectOne((r) => r.url === LISTADO).flush(pagina([pago('ref-1')]));
    const avisos = TestBed.inject(AvisosStore).avisos();
    expect(avisos.some((a) => a.descripcion === detalle)).toBe(true);
    expect(avisos.some((a) => a.descripcion === MENSAJE_CENTRO_SUSPENDIDO)).toBe(false);
  });

  it('un 409 al resolver dice que el pago ya no está a revisar, no que reactive el centro', async () => {
    const fixture = await abrir();
    const p = fixture.componentInstance as unknown as Pagina;

    p['abrirResolucion'](pago('ref-1'));
    p['resolverSinCobro']('Nota');
    httpMock
      .expectOne(`${LISTADO}/ref-1/resolver`)
      .flush(
        { type: 'conflict', title: 'Conflicto', status: 409 },
        { status: 409, statusText: 'Conflict' },
      );
    httpMock.expectOne((r) => r.url === LISTADO).flush(pagina([]));
    const avisos = TestBed.inject(AvisosStore).avisos();
    expect(avisos.some((a) => a.descripcion === MENSAJE_YA_NO_ESTA_A_REVISAR)).toBe(true);
    expect(avisos.some((a) => a.descripcion === MENSAJE_CENTRO_SUSPENDIDO)).toBe(false);
  });

  it('muestra el nombre del plan, no su código', async () => {
    const fixture = await abrir();
    fixture.detectChanges();
    const filas = fixture.nativeElement.querySelectorAll('tbody tr');
    expect(filas[0].textContent).toContain('Inicial · 3 meses');
    expect(filas[0].textContent).not.toContain('BASE ·');
  });

  it('un 404 al registrar dice que el pago ya no existe, no el pedido', async () => {
    const fixture = await abrir();
    const p = fixture.componentInstance as unknown as Pagina;

    p['registrarCobro'](pago('ref-1'));
    httpMock
      .expectOne(`${LISTADO}/ref-1/registrar-cobro`)
      .flush(
        { type: 'https://akine.app/problems/not-found', status: 404 },
        { status: 404, statusText: 'Not Found' },
      );
    httpMock.expectOne((r) => r.url === LISTADO).flush(pagina([]));
    const avisos = TestBed.inject(AvisosStore).avisos();
    expect(avisos.some((a) => a.descripcion === 'El pago ya no existe.')).toBe(true);
  });

  it('resuelve sin cobro mandando la nota', async () => {
    const fixture = await abrir();
    const p = fixture.componentInstance as unknown as Pagina;

    p['abrirResolucion'](pago('ref-1'));
    p['resolverSinCobro']('Devuelto por fuera de la plataforma');
    const req = httpMock.expectOne(`${LISTADO}/ref-1/resolver`);
    expect(req.request.body).toEqual({ nota: 'Devuelto por fuera de la plataforma' });
    req.flush(pago('ref-1', 'RECHAZADO'));
    httpMock.expectOne((r) => r.url === LISTADO).flush(pagina([]));
    expect(refrescar).toHaveBeenCalled();
  });

  it('en una compra directa ofrece reintentar el alta y no registrar el cobro', async () => {
    const compra = {
      ...pago('ref-9'),
      origen: 'COMPRA',
      estadoCompra: 'A_REVISAR',
      altaTrabada: true,
    };
    const fixture = TestBed.createComponent(PagosPage);
    // Estos casos miran la bandeja de intentos de Mercado Pago, no el registro de pagos.
    (fixture.componentInstance as unknown as { vista: { set(v: string): void } }).vista.set(
      'mercado-pago',
    );
    fixture.detectChanges();
    httpMock.expectOne((r) => r.url === LISTADO).flush(pagina([compra]));
    await fixture.whenStable();
    const texto = fixture.nativeElement.textContent as string;
    expect(texto).toContain('Compra directa');
    expect(texto).toContain('Reintentar el alta');
    expect(texto).not.toContain('Registrar el cobro');

    (fixture.componentInstance as unknown as Pagina)['reintentarAlta'](compra);
    const req = httpMock.expectOne(`${LISTADO}/ref-9/reintentar-alta`);
    expect(req.request.method).toBe('POST');
    req.flush(compra);
    httpMock.expectOne((r) => r.url === LISTADO).flush(pagina([]));
    expect(refrescar).toHaveBeenCalled();
  });

  it('muestra la causa de revisión y sólo ofrece reintentar el alta con ALTA_FALLIDA', async () => {
    const montoDistinto = {
      ...pago('ref-7'),
      origen: 'COMPRA',
      estadoCompra: 'A_REVISAR',
      causaRevision: 'MONTO_DISTINTO',
    };
    const devuelta = {
      ...pago('ref-8', 'DEVUELTO'),
      origen: 'COMPRA',
      causaRevision: 'DEVUELTO',
    };
    const altaFallida = {
      ...pago('ref-9'),
      origen: 'COMPRA',
      estadoCompra: 'A_REVISAR',
      causaRevision: 'ALTA_FALLIDA',
    };
    const fixture = TestBed.createComponent(PagosPage);
    // Estos casos miran la bandeja de intentos de Mercado Pago, no el registro de pagos.
    (fixture.componentInstance as unknown as { vista: { set(v: string): void } }).vista.set(
      'mercado-pago',
    );
    fixture.detectChanges();
    httpMock
      .expectOne((r) => r.url === LISTADO)
      .flush(pagina([montoDistinto, devuelta, altaFallida]));
    await fixture.whenStable();
    const filas = [...(fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr')];

    expect(filas[0].textContent).toContain('Mercado Pago informó otro monto');
    expect(filas[0].querySelector('.pago__causa app-icono')).not.toBeNull();
    expect(filas[0].textContent).not.toContain('Reintentar el alta');
    expect(filas[0].textContent).toContain('Resolver sin cobro');
    // Devuelto: ni reintento ni resolución, sólo la causa.
    expect(filas[1].textContent).toContain('Devuelto en Mercado Pago');
    expect(filas[1].textContent).not.toContain('Resolver sin cobro');
    expect(filas[2].textContent).toContain('No se pudo crear el centro');
    expect(filas[2].textContent).toContain('Reintentar el alta');

    (fixture.componentInstance as unknown as Pagina)['reintentarAlta'](altaFallida);
    httpMock
      .expectOne(`${LISTADO}/ref-9/reintentar-alta`)
      .flush({ title: 'x', status: 409 }, { status: 409, statusText: 'Conflict' });
    httpMock.expectOne((r) => r.url === LISTADO).flush(pagina([]));
  });
});
