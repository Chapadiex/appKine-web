import { vi } from 'vitest';
import { HttpRequest, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { MovimientosDeLaSede } from './movimientos-de-la-sede';
import { CambiosEnVivo } from '../../../../core/services/cambios-en-vivo';
import {
  CambiosEnVivoFalso,
  pasarLaEsperaDeEventos,
} from '../../../../core/testing/cambios-en-vivo-falso';
import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { RegresoStore } from '../../../../core/services/regreso.store';
import { RUTA_PERMISOS_EFECTIVOS } from '../../../../core/testing/rutas-api';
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
 * Spec de la tabla de movimientos de la caja: la lista única del período con quién pagó o cobró,
 * el detalle de cada movimiento con su reversión, y el registro de un ingreso suelto.
 */
describe('MovimientosDeLaSede', () => {
  let httpMock: HttpTestingController;
  let enVivo: CambiosEnVivoFalso;

  beforeEach(async () => {
    enVivo = new CambiosEnVivoFalso();
    await TestBed.configureTestingModule({
      imports: [MovimientosDeLaSede],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
        { provide: CambiosEnVivo, useValue: enVivo },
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

  describe('en vivo', () => {
    const NUEVO = {
      movimiento: {
        ...DE_COBRO.movimiento,
        id: 3,
        medio: 'EFECTIVO',
        importe: 4500,
        concepto: 'Cobro N.º 15',
        registradoEn: '2026-10-07T16:02:00Z',
      },
      contraparte: { tipo: 'PACIENTE', id: 41, nombre: 'Strudel, Juan' },
    };

    async function releer(
      fixture: ComponentFixture<MovimientosDeLaSede>,
      filas: object[],
    ): Promise<void> {
      await pasarLaEsperaDeEventos();
      responder(filas);
      await estabilizar(fixture);
    }

    const raizDe = (fixture: ComponentFixture<MovimientosDeLaSede>): HTMLElement =>
      fixture.nativeElement as HTMLElement;

    const aviso = (fixture: ComponentFixture<MovimientosDeLaSede>): string =>
      (raizDe(fixture).querySelector('app-aviso-en-vivo')?.textContent ?? '').replace(/\s+/g, ' ');

    it('un cobro ajeno entra marcado y se avisa con importe y persona', async () => {
      const fixture = await montar([DE_COBRO]);

      enVivo.emitir({ tema: 'caja', ids: [3] });
      await releer(fixture, [NUEVO, DE_COBRO]);

      const filas = raizDe(fixture).querySelectorAll('tbody tr');
      expect(filas[0].classList).toContain('recien');
      expect(filas[0].querySelector('.marca-nuevo')?.textContent).toContain('Nuevo');
      expect(filas[1].classList).not.toContain('recien');
      expect(aviso(fixture)).toMatch(/Cobro nuevo: \$\s?4\.500,00 de Strudel, Juan/);
      expect(aviso(fixture)).toContain('Efectivo');
      expect(aviso(fixture)).not.toContain('Ver el movimiento');
    });

    it('fuera del filtro lo dice y «Ver el movimiento» abre su detalle', async () => {
      const fixture = await montar([GASTO]);
      elegirOpcion(fixture, '#movimientos-tipo', 'EGRESO');

      enVivo.emitir({ tema: 'caja', ids: [3] });
      await releer(fixture, [NUEVO, GASTO]);

      expect(aviso(fixture)).toContain('No entra en el filtro que estás usando.');
      boton(raizDe(fixture), 'Ver el movimiento').click();
      fixture.detectChanges();
      expect(raizDe(fixture).querySelector('app-panel-lateral')?.textContent).toContain(
        'Cobro N.º 15',
      );
    });

    it('lo propio y las reversiones no se avisan', async () => {
      const fixture = await montar([GASTO]);
      const reversion = {
        movimiento: {
          ...GASTO.movimiento,
          id: 4,
          tipo: 'REVERSION_DE_EGRESO',
          tipoOrigen: 'REVERSION',
          movimientoOrigenId: 2,
        },
      };

      enVivo.emitir({ tema: 'caja', ids: [3], propio: true });
      enVivo.emitir({ tema: 'caja', ids: [4] });
      await releer(fixture, [NUEVO, reversion, GASTO]);

      expect(raizDe(fixture).querySelectorAll('tbody tr.recien')).toHaveLength(2);
      expect(raizDe(fixture).querySelectorAll('.marca-nuevo')).toHaveLength(1);
      expect(aviso(fixture).trim()).toBe('');
    });
  });

  it('lista todo lo que movió plata con quién, y el detalle enlaza a su cuenta', async () => {
    const fixture = await montar([DE_COBRO, GASTO]);
    const raiz = fixture.nativeElement as HTMLElement;

    const filas = raiz.querySelectorAll('tbody tr');
    expect(filas).toHaveLength(2);
    expect(filas[0].textContent).toContain('Cobro a paciente');
    expect(filas[0].textContent).toContain('+ $');
    expect(filas[0].textContent).toContain('Pérez, Ana');
    expect(filas[1].textContent).toContain('Insumos de limpieza');
    expect(filas[1].textContent).toContain('− $');
    expect((raiz.textContent ?? '').replace(/\s+/g, '')).toContain('neto$1.700,00');

    (filas[0] as HTMLElement).click();
    fixture.detectChanges();
    const panel = raiz.querySelector('app-panel-lateral')!;
    expect(panel.textContent).toContain('Pérez, Ana');
    expect(panel.querySelector('a[href="/pacientes/40/cuenta-corriente"]')).not.toBeNull();
    expect(panel.textContent).toContain('se anula desde Pagos y saldos');

    (panel.querySelector('button[aria-label="Cerrar el panel"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(raiz.querySelector('app-panel-lateral')).toBeNull();
  });

  it('al ir a otra pantalla deja «Volver a la caja», y al volver reabre el mismo movimiento', async () => {
    const regresos = TestBed.inject(RegresoStore);
    const primera = await montar([DE_COBRO, GASTO]);
    primera.componentInstance['recordarRegreso'](DE_COBRO as never);
    expect(regresos.regreso()?.etiqueta).toBe('Volver a la caja');
    primera.destroy();

    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    regresos.volver();
    const fixture = await montar([DE_COBRO, GASTO]);
    const panel = (fixture.nativeElement as HTMLElement).querySelector('app-panel-lateral');
    expect(panel?.textContent).toContain('Pérez, Ana');
  });

  it('un gasto manual se revierte desde su detalle con motivo, sólo con caja abierta', async () => {
    const fixture = await montar([GASTO]);
    const raiz = fixture.nativeElement as HTMLElement;
    let cambios = 0;
    fixture.componentInstance.cambio.subscribe(() => cambios++);

    boton(raiz, 'Insumos de limpieza').click();
    fixture.detectChanges();
    expect(raiz.textContent).not.toContain('Revertir el movimiento');

    fixture.componentRef.setInput('hayCajaAbierta', true);
    fixture.detectChanges();
    boton(raiz, 'Revertir el movimiento').click();
    fixture.detectChanges();
    tipear(fixture, '#motivo-reversion', 'Mal cargado');
    raiz.querySelector('#motivo-reversion')!.closest('form')!.dispatchEvent(new Event('submit'));
    const pedido = httpMock.expectOne(
      (p) => p.method === 'POST' && p.url === `${BASE}/caja/movimientos/2/reversion`,
    );
    expect(pedido.request.body).toEqual({ motivo: 'Mal cargado' });
    pedido.flush({ id: 3 });

    responder([]);
    await estabilizar(fixture);
    expect(raiz.querySelector('app-panel-lateral')).toBeNull();
    expect(cambios).toBe(1);
  });

  it('registra otro ingreso con clave de idempotencia y relee la lista', async () => {
    const fixture = await montar([]);
    const raiz = fixture.nativeElement as HTMLElement;

    fixture.componentInstance.abrirPanel();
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
    // El primer clic muestra el resumen; «Confirmar» registra (09/12/2026).
    expect(raiz.querySelector('.a-confirmar')?.textContent).toContain('Confirmá');
    boton(raiz.querySelector('app-panel-lateral')!, 'Confirmar').click();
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

  it('busca por lo que muestra la fila: nombre, medio, tipo, origen y fecha, sin mayúsculas ni tildes', async () => {
    const fixture = await montar([DE_COBRO, GASTO]);
    const raiz = fixture.nativeElement as HTMLElement;

    for (const texto of ['PEREZ ana', 'debito', 'efectivo', 'egreso', 'manual', '06/10/2026']) {
      tipear(fixture, '#movimientos-q', texto);
      expect(raiz.querySelectorAll('tbody tr'), texto).toHaveLength(1);
    }
  });

  it('busca, filtra y limpia sobre la lista del período', async () => {
    const fixture = await montar([DE_COBRO, GASTO]);
    const raiz = fixture.nativeElement as HTMLElement;

    tipear(fixture, '#movimientos-q', 'limpieza');
    expect(raiz.querySelectorAll('tbody tr')).toHaveLength(1);

    tipear(fixture, '#movimientos-q', 'no existe');
    expect(raiz.textContent).toContain('No hay movimientos con esos filtros');
    boton(raiz, 'Limpiar filtros').click();
    fixture.detectChanges();
    expect(raiz.querySelectorAll('tbody tr')).toHaveLength(2);

    elegirOpcion(fixture, '#movimientos-tipo', 'EGRESO');
    elegirOpcion(fixture, '#movimientos-origen', 'MANUAL');
    elegirOpcion(fixture, '#movimientos-medio', 'EFECTIVO');
    expect(raiz.querySelectorAll('tbody tr')).toHaveLength(1);

    // El "Limpiar filtros" de la barra vuelve todo a su valor por defecto.
    boton(raiz.querySelector('app-filtros')!, 'Limpiar filtros').click();
    fixture.detectChanges();
    expect(raiz.querySelectorAll('tbody tr')).toHaveLength(2);
  });

  it('un cambio de fechas cancela la lectura anterior y la última manda', async () => {
    const fixture = await montar([]);

    cambiarFecha(fixture, '#movimientos-desde', '2026-09-01');
    cambiarFecha(fixture, '#movimientos-desde', '2026-08-01');
    const pedidos = httpMock.match((p) => p.method === 'GET' && p.url === `${BASE}/movimientos`);
    expect(pedidos).toHaveLength(2);
    expect(pedidos[0].cancelled).toBe(true);
    expect(pedidos[1].request.params.get('desde')).toBe('2026-08-01');
    pedidos[1].flush([DE_COBRO]);
    httpMock
      .match((p) => p.method === 'GET' && p.url === `${BASE}/movimientos/resumen`)
      .filter((p) => !p.cancelled)
      .forEach((p) => p.flush(RESUMEN));
    await estabilizar(fixture);
    expect((fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr')).toHaveLength(1);

    cambiarFecha(fixture, '#movimientos-hasta', '2026-07-01');
    expect(fixture.nativeElement.textContent).toContain('no puede ser posterior');
  });

  it('el pago de una obra social trae sus liquidaciones con saldo para repartir', async () => {
    const fixture = await montar([], ['cobro:register']);
    const raiz = fixture.nativeElement as HTMLElement;

    fixture.componentInstance.abrirPanel();
    fixture.detectChanges();
    elegirClase(fixture, 'OBRA_SOCIAL');
    httpMock.expectOne('/api/v1/financiadores').flush([{ id: 5, nombre: 'Obra Social Demo' }]);
    await estabilizar(fixture);

    elegirOpcion(fixture, '#registrar-financiador', '5');
    const cuenta = `${BASE}/financiadores/5/estado-de-cuenta`;
    httpMock.expectOne(cuenta).flush(null, { status: 500, statusText: 'Error' });
    await estabilizar(fixture);
    boton(raiz, 'Reintentar').click();
    httpMock.expectOne(cuenta).flush({
      saldo: 1000,
      tramos: [],
      liquidaciones: [{ presentacionId: 8, numero: 3, saldo: 1000 }],
    });
    await estabilizar(fixture);
    expect(raiz.querySelector('app-reparto-de-ingreso')).not.toBeNull();

    elegirOpcion(fixture, '#registrar-financiador', '');
    expect(raiz.querySelector('app-reparto-de-ingreso')).toBeNull();
  });

  it('el cobro a un paciente busca personas y lleva a su cobro', async () => {
    const fixture = await montar([], ['cobro:register', 'paciente:read']);
    const raiz = fixture.nativeElement as HTMLElement;

    fixture.componentInstance.abrirPanel();
    fixture.detectChanges();
    elegirClase(fixture, 'PACIENTE');
    tipear(fixture, '#registrar-paciente', 'Perez');
    raiz.querySelector('#registrar-paciente')!.closest('form')!.dispatchEvent(new Event('submit'));
    const busqueda = httpMock.expectOne((p) => p.method === 'GET' && p.url === '/api/v1/personas');
    expect(busqueda.request.params.get('q')).toBe('Perez');
    expect(busqueda.request.params.get('perfil')).toBeNull();
    busqueda.flush({ content: [{ id: 40, apellido: 'Pérez', nombre: 'Ana' }] });
    await estabilizar(fixture);

    const elegir = raiz.querySelector<HTMLButtonElement>('.resultados-de-paciente button')!;
    expect(elegir.textContent).toContain('Pérez, Ana');
  });

  it('la pestaña Egresos por pagar lista los egresos de la sede', async () => {
    const fixture = await montar([]);
    const raiz = fixture.nativeElement as HTMLElement;

    boton(raiz, 'Egresos por pagar').click();
    fixture.detectChanges();
    httpMock.expectOne(`${BASE}/egresos/resumen`).flush({ porMoneda: [] });
    httpMock.expectOne((p) => p.url === `${BASE}/egresos`).flush([]);
    await estabilizar(fixture);
    expect(raiz.querySelector('#panel-por-pagar app-egresos-por-pagar')).not.toBeNull();
    expect(raiz.textContent).toContain('Este mes todavía no hay egresos');
  });

  it('un egreso ofrece cargar la factura o un gasto, y avisa si la caja está cerrada', async () => {
    const fixture = await montar([]);
    const raiz = fixture.nativeElement as HTMLElement;

    fixture.componentInstance.abrirPanel();
    fixture.detectChanges();
    boton(raiz, 'Egreso').click();
    fixture.detectChanges();
    elegirClase(fixture, 'FACTURA');
    // La factura se carga en el mismo panel desde el 08/12/2026: el alta pide colaboradores y servicios.
    expect(raiz.querySelector('app-alta-de-egreso #alta-concepto')).not.toBeNull();
    httpMock
      .expectOne((p) => p.url === '/api/v1/organizations/1/memberships')
      .flush({ content: [] });
    httpMock.expectOne((p) => p.url === `${BASE}/ofertas`).flush([]);

    elegirClase(fixture, 'GASTO_EN_EL_ACTO');
    httpMock.expectOne((p) => p.method === 'GET' && p.url === `${BASE}/caja/jornadas`).flush([]);
    await estabilizar(fixture);
    expect(raiz.textContent).toContain('La caja está cerrada');
    elegirOpcion(fixture, '#manual-medio', 'TRANSFERENCIA');

    // Con la clase elegida, la elección está plegada: «Cambiar» la vuelve a abrir.
    reabrirEleccion(fixture);
    boton(raiz, 'Ingreso').click();
    fixture.detectChanges();
    elegirClase(fixture, 'OTRO_INGRESO');
    httpMock
      .expectOne((p) => p.method === 'GET' && p.url === `${BASE}/caja/jornadas`)
      .flush([{ id: 77, estado: 'ABIERTA', moneda: 'ARS', fechaNegocio: '2020-01-02' }]);
    await estabilizar(fixture);
    expect(raiz.textContent).toContain('La caja abierta es del');

    boton(raiz, 'Cancelar').click();
    fixture.detectChanges();
    expect(raiz.querySelector('app-panel-lateral')).toBeNull();
  });

  async function montar(
    filas: object[],
    otorgados: string[] = [],
  ): Promise<ComponentFixture<MovimientosDeLaSede>> {
    if (otorgados.length > 0) {
      TestBed.inject(PermissionsStore).cargar().subscribe();
      httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: otorgados });
    }
    const fixture = TestBed.createComponent(MovimientosDeLaSede);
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

  async function estabilizar(fixture: ComponentFixture<MovimientosDeLaSede>): Promise<void> {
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

  function reabrirEleccion(fixture: ComponentFixture<MovimientosDeLaSede>): void {
    const cambiar = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
        '.eleccion-hecha button',
      ),
    ][0];
    if (cambiar) {
      cambiar.click();
      fixture.detectChanges();
    }
  }

  function elegirClase(fixture: ComponentFixture<MovimientosDeLaSede>, clase: string): void {
    reabrirEleccion(fixture);
    const opcion = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
      `input[value="${clase}"]`,
    )!;
    opcion.checked = true;
    opcion.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  function elegirOpcion(
    fixture: ComponentFixture<MovimientosDeLaSede>,
    selector: string,
    valor: string,
  ): void {
    const campo = (fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>(
      selector,
    )!;
    campo.value = valor;
    campo.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  function cambiarFecha(
    fixture: ComponentFixture<MovimientosDeLaSede>,
    selector: string,
    valor: string,
  ): void {
    const campo = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(selector)!;
    campo.value = valor;
    campo.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  function tipear(
    fixture: ComponentFixture<MovimientosDeLaSede>,
    selector: string,
    valor: string,
  ): void {
    const campo = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(selector)!;
    campo.value = valor;
    campo.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }
});
