import type { Mock } from 'vitest';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { Comprar } from './comprar';

const URL_COMPRA = '/api/v1/public/compras';
const PRECIOS = {
  precios: [
    { concepto: 'PLAN', codigo: 'CRECIMIENTO', servicios: 'AMBOS', montoMensual: 65 },
    { concepto: 'ADICIONAL', codigo: 'IA', montoMensual: 15 },
  ],
  escalones: [{ mesesDesde: 3, porcentaje: 5 }],
  tipoDeCambio: { arsPorUsd: 1000 },
};

describe('Comprar', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  let irA: Mock<(url: string) => void>;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'comprar', component: Comprar }]),
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideApi(''),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    irA = vi.fn<(url: string) => void>();
    vi.spyOn(
      Comprar.prototype as unknown as { irAMercadoPago: (url: string) => void },
      'irAMercadoPago',
    ).mockImplementation(irA);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  async function abrir(precios: object = PRECIOS): Promise<HTMLElement> {
    await harness.navigateByUrl('/comprar?plan=crecimiento&servicios=ambos&ia=si&meses=3');
    http.expectOne('/api/v1/public/precios').flush(precios);
    http
      .expectOne('/api/v1/terms')
      .flush({ aceptacionObligatoria: true, versionVigente: '2026-11-28', url: '/terminos' });
    harness.detectChanges();
    return harness.routeNativeElement!;
  }

  function escribir(raiz: HTMLElement, selector: string, valor: string): void {
    const campo = raiz.querySelector<HTMLInputElement>(selector)!;
    campo.value = valor;
    campo.dispatchEvent(new Event('input'));
  }

  function completarYPagar(raiz: HTMLElement): void {
    escribir(raiz, '#compra-nombre', ' Ana ');
    escribir(raiz, '#compra-apellido', 'Ferreyra');
    escribir(raiz, '#compra-email', 'ana@centro.test');
    escribir(raiz, '#compra-nombreCentro', 'Centro Movimiento');
    escribir(raiz, '#compra-ciudad', 'Córdoba');
    raiz.querySelector<HTMLInputElement>('#compra-terminos')!.click();
    harness.detectChanges();
    raiz.querySelector('form')!.dispatchEvent(new Event('submit'));
    harness.detectChanges();
  }

  it('muestra el resumen con el total en dólares, el descuento y los pesos', async () => {
    const raiz = await abrir();
    const total = raiz.querySelector('.compra-total')!.textContent!;

    expect(raiz.querySelector('.elegir__nota b')?.textContent).toContain('Consultorio');
    // (65 + 15) × 3 × 0,95 = 228
    expect(total).toContain('228');
    expect(total).toContain('5 % de descuento');
    expect(total).toContain('en pesos, al cambio de hoy');
    expect(total).toContain('Una sola cuota');
  });

  it('manda la selección y los datos con una clave de intento, y la reusa al reintentar', async () => {
    const raiz = await abrir();
    completarYPagar(raiz);

    const pedido = http.expectOne(URL_COMPRA);
    const clave = pedido.request.headers.get('Idempotency-Key');
    expect(clave).toBeTruthy();
    expect(pedido.request.body).toEqual(
      expect.objectContaining({
        planCode: 'CRECIMIENTO',
        servicios: ['KINESIOLOGIA', 'ACTIVIDADES'],
        adicionales: ['IA'],
        meses: 3,
        nombre: 'Ana',
        apellido: 'Ferreyra',
        email: 'ana@centro.test',
        nombreCentro: 'Centro Movimiento',
        ciudad: 'Córdoba',
        zonaHoraria: 'America/Argentina/Cordoba',
        sitioWeb: '',
        aceptaTerminos: true,
        versionTerminos: '2026-11-28',
      }),
    );
    // Corte de red: el reintento sale con la misma clave.
    pedido.error(new ProgressEvent('error'), { status: 0 });
    harness.detectChanges();
    raiz.querySelector('form')!.dispatchEvent(new Event('submit'));
    harness.detectChanges();
    const reintento = http.expectOne(URL_COMPRA);
    expect(reintento.request.headers.get('Idempotency-Key')).toBe(clave);
    reintento.flush({
      referencia: 'ref-1',
      initPoint: 'https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=1',
    });

    expect(irA).toHaveBeenCalledWith(
      'https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=1',
    );
  });

  it('no redirige a un initPoint que no es de Mercado Pago', async () => {
    const raiz = await abrir();
    completarYPagar(raiz);

    http.expectOne(URL_COMPRA).flush({ referencia: 'ref-1', initPoint: 'https://otro.test/pagar' });
    harness.detectChanges();

    expect(irA).not.toHaveBeenCalled();
    expect(raiz.textContent).toContain('La compra en línea no está disponible ahora');
  });

  it('sin tipo de cambio no pide los datos: lo dice y ofrece la prueba', async () => {
    const raiz = await abrir({ ...PRECIOS, tipoDeCambio: undefined });

    expect(raiz.textContent).toContain('La compra en línea no está disponible ahora');
    expect(raiz.querySelector('form')).toBeNull();
    expect(raiz.querySelector('.compra__salidas a[href^="/prueba"]')).not.toBeNull();
  });

  it('pago no disponible en el servidor: muestra el aviso', async () => {
    const raiz = await abrir();
    completarYPagar(raiz);

    http
      .expectOne(URL_COMPRA)
      .flush(
        { type: 'https://akine.app/problems/pago-no-disponible', title: 'x', status: 502 },
        { status: 502, statusText: 'Bad Gateway' },
      );
    harness.detectChanges();

    expect(irA).not.toHaveBeenCalled();
    expect(raiz.textContent).toContain('La compra en línea no está disponible ahora');
  });

  function problema(status: number, cuerpo: object = {}, headers: Record<string, string> = {}) {
    return [
      { title: 'x', status, ...cuerpo },
      { status, statusText: 'x', headers },
    ] as const;
  }

  it('429: muestra la espera y bloquea el botón', async () => {
    const raiz = await abrir();
    completarYPagar(raiz);
    http.expectOne(URL_COMPRA).flush(...problema(429, {}, { 'Retry-After': '30' }));
    harness.detectChanges();

    expect(raiz.textContent).toContain('Recibimos varios pedidos seguidos');
    expect(raiz.textContent).toContain('30 segundos');
    expect(raiz.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
  });

  it('400 con campos: marca cada campo con el mensaje del servidor y lo limpia al editar', async () => {
    const raiz = await abrir();
    completarYPagar(raiz);
    http.expectOne(URL_COMPRA).flush(
      ...problema(400, {
        detail: 'Datos inválidos',
        errors: { email: 'Ese correo ya tiene cuenta', otroCampo: 'mal' },
      }),
    );
    harness.detectChanges();

    expect(raiz.textContent).toContain('Revisá los datos');
    expect(raiz.textContent).toContain('Ese correo ya tiene cuenta');
    escribir(raiz, '#compra-email', 'otra@centro.test');
    harness.detectChanges();
    expect(raiz.textContent).not.toContain('Ese correo ya tiene cuenta');
  });

  it('rechazo por términos: vuelve a leerlos y lo avisa', async () => {
    const raiz = await abrir();
    completarYPagar(raiz);
    http.expectOne(URL_COMPRA).flush(...problema(400, { errors: { versionTerminos: 'cambió' } }));
    http
      .expectOne('/api/v1/terms')
      .flush({ aceptacionObligatoria: true, versionVigente: '2026-12-01', url: '/terminos' });
    harness.detectChanges();

    expect(raiz.querySelector('app-alerta')?.textContent).toBeTruthy();
  });

  it('idempotency-key-conflict: el reintento sale con otra clave', async () => {
    const raiz = await abrir();
    completarYPagar(raiz);
    const primero = http.expectOne(URL_COMPRA);
    const clave = primero.request.headers.get('Idempotency-Key');
    primero.flush(
      ...problema(409, {
        type: 'https://akine.app/problems/idempotency-key-conflict',
        detail: 'Clave usada',
      }),
    );
    harness.detectChanges();
    expect(raiz.textContent).toContain('Clave usada');

    raiz.querySelector('form')!.dispatchEvent(new Event('submit'));
    harness.detectChanges();
    const segundo = http.expectOne(URL_COMPRA);
    expect(segundo.request.headers.get('Idempotency-Key')).not.toBe(clave);
    segundo.flush(...problema(500, { detail: 'Falla' }));
  });

  it('volver con atrás desde Mercado Pago destraba el botón', async () => {
    const raiz = await abrir();
    completarYPagar(raiz);
    const pedido = http.expectOne(URL_COMPRA);
    const evento = new Event('pageshow') as PageTransitionEvent;
    Object.defineProperty(evento, 'persisted', { value: true });
    window.dispatchEvent(evento);
    harness.detectChanges();

    expect(raiz.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(false);
    pedido.flush({ referencia: 'r', initPoint: 'https://otro.test' });
  });

  it('cambiar los meses recalcula el total y lo deja en la dirección', async () => {
    const raiz = await abrir();
    raiz.querySelector<HTMLInputElement>('input[type="radio"][value="12"]')!.click();
    harness.detectChanges();
    await harness.fixture.whenStable();

    expect(TestBed.inject(Router).url).toContain('meses=12');
    // Mismo valor: no hace nada.
    raiz.querySelector<HTMLInputElement>('input[type="radio"][value="12"]')!.click();
    harness.detectChanges();
    expect(raiz.querySelector('.compra-total')!.textContent).toContain('912');
  });

  it('cambiar el plan, los servicios o la IA recalcula el total y lo deja en la dirección', async () => {
    const raiz = await abrir();
    raiz.querySelector<HTMLInputElement>('input[name="compra-ia"][value="no"]')!.click();
    harness.detectChanges();
    await harness.fixture.whenStable();

    expect(TestBed.inject(Router).url).toContain('ia=no');
    // 65 × 3 × 0,95 = 185,25
    expect(raiz.querySelector('.compra-total')!.textContent).toContain('185,25');
  });

  it('formulario incompleto: no envía y marca los campos', async () => {
    const raiz = await abrir();
    raiz.querySelector('form')!.dispatchEvent(new Event('submit'));
    harness.detectChanges();

    expect(raiz.textContent).toContain('Escribí tu nombre.');
  });
});
