import { AvisosStore } from '../../../../core/services/avisos.store';
import { HttpRequest, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { CajaPage } from './caja-page';
import { CambiosEnVivo } from '../../../../core/services/cambios-en-vivo';
import {
  CambiosEnVivoFalso,
  pasarLaEsperaDeEventos,
} from '../../../../core/testing/cambios-en-vivo-falso';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { provideApi } from '../../../../api/generated/provide-api';

const CONSULTORIO = 3;
const JORNADA_ID = 77;
const BASE = `/api/v1/consultorios/${CONSULTORIO}/caja`;
/** Movimientos del periodo: la tabla unica de la caja (08/12/2026). */
const PERIODO = `/api/v1/consultorios/${CONSULTORIO}/movimientos`;
const RESUMEN = { desde: '2026-10-07', hasta: '2026-10-07', ingresos: 0, egresos: 0, neto: 0 };

const JORNADA = {
  id: JORNADA_ID,
  consultorioId: CONSULTORIO,
  estado: 'ABIERTA',
  moneda: 'ARS',
  fechaNegocio: '2026-10-07',
  abiertaEn: '2026-10-07T11:00:00Z',
  saldoInicial: 1000,
  saldoTeorico: 1500.5,
  totalesPorMedio: [
    { medio: 'EFECTIVO', total: 500.5, afectaArqueo: true, ingresos: 700.5, egresos: 200 },
    { medio: 'TARJETA_DEBITO', total: 2000, afectaArqueo: false, ingresos: 2000, egresos: 0 },
  ],
  // DP-45: lo que entro y salio de la jornada, neto de reversiones, calculado por el servidor.
  resumen: {
    ingresos: 2700.5,
    egresos: 200,
    efectivoIngresos: 700.5,
    efectivoEgresos: 200,
    otrosMediosIngresos: 2000,
    otrosMediosEgresos: 0,
    cantidadMovimientos: 4,
  },
};

const MANUAL = {
  id: 501,
  jornadaCajaId: JORNADA_ID,
  tipo: 'INGRESO',
  tipoOrigen: 'MANUAL',
  medio: 'EFECTIVO',
  importe: 500.5,
  moneda: 'ARS',
  concepto: 'Cambio para el día',
  registradoEn: '2026-10-07T11:05:00Z',
};

const DE_COBRO = {
  id: 502,
  jornadaCajaId: JORNADA_ID,
  tipo: 'INGRESO',
  tipoOrigen: 'COBRO',
  medio: 'TARJETA_DEBITO',
  importe: 2000,
  moneda: 'ARS',
  concepto: 'Cobro N.º 14',
  registradoEn: '2026-10-07T12:00:00Z',
};

/**
 * Spec de la caja diaria (M20, AKINE-07.03).
 *
 * <p>Cubre lo que decide comportamiento: encontrar la jornada abierta, abrir, la tabla unica de
 * movimientos con su detalle, revertir solo lo manual, y el arqueo — el motivo cuando no cuadra y
 * el 409 cuando el teorico cambio mientras se contaba.
 */
describe('CajaPage', () => {
  let httpMock: HttpTestingController;
  let tenantContext: TenantContextStore;
  let enVivo: CambiosEnVivoFalso;

  beforeEach(async () => {
    enVivo = new CambiosEnVivoFalso();
    await TestBed.configureTestingModule({
      imports: [CajaPage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
        { provide: CambiosEnVivo, useValue: enVivo },
      ],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    tenantContext = TestBed.inject(TenantContextStore);
  });

  afterEach(() => {
    httpMock.verify();
  });

  describe('en vivo', () => {
    const CON_MAS = {
      ...JORNADA,
      saldoTeorico: 6000.5,
      resumen: { ...JORNADA.resumen, ingresos: 7200.5 },
    };

    async function releer(
      fixture: ComponentFixture<CajaPage>,
      jornada: object | null,
    ): Promise<void> {
      await pasarLaEsperaDeEventos();
      httpMock
        .expectOne(esJornadaAbierta)
        .flush(jornada === null ? [] : [{ ...JORNADA, totalesPorMedio: [] }]);
      if (jornada !== null) {
        httpMock.expectOne(`${BASE}/jornadas/${JORNADA_ID}`).flush(jornada);
      }
      await responderMovimientos(fixture, []);
    }

    const elemento = (fixture: ComponentFixture<CajaPage>): HTMLElement =>
      fixture.nativeElement as HTMLElement;

    it('relee las cifras sin desmontar nada y marca las que cambiaron', async () => {
      const fixture = await montarAbierta([]);

      enVivo.emitir({ tema: 'caja', ids: [503] });
      await releer(fixture, CON_MAS);

      const marcadas = Array.from(elemento(fixture).querySelectorAll('dd.recien')).map((dd) =>
        dd.textContent?.replace(/\s+/g, ' ').trim(),
      );
      expect(marcadas).toHaveLength(2);
      expect(marcadas[0]).toContain('6.000,50');
      expect(marcadas[1]).toContain('7.200,50');
    });

    it('lo contado se manda contra el teórico que se veía al escribirlo', async () => {
      const fixture = await montarAbierta([]);
      apretar(fixture, 'Arquear y cerrar');
      tipear(fixture, '#cierre-declarado', '1500,50');

      enVivo.emitir({ tema: 'caja', ids: [503] });
      await releer(fixture, CON_MAS);

      // El panel sigue abierto y con lo escrito; la diferencia ya se ve contra el saldo nuevo.
      expect(elemento(fixture).querySelector<HTMLInputElement>('#cierre-declarado')?.value).toBe(
        '1500,50',
      );
      tipear(fixture, '#cierre-motivo', 'Falta contar');
      apretar(fixture, 'Cerrar la caja');
      const pedido = httpMock.expectOne((p) => p.url === `${BASE}/jornadas/${JORNADA_ID}/cierre`);
      expect(pedido.request.body.saldoTeoricoEsperado).toBe(1500.5);
      pedido.flush(
        { type: 'https://akine.app/problems/caja-saldo-cambio', status: 409 },
        { status: 409, statusText: 'C' },
      );
    });

    it('si otro cierra la caja con el panel abierto, se aplica recién al cerrarlo', async () => {
      const fixture = await montarAbierta([]);
      apretar(fixture, 'Arquear y cerrar');

      enVivo.emitir({ tema: 'caja', tipo: 'cambio' });
      await releer(fixture, null);
      expect(elemento(fixture).querySelector('#cierre-declarado')).not.toBeNull();

      apretar(fixture, 'Seguir con la caja abierta');
      await responderMovimientos(fixture, []);
      expect(texto(fixture)).toContain('La caja está cerrada');
    });

    it('que el refresco del token vuelva a fijar la sede no cierra el panel', async () => {
      const fixture = await montarAbierta([]);
      apretar(fixture, 'Arquear y cerrar');

      seleccionarSede();
      fixture.detectChanges();

      expect(elemento(fixture).querySelector('#cierre-declarado')).not.toBeNull();
    });
  });

  it('sin jornada abierta ofrece abrir la caja y manda el saldo contado', async () => {
    const fixture = await montarCerrada();
    expect(texto(fixture)).toContain('La caja está cerrada');

    tipear(fixture, '#apertura-saldo', '250,5');
    apretar(fixture, 'Abrir la caja');

    const pedido = httpMock.expectOne((p) => p.method === 'POST' && p.url === `${BASE}/jornadas`);
    expect(pedido.request.body).toEqual({ moneda: 'ARS', saldoInicial: 250.5 });
    pedido.flush(JORNADA);

    await responderAbierta(fixture, []);
    const [aviso] = TestBed.inject(AvisosStore).avisos();
    expect(aviso?.titulo).toBe('Caja abierta');
    expect(aviso?.descripcion).toContain('250,50');
    expect(texto(fixture)).toContain('En estas fechas no se movió plata');
  });

  it('con jornada abierta muestra el teorico, el desglose y los movimientos', async () => {
    const fixture = await montarAbierta([{ movimiento: MANUAL }, { movimiento: DE_COBRO }]);

    const contenido = texto(fixture);
    expect(contenido).toContain('1.500,50');
    expect(contenido).toContain('Tarjeta de debito');
    expect(contenido).toContain('Cambio para el día');
    expect(contenido).toContain('Cobro N.º 14');
    // La tira de la jornada (DP-45): los totales del servidor, sin sumar nada aca.
    const tira = contenido.replace(/\s+/g, '');
    expect(tira).toContain('Ingresosdelajornada$2.700,50');
    expect(tira).toContain('Egresosdelajornada$200,00');
    // UX-15: la jornada es una banda de indicadores, no una tarjeta; los movimientos se ordenan
    // y tienen el pie estandar.
    const raiz = fixture.nativeElement as HTMLElement;
    expect(raiz.querySelector('.banda-de-caja')?.classList.contains('tarjeta')).toBe(false);
    expect(raiz.querySelectorAll('.banda-de-caja dl.cifras')).toHaveLength(1);
    expect(contenido).toContain('Mostrando 1–2 de 2');
    Array.from(raiz.querySelectorAll<HTMLButtonElement>('th button'))
      .find((b) => b.textContent?.trim() === 'Quién y concepto')!
      .click();
    fixture.detectChanges();
    expect(raiz.querySelector('tbody tr')?.textContent).toContain('Cambio para el día');
    Array.from(raiz.querySelectorAll<HTMLButtonElement>('th button'))
      .find((b) => b.textContent?.trim() === 'Quién y concepto')!
      .click();
    fixture.detectChanges();
    expect(raiz.querySelector('tbody tr')?.textContent).toContain('Cobro N.º 14');

    // Lo que entro y salio por medio se abre a pedido.
    apretar(fixture, 'Ver detalle por medio');
    const detalle = (raiz.querySelector('app-panel-lateral')?.textContent ?? '').replace(
      /\s+/g,
      '',
    );
    expect(detalle).toContain('$700,50$200,00$500,50');
    expect(detalle).toContain('Ingresosenefectivo$700,50');
    expect(detalle).toContain('Ingresosporotrosmedios$2.000,00');

    // La X del panel lo cierra.
    (raiz.querySelector('button[aria-label="Cerrar el panel"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(raiz.querySelector('app-panel-lateral')).toBeNull();
  });

  it('Registrar abre el panel de la tabla de movimientos, abierta o cerrada', async () => {
    const fixture = await montarCerrada();

    apretar(fixture, 'Registrar');
    expect(texto(fixture)).toContain('Registrar un movimiento');
  });

  it('un clic en un movimiento muestra su detalle, y el de un cobro no se revierte', async () => {
    const fixture = await montarAbierta([
      { movimiento: DE_COBRO, contraparte: { tipo: 'PACIENTE', id: 40, nombre: 'Pérez, Ana' } },
    ]);
    const raiz = fixture.nativeElement as HTMLElement;

    raiz.querySelector<HTMLElement>('tbody tr')!.click();
    fixture.detectChanges();

    const panel = raiz.querySelector('app-panel-lateral')!;
    expect(panel.textContent).toContain('Detalle del movimiento');
    expect(panel.textContent).toContain('Cobro N.º 14');
    expect(panel.textContent).toContain('Pérez, Ana');
    expect(panel.querySelector('a[href="/pacientes/40/cuenta-corriente/cobros"]')).not.toBeNull();
    expect(botones(fixture, 'Revertir el movimiento')).toHaveLength(0);
  });

  it('revertir un manual desde su detalle exige motivo y lo manda', async () => {
    const fixture = await montarAbierta([{ movimiento: MANUAL }]);

    apretar(fixture, 'Cambio para el día');
    apretar(fixture, 'Revertir el movimiento');
    expect(boton(fixture, 'Confirmar la reversión').disabled).toBe(true);

    tipear(fixture, '#motivo-reversion', 'Cargado dos veces');
    apretar(fixture, 'Confirmar la reversión');

    const pedido = httpMock.expectOne(
      (p) => p.method === 'POST' && p.url === `${BASE}/movimientos/${MANUAL.id}/reversion`,
    );
    expect(pedido.request.body).toEqual({ motivo: 'Cargado dos veces' });
    pedido.flush({
      ...MANUAL,
      id: 503,
      tipo: 'REVERSION_DE_INGRESO',
      tipoOrigen: 'REVERSION',
      movimientoOrigenId: MANUAL.id,
      motivo: 'Cargado dos veces',
    });

    await recargarAbierta(fixture, [
      { movimiento: MANUAL },
      {
        movimiento: {
          ...MANUAL,
          id: 503,
          tipo: 'REVERSION_DE_INGRESO',
          tipoOrigen: 'REVERSION',
          movimientoOrigenId: MANUAL.id,
        },
      },
    ]);
    expect(TestBed.inject(AvisosStore).avisos()[0]?.titulo).toBe('Movimiento revertido');
    expect((fixture.nativeElement as HTMLElement).querySelector('app-panel-lateral')).toBeNull();

    // El detalle del original dice que ya se revirtio y no ofrece hacerlo otra vez.
    apretar(fixture, 'Cambio para el día');
    expect(texto(fixture)).toContain('Revertido');
    expect(botones(fixture, 'Revertir el movimiento')).toHaveLength(0);
  });

  it('un arqueo que no cuadra pide motivo y manda el teorico que se mostraba', async () => {
    const fixture = await montarAbierta([]);

    apretar(fixture, 'Arquear y cerrar');
    tipear(fixture, '#cierre-declarado', '1400');
    expect(texto(fixture)).toContain('Faltante de');
    expect(boton(fixture, 'Cerrar la caja').disabled).toBe(true);

    tipear(fixture, '#cierre-motivo', 'Vuelto mal dado');
    apretar(fixture, 'Cerrar la caja');

    const pedido = httpMock.expectOne(
      (p) => p.method === 'POST' && p.url === `${BASE}/jornadas/${JORNADA_ID}/cierre`,
    );
    expect(pedido.request.body).toEqual({
      saldoDeclarado: 1400,
      saldoTeoricoEsperado: 1500.5,
      motivoDiferencia: 'Vuelto mal dado',
    });
    pedido.flush({
      ...JORNADA,
      estado: 'CERRADA',
      saldoDeclarado: 1400,
      saldoTeoricoCierre: 1500.5,
      diferencia: -100.5,
      motivoDiferencia: 'Vuelto mal dado',
    });
    await estabilizar(fixture);
    await responderMovimientos(fixture, []);

    const contenido = texto(fixture);
    expect(contenido).toContain('Arqueo registrado');
    expect(contenido).toContain('Faltante de');
    expect(contenido).toContain('La caja está cerrada');
    expect(TestBed.inject(AvisosStore).avisos()[0]?.titulo).toBe('Caja cerrada');
  });

  it('si el teorico cambio mientras se contaba, no cierra y ofrece recargar', async () => {
    const fixture = await montarAbierta([]);

    apretar(fixture, 'Arquear y cerrar');
    tipear(fixture, '#cierre-declarado', '1500,50');
    expect(texto(fixture)).toContain('coincide con lo que debería haber');
    apretar(fixture, 'Cerrar la caja');

    const pedido = httpMock.expectOne(
      (p) => p.method === 'POST' && p.url === `${BASE}/jornadas/${JORNADA_ID}/cierre`,
    );
    expect((pedido.request.body as Record<string, unknown>)['motivoDiferencia']).toBeUndefined();
    pedido.flush(
      { type: 'https://akine.app/problems/caja-saldo-cambio', status: 409 },
      { status: 409, statusText: 'Conflict' },
    );
    await estabilizar(fixture);

    const alerta = (fixture.nativeElement as HTMLElement).querySelector(
      'app-panel-lateral app-alerta',
    );
    expect(alerta?.className).toContain('alerta--advertencia');
    expect(alerta?.textContent).toContain('el saldo teorico cambio');
    apretar(fixture, 'Recargar la caja');
    await recargarAbierta(fixture, []);
    // La relectura no desmonta nada: el panel y lo contado siguen ahi.
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('#cierre-declarado'),
    ).not.toBeNull();
  });

  it('una relectura en vuelo no pisa un cierre que ya salio bien', async () => {
    const fixture = await montarAbierta([]);

    apretar(fixture, 'Actualizar');
    apretar(fixture, 'Arquear y cerrar');
    tipear(fixture, '#cierre-declarado', '1500,50');
    apretar(fixture, 'Cerrar la caja');
    httpMock
      .expectOne((p) => p.method === 'POST' && p.url === `${BASE}/jornadas/${JORNADA_ID}/cierre`)
      .flush({ ...JORNADA, estado: 'CERRADA', saldoDeclarado: 1500.5, diferencia: 0 });
    await estabilizar(fixture);

    await recargarAbierta(fixture, []);
    expect(texto(fixture)).toContain('Arqueo registrado');
    expect(texto(fixture)).toContain('La caja está cerrada');
  });

  it('sin sede en el contexto no pide nada y manda al selector', async () => {
    const fixture = TestBed.createComponent(CajaPage);
    fixture.detectChanges();
    await estabilizar(fixture);

    httpMock.expectNone(() => true);
    expect(texto(fixture)).toContain('Eligi una organización');
  });

  it('si la carga falla ofrece reintentar', async () => {
    seleccionarSede();
    const fixture = TestBed.createComponent(CajaPage);
    fixture.detectChanges();
    httpMock
      .expectOne(esJornadaAbierta)
      .flush({ status: 500 }, { status: 500, statusText: 'Server Error' });
    await estabilizar(fixture);

    expect(texto(fixture)).toContain('No se pudo cargar la caja');
    apretar(fixture, 'Reintentar');
    httpMock.expectOne(esJornadaAbierta).flush([]);
    await responderMovimientos(fixture, []);
  });

  it(
    'no tiene violaciones de accesibilidad con la caja abierta y una reversión en curso',
    async () => {
      const fixture = await montarAbierta([{ movimiento: MANUAL }, { movimiento: DE_COBRO }]);
      apretar(fixture, 'Cambio para el día');
      apretar(fixture, 'Revertir el movimiento');
      await estabilizar(fixture);

      await esperarSinViolaciones(fixture.nativeElement as HTMLElement);
    },
    TIMEOUT_AXE,
  );

  // -------------------------------------------------------------------------------------
  // Apoyo
  // -------------------------------------------------------------------------------------

  function seleccionarSede(): void {
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: CONSULTORIO,
      consultorioName: 'Sede Centro',
    });
  }

  async function montarCerrada(): Promise<ComponentFixture<CajaPage>> {
    seleccionarSede();
    const fixture = TestBed.createComponent(CajaPage);
    fixture.detectChanges();
    httpMock.expectOne(esJornadaAbierta).flush([]);
    await responderMovimientos(fixture, []);
    return fixture;
  }

  async function montarAbierta(movimientos: object[]): Promise<ComponentFixture<CajaPage>> {
    seleccionarSede();
    const fixture = TestBed.createComponent(CajaPage);
    fixture.detectChanges();
    await recargarAbierta(fixture, movimientos);
    return fixture;
  }

  async function recargarAbierta(
    fixture: ComponentFixture<CajaPage>,
    movimientos: object[],
  ): Promise<void> {
    httpMock.expectOne(esJornadaAbierta).flush([{ ...JORNADA, totalesPorMedio: [] }]);
    await responderAbierta(fixture, movimientos);
  }

  async function responderAbierta(
    fixture: ComponentFixture<CajaPage>,
    movimientos: object[],
  ): Promise<void> {
    // Despues de abrir, la pantalla relee la jornada abierta antes de pedir el detalle.
    httpMock
      .match((p) => p.method === 'GET' && p.url === `${BASE}/jornadas`)
      .forEach((p) => p.flush([{ ...JORNADA, totalesPorMedio: [] }]));
    httpMock
      .expectOne((p) => p.method === 'GET' && p.url === `${BASE}/jornadas/${JORNADA_ID}`)
      .flush(JORNADA);
    await responderMovimientos(fixture, movimientos);
  }

  /**
   * La tabla de movimientos pide el periodo y su resumen al montarse, y otra vez cuando la jornada
   * abierta corre el inicio del periodo: se responde lo pendiente hasta que no quede nada.
   */
  async function responderMovimientos(
    fixture: ComponentFixture<CajaPage>,
    filas: object[],
  ): Promise<void> {
    for (let vuelta = 0; vuelta < 4; vuelta++) {
      await estabilizar(fixture);
      const pendientes = httpMock
        .match((p) => p.method === 'GET' && (p.url === PERIODO || p.url === `${PERIODO}/resumen`))
        .filter((p) => !p.cancelled);
      if (pendientes.length === 0) {
        return;
      }
      pendientes.forEach((p) => p.flush(p.request.url === PERIODO ? filas : RESUMEN));
    }
  }

  async function estabilizar(fixture: ComponentFixture<CajaPage>): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function esJornadaAbierta(p: HttpRequest<unknown>): boolean {
    return (
      p.method === 'GET' && p.url === `${BASE}/jornadas` && p.params.get('estado') === 'ABIERTA'
    );
  }

  function botones(fixture: ComponentFixture<CajaPage>, rotulo: string): HTMLButtonElement[] {
    return Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).filter((b) => (b.textContent ?? '').trim() === rotulo);
  }

  function boton(fixture: ComponentFixture<CajaPage>, rotulo: string): HTMLButtonElement {
    const [encontrado] = botones(fixture, rotulo);
    if (encontrado === undefined) {
      throw new Error(`No hay ningún botón rotulado "${rotulo}".`);
    }
    return encontrado;
  }

  function apretar(fixture: ComponentFixture<CajaPage>, rotulo: string): void {
    boton(fixture, rotulo).click();
    fixture.detectChanges();
  }

  function tipear(fixture: ComponentFixture<CajaPage>, selector: string, valor: string): void {
    const campo = fixture.nativeElement.querySelector(selector) as HTMLInputElement;
    campo.value = valor;
    campo.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function texto(fixture: ComponentFixture<CajaPage>): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }
});
