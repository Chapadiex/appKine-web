import { HttpRequest, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { MovimientosPage } from './movimientos-page';
import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';

const CONSULTORIO = 3;
const BASE = `/api/v1/consultorios/${CONSULTORIO}`;

const DE_COBRO = {
  movimiento: {
    id: 1,
    tipo: 'INGRESO',
    tipoOrigen: 'COBRO',
    medio: 'TARJETA_DEBITO',
    importe: 2000,
    moneda: 'ARS',
    concepto: 'Cobro N.º 14',
    fechaNegocio: '2026-10-07',
    registradoEn: '2026-10-07T12:00:00Z',
  },
  contraparte: { tipo: 'PACIENTE', id: 40, nombre: 'Pérez, Ana' },
};

const GASTO = {
  movimiento: {
    id: 2,
    tipo: 'EGRESO',
    tipoOrigen: 'MANUAL',
    medio: 'EFECTIVO',
    importe: 300,
    moneda: 'ARS',
    concepto: 'Insumos de limpieza',
    fechaNegocio: '2026-10-06',
    registradoEn: '2026-10-06T10:00:00Z',
  },
};

const RESUMEN = {
  desde: '2026-10-05',
  hasta: '2026-10-07',
  ingresos: 2000,
  egresos: 300,
  neto: 1700,
  porMedio: [],
};

/**
 * Spec de Movimientos: la lista única del período con quién pagó o cobró, y el registro de un
 * ingreso suelto, que es lo único que esta pantalla escribe por sí misma.
 */
describe('MovimientosPage', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MovimientosPage],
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
      consultorioId: CONSULTORIO,
      consultorioName: 'Sede Centro',
    });
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('lista todo lo que movió plata con quién y enlaza a su cuenta', async () => {
    const fixture = await montar([DE_COBRO, GASTO]);
    const raiz = fixture.nativeElement as HTMLElement;

    const filas = raiz.querySelectorAll('tbody tr');
    expect(filas).toHaveLength(2);
    expect(filas[0].textContent).toContain('Cobro a paciente');
    expect(filas[0].textContent).toContain('+ $');
    expect(raiz.querySelector('a[href="/pacientes/40/cuenta-corriente"]')?.textContent).toContain(
      'Pérez, Ana',
    );
    expect(filas[1].textContent).toContain('Insumos de limpieza');
    expect(filas[1].textContent).toContain('− $');
    expect((raiz.textContent ?? '').replace(/\s+/g, '')).toContain('Neto$1.700,00');
  });

  it('registra otro ingreso con clave de idempotencia y relee la lista', async () => {
    const fixture = await montar([]);
    const raiz = fixture.nativeElement as HTMLElement;

    boton(raiz, 'Registrar').click();
    fixture.detectChanges();
    const opcion = raiz.querySelector<HTMLInputElement>('input[value="OTRO_INGRESO"]')!;
    opcion.checked = true;
    opcion.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    httpMock
      .expectOne((p) => p.method === 'GET' && p.url === `${BASE}/caja/jornadas`)
      .flush([{ id: 77, estado: 'ABIERTA', moneda: 'ARS' }]);
    await estabilizar(fixture);

    tipear(fixture, '#manual-importe', '150');
    tipear(fixture, '#manual-concepto', 'Cambio para el día');
    boton(raiz.querySelector('app-panel-lateral')!, 'Registrar').click();
    fixture.detectChanges();

    const pedido = httpMock.expectOne(
      (p) => p.method === 'POST' && p.url === `${BASE}/caja/movimientos`,
    );
    const cuerpo = pedido.request.body as Record<string, unknown>;
    expect(cuerpo['tipo']).toBe('INGRESO');
    expect(cuerpo['importe']).toBe(150);
    expect(cuerpo['concepto']).toBe('Cambio para el día');
    expect(typeof cuerpo['idempotencyKey']).toBe('string');
    pedido.flush({ id: 9 });

    responder([]);
    await estabilizar(fixture);
    expect(raiz.querySelector('app-panel-lateral')).toBeNull();
    expect(TestBed.inject(AvisosStore).avisos()[0]?.titulo).toBe('Ingreso registrado');
  });

  async function montar(filas: object[]): Promise<ComponentFixture<MovimientosPage>> {
    const fixture = TestBed.createComponent(MovimientosPage);
    fixture.detectChanges();
    responder(filas);
    await estabilizar(fixture);
    return fixture;
  }

  function responder(filas: object[]): void {
    httpMock
      .expectOne(
        (p: HttpRequest<unknown>) =>
          p.method === 'GET' && p.url === `${BASE}/movimientos` && p.params.get('limite') === '200',
      )
      .flush(filas);
    httpMock
      .expectOne((p) => p.method === 'GET' && p.url === `${BASE}/movimientos/resumen`)
      .flush(RESUMEN);
  }

  async function estabilizar(fixture: ComponentFixture<MovimientosPage>): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function boton(raiz: Element, rotulo: string): HTMLButtonElement {
    const encontrado = Array.from(raiz.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === rotulo,
    );
    if (!encontrado) {
      throw new Error(`No hay botón "${rotulo}"`);
    }
    return encontrado;
  }

  function tipear(
    fixture: ComponentFixture<MovimientosPage>,
    selector: string,
    valor: string,
  ): void {
    const campo = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(selector)!;
    campo.value = valor;
    campo.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }
});
