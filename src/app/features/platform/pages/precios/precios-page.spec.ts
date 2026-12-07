import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { PreciosPage } from './precios-page';
import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';

const PRECIOS = '/api/v1/platform/precios';
const CAMBIO = '/api/v1/platform/tipo-de-cambio';
const DESDE = '2026-11-01T00:00:00Z';

const PLANES = [
  {
    code: 'BASE',
    name: 'Inicial',
    ofrecido: true,
    limits: [
      { code: 'MAX_CONSULTORIOS', value: 1 },
      { code: 'MAX_PROFESIONALES', value: 2 },
      { code: 'MAX_PACIENTES', value: 20 },
    ],
  },
  { code: 'CRECIMIENTO', name: 'Consultorio', ofrecido: true },
  { code: 'RED', name: 'Centro', ofrecido: true },
];

const MATRIZ: Record<string, Record<string, number>> = {
  BASE: { ACTIVIDADES: 10, KINESIOLOGIA: 15, AMBOS: 20 },
  CRECIMIENTO: { ACTIVIDADES: 30, KINESIOLOGIA: 50, AMBOS: 65 },
  RED: { ACTIVIDADES: 60, KINESIOLOGIA: 100, AMBOS: 120 },
};

const VIGENTES = {
  precios: [
    ...Object.entries(MATRIZ).flatMap(([codigo, fila]) =>
      Object.entries(fila).map(([servicios, montoMensual]) => ({
        concepto: 'PLAN',
        codigo,
        servicios,
        montoMensual,
        vigenteDesde: DESDE,
      })),
    ),
    { concepto: 'ADICIONAL', codigo: 'IA', montoMensual: 15, vigenteDesde: DESDE },
    { concepto: 'ADICIONAL', codigo: 'IA_PROPIA', montoMensual: 5, vigenteDesde: DESDE },
  ],
  escalones: [{ mesesDesde: 3, porcentaje: 5, vigenteDesde: DESDE }],
};

type Pagina = Record<string, (...a: unknown[]) => unknown>;

describe('PreciosPage', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PreciosPage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  function responderPrecios(vigentes: object = VIGENTES, historial: object[] = []): void {
    httpMock.expectOne((r) => r.url === PRECIOS && r.method === 'GET').flush(vigentes);
    httpMock.expectOne(`${PRECIOS}/historial`).flush(historial);
    httpMock.expectOne((r) => r.url.endsWith('/plans')).flush(PLANES);
  }

  function responderCambio(vigente: object | null = null, historial: object[] = []): void {
    httpMock
      .expectOne((r) => r.url === CAMBIO && r.method === 'GET')
      .flush(vigente === null ? {} : { vigente });
    httpMock.expectOne(`${CAMBIO}/historial`).flush(historial);
  }

  async function abrir(cambio: object | null = null) {
    const fixture = TestBed.createComponent(PreciosPage);
    fixture.detectChanges();
    responderPrecios(VIGENTES, [VIGENTES]);
    responderCambio(cambio);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, pagina: fixture.componentInstance as unknown as Pagina };
  }

  it('muestra la matriz vigente y guarda los nueve precios de plan, la IA y los descuentos', async () => {
    const { fixture, pagina } = await abrir();
    const el = fixture.nativeElement as HTMLElement;
    const matriz = el.querySelector('.precios__matriz') as HTMLTableElement;
    expect(matriz.textContent).toContain('Consultorio');
    expect(matriz.textContent).toContain(
      'Hasta 1 sede · Hasta 2 profesionales · Hasta 20 pacientes',
    );
    const ambos = [...matriz.querySelectorAll('tbody tr')][2];
    expect(ambos.textContent).toContain('Ambos servicios');
    expect(ambos.textContent).toContain('US$ 65');
    expect(matriz.textContent).toContain('+US$ 15');
    expect(el.textContent).toContain('Sin tipo de cambio');

    pagina['abrirEdicion']();
    fixture.detectChanges();
    const celda = el.querySelector<HTMLInputElement>('#precio-CRECIMIENTO-AMBOS');
    expect(celda?.value).toBe('65');
    expect(el.querySelector('label[for="precio-CRECIMIENTO-AMBOS"]')?.textContent).toContain(
      'Precio Consultorio – Ambos servicios',
    );

    pagina['cambiarCelda']('CRECIMIENTO', 'AMBOS', '70,50');
    pagina['agregarEscalon']();
    pagina['cambiarEscalon'](1, 'mesesDesde', '6');
    pagina['cambiarEscalon'](1, 'porcentaje', '10');
    pagina['guardar']();
    pagina['guardar'](); // el segundo clic no manda otra tanda

    const carga = httpMock.expectOne((r) => r.url === PRECIOS && r.method === 'POST');
    const cuerpo = carga.request.body as {
      precios: { concepto: string; codigo: string; servicios?: string; montoMensual: number }[];
      escalones: unknown[];
    };
    const planes = cuerpo.precios.filter((p) => p.concepto === 'PLAN');
    expect(planes).toHaveLength(9);
    expect(planes).toContainEqual({
      concepto: 'PLAN',
      codigo: 'CRECIMIENTO',
      servicios: 'AMBOS',
      montoMensual: 70.5,
    });
    expect(planes).toContainEqual({
      concepto: 'PLAN',
      codigo: 'BASE',
      servicios: 'ACTIVIDADES',
      montoMensual: 10,
    });
    expect(cuerpo.precios).toContainEqual({
      concepto: 'ADICIONAL',
      codigo: 'IA',
      montoMensual: 15,
    });
    expect(cuerpo.precios).toContainEqual({
      concepto: 'ADICIONAL',
      codigo: 'IA_PROPIA',
      montoMensual: 5,
    });
    expect(cuerpo.escalones).toEqual([
      { mesesDesde: 3, porcentaje: 5 },
      { mesesDesde: 6, porcentaje: 10 },
    ]);
    carga.flush(VIGENTES);
    responderPrecios();
  });

  it('una celda con más de dos decimales no se envía', async () => {
    const { fixture, pagina } = await abrir();
    pagina['abrirEdicion']();
    pagina['cambiarCelda']('RED', 'AMBOS', '12,345');
    pagina['guardar']();
    fixture.detectChanges();
    httpMock.expectNone((r) => r.method === 'POST');
    const celda = (fixture.nativeElement as HTMLElement).querySelector('#precio-RED-AMBOS');
    expect(celda?.getAttribute('aria-invalid')).toBe('true');
  });

  it('carga un tipo de cambio y relee el vigente', async () => {
    const { fixture, pagina } = await abrir({ arsPorUsd: 1150, vigenteDesde: DESDE });
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('1 US$ = $ 1.150,00');

    pagina['abrirCambio']();
    fixture.detectChanges();
    const campo = el.querySelector<HTMLInputElement>('#cambio-ars');
    expect(campo).not.toBeNull();
    campo!.value = '1.200,00';
    campo!.dispatchEvent(new Event('input'));
    pagina['guardarCambio']();

    const carga = httpMock.expectOne((r) => r.url === CAMBIO && r.method === 'POST');
    expect(carga.request.body).toEqual({ arsPorUsd: 1200 });
    carga.flush({ arsPorUsd: 1200, vigenteDesde: '2026-11-28T12:00:00Z', cargadoPor: 1 });
    responderCambio({ arsPorUsd: 1200, vigenteDesde: '2026-11-28T12:00:00Z' }, [
      { arsPorUsd: 1200, vigenteDesde: '2026-11-28T12:00:00Z', cargadoPor: 1 },
    ]);
    fixture.detectChanges();
    expect(el.textContent).toContain('1 US$ = $ 1.200,00');
  });

  it('trae el dólar oficial: actualizado, ya al día y fuente caída', async () => {
    const { fixture, pagina } = await abrir({
      arsPorUsd: 1645,
      vigenteDesde: DESDE,
      origen: 'AUTOMATICO',
    });
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Dólar oficial BNA');
    const desdeInternet = (r: { url: string; method: string }) =>
      r.url === `${CAMBIO}/desde-internet` && r.method === 'POST';

    pagina['traerCambioDeInternet']();
    pagina['traerCambioDeInternet']();
    httpMock.expectOne(desdeInternet).flush({ actualizado: true, publicado: 1700, vigente: {} });
    responderCambio({ arsPorUsd: 1700, vigenteDesde: DESDE, origen: 'AUTOMATICO' });

    pagina['traerCambioDeInternet']();
    httpMock.expectOne(desdeInternet).flush({ actualizado: false, publicado: 1700, vigente: {} });
    responderCambio({ arsPorUsd: 1700, vigenteDesde: DESDE, origen: 'MANUAL' });
    fixture.detectChanges();
    expect(el.textContent).toContain('Cargado a mano');

    pagina['traerCambioDeInternet']();
    httpMock
      .expectOne(desdeInternet)
      .flush(
        { type: 'https://akine.app/problems/tipo-de-cambio-no-disponible', status: 503 },
        { status: 503, statusText: 'Service Unavailable' },
      );
    expect(pagina['trayendoCambio']()).toBe(false);
  });

  it('los botones de la pantalla responden: editar, descuentos, tandas y tipo de cambio', async () => {
    const { fixture } = await abrir({ arsPorUsd: 1645, vigenteDesde: DESDE });
    const el = fixture.nativeElement as HTMLElement;
    const boton = (texto: string) =>
      [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
        b.textContent?.includes(texto),
      );
    const clic = (texto: string) => {
      const b = boton(texto);
      expect(b, texto).toBeDefined();
      b!.click();
      fixture.detectChanges();
    };

    clic('Ver matriz');
    clic('Ocultar');
    clic('Editar precios');
    clic('Agregar descuento');
    const filas = el.querySelectorAll('input[type="number"], input[inputmode]');
    filas.forEach((campo) => campo.dispatchEvent(new Event('input')));
    fixture.detectChanges();
    clic('Quitar');
    clic('Cancelar');

    clic('Cargar a mano');
    el.querySelector('#cambio-ars')?.dispatchEvent(new Event('input'));
    el.querySelectorAll('section[aria-labelledby="cambio-titulo"] input').forEach((c) =>
      c.dispatchEvent(new Event('input')),
    );
    clic('Cancelar');

    clic('Traer dólar oficial');
    httpMock
      .expectOne((r) => r.url === `${CAMBIO}/desde-internet`)
      .flush({ actualizado: false, publicado: 1645, vigente: {} });
    responderCambio({ arsPorUsd: 1645, vigenteDesde: DESDE });
  });

  it('sin precios cargados la matriz arranca en edición', async () => {
    const fixture = TestBed.createComponent(PreciosPage);
    fixture.detectChanges();
    responderPrecios({ precios: [], escalones: [] });
    responderCambio();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Todavía no hay precios cargados');
    expect(el.querySelector('#precio-BASE-ACTIVIDADES')).not.toBeNull();
  });

  type Senal<T> = (() => T) & { set?: (v: T) => void };
  const leer = <T>(pagina: Pagina, nombre: string): T => (pagina[nombre] as Senal<T>)();
  const fijar = (pagina: Pagina, nombre: string, valor: string): void =>
    (pagina[nombre] as unknown as { set: (v: string) => void }).set(valor);

  function escalonesCon(pagina: Pagina, filas: readonly (readonly [string, string])[]): void {
    pagina['abrirEdicion']();
    while (leer<unknown[]>(pagina, 'filasDeEscalon').length > 0) pagina['quitarEscalon'](0);
    filas.forEach(([meses, pct], i) => {
      pagina['agregarEscalon']();
      pagina['cambiarEscalon'](i, 'mesesDesde', meses);
      pagina['cambiarEscalon'](i, 'porcentaje', pct);
    });
    pagina['guardar']();
  }

  it.each([
    [
      'repetidos',
      [
        ['3', '5'],
        ['3', '10'],
      ],
      'mesesDesde',
    ],
    ['fuera de rango', [['13', '5']], 'mesesDesde'],
    ['vacíos', [['', '5']], 'mesesDesde'],
    ['con porcentaje mayor a 50', [['3', '51']], 'porcentaje'],
    ['con porcentaje de tres decimales', [['3', '12,345']], 'porcentaje'],
  ] as const)('descuentos %s: no se envían y marcan la fila', async (_n, filas, campo) => {
    const { fixture, pagina } = await abrir();
    escalonesCon(pagina, filas);
    fixture.detectChanges();
    httpMock.expectNone((r) => r.method === 'POST');
    expect(pagina['escalonInvalido'](0, campo)).toBe(true);
    expect(leer<{ mensaje: string } | null>(pagina, 'errorDeEnvio')?.mensaje).toContain(
      'Revisá los descuentos',
    );
  });

  it('un descuento con dos decimales es válido; un 400 del servidor se muestra', async () => {
    const { pagina } = await abrir();
    pagina['abrirEdicion']();
    expect(pagina['escalonInvalido'](0, 'porcentaje')).toBe(false);
    escalonesCon(pagina, [['3', '12,5']]);
    expect(pagina['escalonInvalido'](0, 'porcentaje')).toBe(false);
    expect(pagina['escalonInvalido'](0, 'mesesDesde')).toBe(false);
    const carga = httpMock.expectOne((r) => r.url === PRECIOS && r.method === 'POST');
    expect((carga.request.body as { escalones: unknown[] }).escalones).toEqual([
      { mesesDesde: 3, porcentaje: 12.5 },
    ]);
    carga.flush(
      { title: 'x', status: 400, detail: 'Falta un precio' },
      { status: 400, statusText: 'Bad Request' },
    );
    expect(leer<unknown>(pagina, 'errorDeEnvio')).not.toBeNull();
    expect(leer<boolean>(pagina, 'enviando')).toBe(false);
  });

  it('celdas vacías se marcan y cancelar sale de la edición sin errores', async () => {
    const { pagina } = await abrir();
    pagina['abrirEdicion']();
    pagina['cambiarCelda']('RED', 'AMBOS', '');
    fijar(pagina, 'montoIa', '');
    pagina['guardar']();
    expect(pagina['celdaInvalida']('RED', 'AMBOS')).toBe(true);
    expect(pagina['iaInvalida']()).toBe(true);
    pagina['cancelar']();
    expect(leer<boolean>(pagina, 'editando')).toBe(false);
    expect(leer<unknown>(pagina, 'errorDeEnvio')).toBeNull();
    httpMock.expectNone((r) => r.method === 'POST');
  });

  it('formatea lo tipeado al salir del campo', async () => {
    const { pagina } = await abrir();
    pagina['abrirEdicion']();
    pagina['cambiarCelda']('RED', 'AMBOS', '1234,5');
    pagina['formatearCelda']('RED', 'AMBOS');
    expect(pagina['celda']('RED', 'AMBOS')).toBe('1.234,5');
    pagina['cambiarCelda']('RED', 'AMBOS', 'abc');
    pagina['formatearCelda']('RED', 'AMBOS');
    expect(pagina['celda']('RED', 'AMBOS')).toBe('abc');
    fijar(pagina, 'montoIa', '15,25');
    pagina['formatearIa']();
    expect(leer<string>(pagina, 'montoIa')).toBe('15,25');
  });

  it('resume cada tanda y pagina el historial de a tres', async () => {
    const fixture = TestBed.createComponent(PreciosPage);
    fixture.detectChanges();
    const sinDescuentos = { ...VIGENTES, escalones: [] };
    const vacia = {
      precios: [],
      escalones: [
        { mesesDesde: 3, porcentaje: 5 },
        { mesesDesde: 6, porcentaje: 10 },
      ],
    };
    responderPrecios(VIGENTES, [VIGENTES, sinDescuentos, vacia, ...Array(9).fill(VIGENTES)]);
    responderCambio();
    await fixture.whenStable();
    fixture.detectChanges();
    const pagina = fixture.componentInstance as unknown as Pagina;

    expect(pagina['resumenDe'](VIGENTES)).toBe(
      'Planes de US$ 10 a US$ 120 · IA +US$ 15 · IA con su key +US$ 5 · 1 descuento',
    );
    expect(pagina['resumenDe'](sinDescuentos)).toContain('sin descuentos');
    expect(pagina['resumenDe'](vacia)).toBe('2 descuentos');
    expect(pagina['desdeDeLaTanda'](vacia)).toBeUndefined();
    expect(pagina['fecha'](undefined)).toBe('Sin fecha');
    expect(pagina['porcentaje'](undefined)).toBe('—');
    expect(pagina['pesos'](undefined)).toBe('—');
    expect(pagina['dolares'](undefined)).toBe('—');
    expect(pagina['dolares'](12.5)).toBe('US$ 12,50');

    expect(leer<number>(pagina, 'totalPaginasDeTandas')).toBe(4);
    pagina['alternarTanda'](1);
    expect(leer<number | null>(pagina, 'tandaAbierta')).toBe(1);
    pagina['alternarTanda'](1);
    expect(leer<number | null>(pagina, 'tandaAbierta')).toBeNull();
    pagina['alternarTanda'](2);
    pagina['irAPaginaDeTandas'](1);
    expect(leer<number | null>(pagina, 'tandaAbierta')).toBeNull();
    expect(leer<unknown[]>(pagina, 'tandasDeLaPagina')).toHaveLength(3);
    fixture.detectChanges();
  });

  it('tipo de cambio inválido no se envía; un error del servidor se muestra', async () => {
    const { pagina } = await abrir();
    pagina['abrirCambio']();
    fijar(pagina, 'arsPorUsd', '0');
    pagina['guardarCambio']();
    httpMock.expectNone((r) => r.url === CAMBIO && r.method === 'POST');
    expect(leer<string | null>(pagina, 'errorDelCambio')).toContain('Cargá cuántos pesos');

    fijar(pagina, 'arsPorUsd', '1200,5');
    pagina['formatearCambio']();
    expect(leer<string>(pagina, 'arsPorUsd')).toBe('1.200,50');
    pagina['guardarCambio']();
    httpMock
      .expectOne((r) => r.url === CAMBIO && r.method === 'POST')
      .flush({ title: 'x', status: 500, detail: 'Falla' }, { status: 500, statusText: 'Error' });
    expect(leer<string | null>(pagina, 'errorDelCambio')).toBeTruthy();
    expect(leer<boolean>(pagina, 'enviandoCambio')).toBe(false);
    pagina['cancelarCambio']();
    expect(leer<boolean>(pagina, 'cargandoCambio')).toBe(false);
    expect(leer<string | null>(pagina, 'errorDelCambio')).toBeNull();
  });

  it('si falla la lectura muestra el error en las dos secciones', async () => {
    const fixture = TestBed.createComponent(PreciosPage);
    fixture.detectChanges();
    const falla = { status: 500, statusText: 'Error' };
    // forkJoin cancela los pedidos hermanos al primer error.
    const pedidos = httpMock.match(() => true);
    for (const url of [PRECIOS, CAMBIO]) {
      pedidos.find((r) => r.request.url === url)!.flush({ title: 'x', status: 500 }, falla);
    }
    expect(pedidos.filter((r) => !r.cancelled && r.request.url.endsWith('historial'))).toEqual([]);
    await fixture.whenStable();
    fixture.detectChanges();
    const pagina = fixture.componentInstance as unknown as Pagina;
    expect(leer<unknown>(pagina, 'errorDeLectura')).not.toBeNull();
    expect(leer<unknown>(pagina, 'errorDeLecturaDelCambio')).not.toBeNull();
  });
});
