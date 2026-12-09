import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';
import { EstadoDeCuentaDeFinanciadorPage } from './estado-de-cuenta-de-financiador-page';

const SEDE = 3;
const BASE = `/api/v1/consultorios/${SEDE}/financiadores/10`;
const CUENTA = `${BASE}/estado-de-cuenta`;
const INGRESOS = `${BASE}/ingresos`;

const LIQUIDACION_A = {
  presentacionId: 88,
  consultorioId: SEDE,
  numero: 14,
  periodoDesde: '2026-10-01',
  periodoHasta: '2026-10-31',
  estado: 'PRESENTADA',
  totalPresentado: 6000,
  totalDebitado: 500,
  totalRetenido: 100,
  totalCobrado: 400,
  saldo: 5000,
  presentadaEn: '2026-10-20T12:00:00Z',
  diasDesdePresentada: 39,
};

const LIQUIDACION_B = {
  ...LIQUIDACION_A,
  presentacionId: 89,
  numero: 15,
  totalPresentado: 4000,
  totalDebitado: 0,
  totalRetenido: 0,
  totalCobrado: 0,
  saldo: 4000,
  diasDesdePresentada: 1,
};

const DE_OTRA_SEDE = { ...LIQUIDACION_B, presentacionId: 90, numero: 3, consultorioId: 99 };

const ESTADO = {
  financiadorId: 10,
  financiadorNombre: 'OSDE Sintetica',
  totalPresentado: 10000,
  totalDebitado: 500,
  totalRetenido: 100,
  totalCobrado: 400,
  saldo: 9000,
  sinPresentar: 4200,
  prestacionesSinPresentar: 3,
  antiguedad: [
    { tramo: 'HASTA_30', saldo: 4000, liquidaciones: 1 },
    { tramo: 'DE_31_A_60', saldo: 5000, liquidaciones: 1 },
    { tramo: 'DE_61_A_90', saldo: 0, liquidaciones: 0 },
    { tramo: 'MAS_DE_90', saldo: 0, liquidaciones: 0 },
  ],
  liquidaciones: [LIQUIDACION_A, LIQUIDACION_B],
  pagos: [
    { id: 1, presentacionId: 88, fechaPago: '2026-11-02', medio: 'EFECTIVO', importe: 400 },
    {
      id: 2,
      presentacionId: 70,
      fechaPago: '2026-10-02',
      medio: 'TRANSFERENCIA',
      importe: 900,
      referencia: 'TRF-9',
    },
  ],
};

/**
 * Estado de cuenta de la obra social (RQ-LIQ-01, 02 y 07). Lo que decide: el total del ingreso es la
 * suma de lo imputado —no puede quedar plata sin destino—, no se imputa mas que el saldo, y una
 * liquidacion de otra sede se ve y no se marca.
 */
describe('EstadoDeCuentaDeFinanciadorPage', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [EstadoDeCuentaDeFinanciadorPage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
    TestBed.inject(TenantContextStore).select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: SEDE,
      consultorioName: 'Sede Centro',
    });
  });

  afterEach(() => httpMock.verify());

  it('muestra totales, lo que falta presentar, los cuatro tramos y los pagos con su destino', async () => {
    const fixture = await montar(ESTADO);
    const texto = contenido(fixture);

    expect(texto).toContain('Estado de cuenta de OSDE Sintetica');
    expect(texto).toContain('3 prestaciones');
    expect(texto).toContain('4.200,00');
    expect(texto).toContain('Retenido');
    expect(texto).toContain('9.000,00');
    for (const tramo of ['Hasta 30 días', 'De 31 a 60 días', 'De 61 a 90 días', 'Más de 90 días']) {
      expect(texto).toContain(tramo);
    }
    expect(texto).toContain('hace 39 días');
    expect(texto).toContain('hace 1 día');
    expect(texto).toContain('Debitado $ 500,00');
    expect(texto).toContain('Retenido $ 100,00');
    expect(texto).toContain('Entra a la caja del día.');
    expect(texto).toContain('Comprobante TRF-9');
    // Sin nada marcado, el boton dice que falta.
    expect(boton(fixture, 'Registrar el ingreso')?.disabled).toBe(true);
    expect(texto).toContain('Marcá a qué liquidaciones corresponde el ingreso.');
  });

  it('marcar propone el saldo, el total es la suma y el ingreso sale repartido', async () => {
    const fixture = await montar(ESTADO);

    marcar(fixture, 0, true);
    marcar(fixture, 1, true);
    expect(contenido(fixture)).toContain('$ 9.000,00');
    imputar(fixture, 0, '4999.90');
    expect(total(fixture)).toContain('8.999,90');
    escribir(fixture, '#ingreso-comprobante', ' TRF-77 ');
    cambiar(fixture, '#ingreso-fecha', '2026-11-27');
    enviar(fixture);

    const ingreso = httpMock.expectOne({ method: 'POST', url: INGRESOS });
    expect(ingreso.request.body).toMatchObject({
      importe: 8999.9,
      medio: 'TRANSFERENCIA',
      fechaPago: '2026-11-27',
      referencia: 'TRF-77',
      imputaciones: [
        { presentacionId: 88, importe: 4999.9 },
        { presentacionId: 89, importe: 4000 },
      ],
    });
    expect(typeof ingreso.request.body.idempotencyKey).toBe('string');
    ingreso.flush({ ingresoId: 'i-1', importe: 8999.9, pagos: [{ id: 5 }, { id: 6 }] });
    httpMock.expectOne(CUENTA).flush({ ...ESTADO, liquidaciones: [], saldo: 0.1 });
    await asentar(fixture);

    const aviso = TestBed.inject(AvisosStore).avisos().at(-1);
    expect(aviso?.titulo).toBe('Ingreso registrado');
    expect(aviso?.descripcion).toContain('2 liquidaciones');
    expect(contenido(fixture)).toContain('No hay liquidaciones presentadas con saldo');
  });

  it('no deja imputar mas que el saldo, ni un importe vacio, ni sin fecha', async () => {
    const fixture = await montar(ESTADO);

    marcar(fixture, 0, true);
    imputar(fixture, 0, '5000.01');
    expect(contenido(fixture)).toContain('no se le puede imputar más que su saldo');
    imputar(fixture, 0, '');
    expect(contenido(fixture)).toContain('Falta el importe de la liquidación N.º 14.');
    enviar(fixture);
    httpMock.expectNone(INGRESOS);

    imputar(fixture, 0, '100');
    cambiar(fixture, '#ingreso-fecha', '');
    expect(contenido(fixture)).toContain('Falta la fecha del pago.');

    // Desmarcarla la saca del ingreso.
    marcar(fixture, 0, false);
    expect(total(fixture)).toContain('0,00');
  });

  it('con efectivo dice que entra a la caja, y si el servidor rechaza lo muestra y conserva lo cargado', async () => {
    const fixture = await montar({ ...ESTADO, liquidaciones: [LIQUIDACION_B] });

    marcar(fixture, 0, true);
    cambiar(fixture, '#ingreso-medio', 'EFECTIVO');
    expect(contenido(fixture)).toContain('Entra a la caja del día.');
    enviar(fixture);

    const ingreso = httpMock.expectOne({ method: 'POST', url: INGRESOS });
    expect(ingreso.request.body.medio).toBe('EFECTIVO');
    expect(ingreso.request.body.referencia).toBeUndefined();
    ingreso.flush(
      {
        type: 'https://akine.app/problems/caja-no-abierta',
        title: 'No hay caja abierta',
        status: 409,
        detail: 'No hay una jornada de caja abierta en la sede',
      },
      { status: 409, statusText: 'Conflict' },
    );
    await asentar(fixture);

    expect(contenido(fixture)).toContain('No pudimos registrar el ingreso');
    expect(casillas(fixture)[0].checked).toBe(true);
  });

  it('una liquidacion de otra sede se ve, no se marca, y se explica por que', async () => {
    const fixture = await montar({ ...ESTADO, liquidaciones: [DE_OTRA_SEDE] });

    expect(contenido(fixture)).toContain('De otra sede');
    expect(casillas(fixture)).toHaveLength(0);
    expect(contenido(fixture)).toContain('Las liquidaciones de otra sede se cobran desde esa sede');
  });

  it('sin pagos ni liquidaciones lo dice; un error de lectura se reintenta', async () => {
    const fixture = crear();
    httpMock.expectOne(CUENTA).flush({ status: 500 }, { status: 500, statusText: 'Error' });
    await asentar(fixture);
    expect(contenido(fixture)).toContain('No pudimos leer el estado de cuenta');

    boton(fixture, 'Reintentar')?.click();
    httpMock.expectOne(CUENTA).flush({
      ...ESTADO,
      prestacionesSinPresentar: 1,
      liquidaciones: [],
      pagos: [],
    });
    await asentar(fixture);

    const texto = contenido(fixture);
    expect(texto).toContain('1 prestación');
    expect(texto).toContain('Todavía no entró ningún pago de esta obra social');
  });

  it('sin sede elegida no consulta nada', async () => {
    TestBed.inject(TenantContextStore).clear();
    const fixture = crear();
    await asentar(fixture);

    httpMock.expectNone(CUENTA);
    expect(contenido(fixture)).toContain('No pudimos leer el estado de cuenta');
  });

  it(
    'la pantalla no tiene violaciones de accesibilidad',
    async () => {
      const fixture = await montar(ESTADO);
      marcar(fixture, 0, true);
      await esperarSinViolaciones(fixture.nativeElement);
    },
    TIMEOUT_AXE,
  );

  function crear(): ComponentFixture<EstadoDeCuentaDeFinanciadorPage> {
    const fixture = TestBed.createComponent(EstadoDeCuentaDeFinanciadorPage);
    fixture.componentRef.setInput('financiadorId', '10');
    fixture.detectChanges();
    return fixture;
  }

  async function montar(
    estado: object,
  ): Promise<ComponentFixture<EstadoDeCuentaDeFinanciadorPage>> {
    const fixture = crear();
    httpMock.expectOne(CUENTA).flush(estado);
    await asentar(fixture);
    return fixture;
  }

  function raiz(fixture: ComponentFixture<EstadoDeCuentaDeFinanciadorPage>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function contenido(fixture: ComponentFixture<EstadoDeCuentaDeFinanciadorPage>): string {
    return (raiz(fixture).textContent ?? '').replace(/\s+/g, ' ');
  }

  function total(fixture: ComponentFixture<EstadoDeCuentaDeFinanciadorPage>): string {
    return raiz(fixture).querySelector('.total-del-ingreso')?.textContent ?? '';
  }

  function casillas(
    fixture: ComponentFixture<EstadoDeCuentaDeFinanciadorPage>,
  ): HTMLInputElement[] {
    return Array.from(
      raiz(fixture).querySelectorAll<HTMLInputElement>('tbody input[type="checkbox"]'),
    );
  }

  function marcar(
    fixture: ComponentFixture<EstadoDeCuentaDeFinanciadorPage>,
    indice: number,
    valor: boolean,
  ): void {
    const casilla = casillas(fixture)[indice];
    casilla.checked = valor;
    casilla.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  /** El campo de importe de la fila `indice` entre las marcadas. */
  function imputar(
    fixture: ComponentFixture<EstadoDeCuentaDeFinanciadorPage>,
    indice: number,
    valor: string,
  ): void {
    const campo = raiz(fixture).querySelectorAll<HTMLInputElement>('input.campo-en-tabla')[indice];
    campo.value = valor;
    campo.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function escribir(
    fixture: ComponentFixture<EstadoDeCuentaDeFinanciadorPage>,
    selector: string,
    valor: string,
  ): void {
    const campo = raiz(fixture).querySelector<HTMLInputElement>(selector)!;
    campo.value = valor;
    campo.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function cambiar(
    fixture: ComponentFixture<EstadoDeCuentaDeFinanciadorPage>,
    selector: string,
    valor: string,
  ): void {
    const campo = raiz(fixture).querySelector<HTMLInputElement | HTMLSelectElement>(selector)!;
    campo.value = valor;
    campo.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  function enviar(fixture: ComponentFixture<EstadoDeCuentaDeFinanciadorPage>): void {
    const formulario = raiz(fixture).querySelector('form');
    formulario?.dispatchEvent(new Event('submit', { cancelable: true }));
    fixture.detectChanges();
    // Desde el 09/12/2026 el primer envío muestra el resumen; el segundo confirma.
    if (raiz(fixture).querySelector('.a-confirmar')) {
      formulario?.dispatchEvent(new Event('submit', { cancelable: true }));
      fixture.detectChanges();
    }
  }

  function boton(
    fixture: ComponentFixture<EstadoDeCuentaDeFinanciadorPage>,
    rotulo: string,
  ): HTMLButtonElement | undefined {
    return Array.from(raiz(fixture).querySelectorAll('button')).find(
      (b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim() === rotulo,
    );
  }

  async function asentar(
    fixture: ComponentFixture<EstadoDeCuentaDeFinanciadorPage>,
  ): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }
});
