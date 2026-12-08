import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { provideApi } from '../../../../api/generated/provide-api';
import { ComprobanteFiscal } from '../../../../api/generated/model/comprobante-fiscal';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { RUTA_PERMISOS_EFECTIVOS } from '../../../../core/testing/rutas-api';
import { FacturaDelCobro } from './factura-del-cobro';

const BASE = '/api/v1/consultorios/3/cobros/7';

const FACTURA: ComprobanteFiscal = {
  id: 11,
  cobroId: 7,
  clase: 'FACTURA' as ComprobanteFiscal['clase'],
  estado: 'AUTORIZADO' as ComprobanteFiscal['estado'],
  letra: 'C',
  numero: '00002-00000001',
  cae: '76123456789012',
  caeVence: '2026-12-18',
  creadoEn: '2026-12-08T10:00:00Z',
  importe: 8500,
  intentos: 1,
  moneda: 'ARS',
};

const RECHAZADA: ComprobanteFiscal = {
  ...FACTURA,
  estado: 'RECHAZADO' as ComprobanteFiscal['estado'],
  numero: null,
  cae: null,
  detalleRechazo: 'El punto de venta no está habilitado.',
};

const NOTA: ComprobanteFiscal = {
  ...FACTURA,
  id: 12,
  clase: 'NOTA_DE_CREDITO' as ComprobanteFiscal['clase'],
  numero: '00002-00000001',
  comprobanteAsociadoId: 11,
};

describe('FacturaDelCobro', () => {
  let fixture: ComponentFixture<FacturaDelCobro>;
  let httpMock: HttpTestingController;

  const raiz = (): HTMLElement => fixture.nativeElement as HTMLElement;
  /** El botón principal del panel de confirmación (08/12/2026). */
  const confirmarEnPanel = (): void =>
    raiz()
      .querySelector<HTMLButtonElement>(
        'app-panel-lateral .acciones .boton:not(.boton--secundario)',
      )!
      .click();

  const boton = (texto: string): HTMLButtonElement | undefined =>
    [...raiz().querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes(texto),
    );

  const montar = async (
    comprobantes: ComprobanteFiscal[],
    { anulado = false, permisos = ['cobro:register', 'caja:operate'] } = {},
  ) => {
    TestBed.inject(PermissionsStore).cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: permisos });
    fixture = TestBed.createComponent(FacturaDelCobro);
    fixture.componentRef.setInput('consultorioId', 3);
    fixture.componentRef.setInput('cobroId', 7);
    fixture.componentRef.setInput('anulado', anulado);
    await fixture.whenStable();
    httpMock.expectOne({ method: 'GET', url: `${BASE}/comprobantes` }).flush(comprobantes);
    await fixture.whenStable();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FacturaDelCobro],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideApi(''),
        provideRouter([]),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('sin factura, factura el cobro y muestra el CAE', async () => {
    await montar([]);
    expect(raiz().textContent).toContain('todavía no tiene factura');

    boton('Facturar')!.click();
    fixture.detectChanges();
    expect(raiz().querySelector('app-panel-lateral')?.textContent).toContain('Facturar el cobro');
    httpMock.expectNone({ method: 'POST', url: `${BASE}/factura` });
    confirmarEnPanel();
    httpMock.expectOne({ method: 'POST', url: `${BASE}/factura` }).flush([FACTURA]);
    await fixture.whenStable();

    expect(raiz().textContent).toContain('Factura C 00002-00000001');
    expect(raiz().textContent).toContain('CAE 76123456789012');
    expect(raiz().textContent).toContain('18/12/2026');
    expect(boton('Facturar')).toBeUndefined();
    expect(boton('Ver PDF')).toBeDefined();
  });

  it('sin ARCA lista, lo dice y ofrece configurarla a quien puede', async () => {
    await montar([], { permisos: ['cobro:register', 'tenant:update'] });
    boton('Facturar')!.click();
    fixture.detectChanges();
    confirmarEnPanel();
    httpMock.expectOne({ method: 'POST', url: `${BASE}/factura` }).flush(
      {
        type: 'https://akine.app/problems/arca-no-configurada',
        title: 'ARCA no configurada',
        status: 409,
      },
      { status: 409, statusText: 'Conflict' },
    );
    await fixture.whenStable();

    expect(raiz().textContent).toContain('El centro no tiene ARCA lista para facturar');
    expect(raiz().querySelector('a[href="/organizacion/arca"]')).not.toBeNull();
  });

  it('un rechazo muestra el motivo y deja volver a facturar', async () => {
    await montar([RECHAZADA]);
    expect(raiz().textContent).toContain('El punto de venta no está habilitado.');
    expect(boton('Volver a facturar')).toBeDefined();
  });

  it('cobro anulado con factura: emite la nota de crédito', async () => {
    await montar([FACTURA], { anulado: true });
    expect(boton('Facturar')).toBeUndefined();

    boton('Emitir nota de crédito')!.click();
    fixture.detectChanges();
    confirmarEnPanel();
    httpMock
      .expectOne({ method: 'POST', url: `${BASE}/factura/nota-de-credito` })
      .flush([FACTURA, NOTA]);
    await fixture.whenStable();

    expect(raiz().textContent).toContain('Nota de crédito C 00002-00000001');
    expect(boton('Emitir nota de crédito')).toBeUndefined();
  });

  it('sin caja:operate no ofrece la nota de crédito', async () => {
    await montar([FACTURA], { anulado: true, permisos: ['cobro:register'] });
    expect(boton('Emitir nota de crédito')).toBeUndefined();
  });

  const ENVIO = { method: 'POST', url: '/api/v1/consultorios/3/comprobantes-fiscales/11/envio' };

  const abrirReenvio = async (correoDeLaFicha: string | null) => {
    fixture.componentRef.setInput('personaId', 8);
    boton('Reenviar')!.click();
    await fixture.whenStable();
    httpMock
      .expectOne({ method: 'GET', url: '/api/v1/personas/8' })
      .flush({ id: 8, email: correoDeLaFicha });
    await fixture.whenStable();
  };

  const campoDestino = (): HTMLInputElement =>
    document.querySelector<HTMLInputElement>('#reenvio-destino')!;

  const enviar = async () => {
    [...document.querySelectorAll<HTMLButtonElement>('button[type="submit"]')]
      .find((b) => b.textContent?.includes('Enviar'))!
      .click();
    await fixture.whenStable();
  };

  it('reenvía al correo de la ficha sin mandar cuerpo, y dice a dónde salió', async () => {
    await montar([FACTURA]);
    await abrirReenvio('ana@example.com');
    expect(document.body.textContent).toContain('ana@example.com');

    await enviar();
    const pedido = httpMock.expectOne(ENVIO);
    expect(pedido.request.body).toBeNull();
    pedido.flush({ destinatario: 'ana@example.com' }, { status: 202, statusText: 'Accepted' });
    await fixture.whenStable();

    expect(raiz().textContent).toContain('Enviado a ana@example.com');
    expect(campoDestino()).toBeNull();
  });

  it('reenvía a otro correo cuando se escribe uno', async () => {
    await montar([FACTURA]);
    await abrirReenvio('ana@example.com');
    campoDestino().value = 'otra@example.com';
    campoDestino().dispatchEvent(new Event('input'));

    await enviar();
    const pedido = httpMock.expectOne(ENVIO);
    expect(pedido.request.body).toEqual({ destinatario: 'otra@example.com' });
    pedido.flush({ destinatario: 'otra@example.com' }, { status: 202, statusText: 'Accepted' });
    await fixture.whenStable();

    expect(raiz().textContent).toContain('Enviado a otra@example.com');
  });

  it('sin correo en la ficha pide uno antes de enviar', async () => {
    await montar([FACTURA]);
    await abrirReenvio(null);
    expect(document.body.textContent).toContain('Sin correo cargado');

    await enviar();
    httpMock.expectNone(ENVIO);
    expect(document.body.textContent).toContain('el paciente no tiene uno cargado');
  });
});
