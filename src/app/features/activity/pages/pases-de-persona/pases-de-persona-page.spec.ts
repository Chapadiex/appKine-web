import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';
import {
  CONSULTORIO,
  asentar,
  clickear,
  clickearEnPanel,
  escribir,
  otorgar,
  proveerDiaDeLaSede,
  textoDe,
} from '../../testing/activity-testing';
import { PasesDePersonaPage } from './pases-de-persona-page';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { crearConCabeceraDeFichaFija } from '../../../../layout/cabecera-de-ficha-fija/cabecera-de-ficha-fija.testing';

const PERSONA = 512;
const BASE = `/api/v1/consultorios/${CONSULTORIO}`;
/** El ajuste del pase 77, con o sin parametros de consulta. */
const AJUSTES = (r: { url: string }) => r.url === `${BASE}/pases/77/ajustes`;
const URL_PASES = `${BASE}/personas/${PERSONA}/pases`;

const PASE = {
  id: 77,
  nombre: 'Pack Pilates 8',
  creditosIniciales: 8,
  creditosDisponibles: 5,
  estado: 'ACTIVO',
  vigente: true,
  vigenciaDesde: '2026-10-01',
  vigenciaHasta: '2026-11-29',
  precio: 40000,
  moneda: 'ARS',
  vendidoEn: '2026-10-01T13:00:00Z',
  version: 4,
  creditosUsados: 0,
  anulable: true,
};

const ABONO = {
  id: 10,
  nombre: 'Abono mensual',
  tipo: 'ABONO',
  creditos: 12,
  precio: 30000,
  moneda: 'ARS',
  vigenciaDias: 31,
};

const PRODUCTOS = [
  { id: 9, nombre: 'Pack Pilates 8', creditos: 8, precio: 40000, moneda: 'ARS', vigenciaDias: 60 },
  { id: 8, nombre: 'Pack viejo', active: false },
  ABONO,
];

/** Titulos y descripciones de los avisos globales publicados (UX-12). */
function avisos(): string {
  return TestBed.inject(AvisosStore)
    .avisos()
    .map((aviso) => `${aviso.titulo}. ${aviso.descripcion ?? ''}`)
    .join(' | ');
}

describe('PasesDePersonaPage', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PasesDePersonaPage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
        proveerDiaDeLaSede(),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  function responderPases(pases: unknown[] = [PASE]) {
    httpMock.expectOne(URL_PASES).flush(pases);
    httpMock
      .expectOne(`/api/v1/personas/${PERSONA}`)
      .flush({ id: PERSONA, apellido: 'Gomez', nombre: 'Ana' });
  }

  /** Una pagina del ledger con la forma del contrato 0.116.0. */
  function pagina(content: unknown[], page = 0, totalElements = content.length, size = 10) {
    return { content, page, size, totalElements, totalPages: Math.ceil(totalElements / size) };
  }

  function pedirMovimientos(page = 0, paseId = 77, size = 10) {
    const pedido = httpMock.expectOne((r) => r.url === `${BASE}/pases/${paseId}/movimientos`);
    expect(pedido.request.params.get('page')).toBe(String(page));
    // UX-14: el ledger arranca en 10 filas por pagina, como toda tabla de AKINE.
    expect(pedido.request.params.get('size')).toBe(String(size));
    return pedido;
  }

  const TODOS = ['pase:read', 'pase:manage', 'producto:read', 'cobro:register'];

  async function montar(
    pases: unknown[] = [PASE],
    productos: unknown[] = PRODUCTOS,
    permisos: readonly string[] = TODOS,
  ) {
    otorgar(httpMock, ...permisos);
    const fixture = crearConCabeceraDeFichaFija(PasesDePersonaPage);
    fixture.componentRef.setInput('personaId', String(PERSONA));
    fixture.detectChanges();
    responderPases(pases);
    httpMock.expectOne((r) => r.url === `${BASE}/productos`).flush(productos);
    await asentar(fixture);
    return fixture;
  }

  it(
    'lista los pases con saldo, vigencia y estado',
    async () => {
      const fixture = await montar();
      const texto = textoDe(fixture);
      expect(texto).toContain('Gomez, Ana');
      expect(texto).toContain('5 de 8');
      expect(texto).toContain('Del 01/10/2026 al 29/11/2026');
      expect(texto).toContain('Activo');
      // Patron de listado (UX-14): contador en la barra, pie estandar, en la misma tarjeta.
      const raiz = fixture.nativeElement as HTMLElement;
      expect(raiz.querySelector('section.tarjeta app-filtros')).not.toBeNull();
      expect(raiz.querySelector('.filtros-barra__resultados')?.textContent).toContain('1 pase');
      expect(raiz.querySelector('section.tarjeta .paginacion-pie__resumen')?.textContent).toContain(
        'Mostrando 1–1 de 1',
      );
      escribir(fixture, '#pases-busqueda', 'zzz');
      expect(raiz.querySelector('app-estado-vacio')?.textContent).toContain('No encontramos pases');
      clickear(fixture, 'Limpiar filtros');
      expect(textoDe(fixture)).toContain('5 de 8');
      await esperarSinViolaciones(fixture.nativeElement);
    },
    TIMEOUT_AXE,
  );

  it('sin pases lo dice; solo ofrece productos vigentes para vender', async () => {
    const fixture = await montar([]);
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('app-estado-vacio')?.textContent,
    ).toContain('no compró ningún pase en esta sede');
    const opciones = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll('#vender-producto option'),
    ].map((o) => o.textContent?.replace(/\s+/g, ' ').trim());
    expect(opciones).toHaveLength(3);
    expect(opciones[1]).toContain('Pack Pilates 8 — 8 creditos');
    expect(opciones[2]).toContain('Abono mensual — abono, 12 creditos');
  });

  it(
    'el ledger explica el saldo con signo y origen (CA-M29-009-06)',
    async () => {
      const fixture = await montar();
      clickear(fixture, 'Ver movimientos');
      pedirMovimientos().flush(
        pagina([
          { id: 1, tipo: 'COMPRA', cantidad: 8, saldoResultante: 8, origenTipo: 'VENTA' },
          { id: 2, tipo: 'CONSUMO', cantidad: -1, saldoResultante: 7, origenTipo: 'ASISTENCIA' },
          {
            id: 3,
            tipo: 'DEVOLUCION',
            cantidad: 1,
            saldoResultante: 8,
            origenTipo: 'ASISTENCIA',
            motivo: 'Se corrigio a ausente',
          },
        ]),
      );
      await asentar(fixture);
      const texto = textoDe(fixture);
      expect(texto).toContain('Saldo actual: 5 creditos de 8');
      expect(texto).toContain('Compra');
      expect(texto).toContain('+8');
      expect(texto).toContain('-1');
      expect(texto).toContain('asistencia a una clase');
      expect(texto).toContain('Motivo: Se corrigio a ausente');
      await esperarSinViolaciones(fixture.nativeElement);
      clickear(fixture, 'Cerrar movimientos');
      expect(textoDe(fixture)).not.toContain('Saldo actual');
    },
    TIMEOUT_AXE,
  );

  it('un ledger que falla lo dice', async () => {
    const fixture = await montar();
    clickear(fixture, 'Ver movimientos');
    pedirMovimientos().flush({ status: 404 }, { status: 404, statusText: 'Not Found' });
    await asentar(fixture);
    expect(textoDe(fixture)).toContain('no existe, o no es de esta sede');
  });

  it('vende con clave de intento, avisa la deuda y relee; el reintento usa la misma clave', async () => {
    const fixture = await montar([]);
    clickear(fixture, 'Vender pase');
    expect(textoDe(fixture)).toContain('Elegí el producto a vender.');
    httpMock.expectNone((r) => r.method === 'POST');

    escribir(fixture, '#vender-producto', '9');
    expect(textoDe(fixture)).toContain('Vale 60 días desde hoy');
    clickear(fixture, 'Vender pase');
    const primero = httpMock.expectOne(`${BASE}/pases`);
    const clave = primero.request.body.idempotencyKey as string;
    expect(primero.request.body).toEqual({
      productoId: 9,
      personaId: PERSONA,
      idempotencyKey: clave,
    });
    primero.flush({ status: 503 }, { status: 503, statusText: 'Unavailable' });
    await asentar(fixture);

    clickear(fixture, 'Vender pase');
    const segundo = httpMock.expectOne(`${BASE}/pases`);
    expect(segundo.request.body.idempotencyKey).toBe(clave);
    segundo.flush({
      creada: true,
      pase: { ...PASE, creditosDisponibles: 8 },
      deuda: { importe: 40000, moneda: 'ARS', estado: 'PENDIENTE' },
    });
    responderPases([PASE]);
    await asentar(fixture);
    // UX-12: el resultado va al aviso global, con la salida a cobrar.
    const [aviso] = TestBed.inject(AvisosStore).avisos();
    expect(aviso?.titulo).toBe('Pase vendido');
    expect(aviso?.descripcion).toContain('"Pack Pilates 8": 8 creditos hasta el 29/11/2026');
    expect(aviso?.descripcion).toContain('Quedo una deuda de');
    expect(aviso?.accion?.etiqueta).toBe('Cobrar desde Pagos y saldos');
  });

  it('producto no vendible muestra el motivo del servidor', async () => {
    const fixture = await montar([]);
    escribir(fixture, '#vender-producto', '9');
    clickear(fixture, 'Vender pase');
    httpMock.expectOne(`${BASE}/pases`).flush(
      {
        type: 'https://akine.app/problems/producto-no-vendible',
        status: 409,
        detail: 'El producto se vende desde el 01/11/2026.',
      },
      { status: 409, statusText: 'Conflict' },
    );
    await asentar(fixture);
    expect(textoDe(fixture)).toContain('El producto se vende desde el 01/11/2026.');
  });

  it('sin pase:manage no ofrece vender ni pide productos; sin cobro:register no enlaza la cuenta', async () => {
    otorgar(httpMock, 'pase:read');
    const fixture = crearConCabeceraDeFichaFija(PasesDePersonaPage);
    fixture.componentRef.setInput('personaId', String(PERSONA));
    fixture.detectChanges();
    responderPases();
    await asentar(fixture);
    expect(textoDe(fixture)).not.toContain('Vender un pase');
    expect(textoDe(fixture)).not.toContain('Pagos y saldos');
    httpMock.expectNone((r) => r.url === `${BASE}/productos`);
  });

  it('un listado que falla ofrece reintentar', async () => {
    otorgar(httpMock, ...TODOS);
    const fixture = crearConCabeceraDeFichaFija(PasesDePersonaPage);
    fixture.componentRef.setInput('personaId', String(PERSONA));
    fixture.detectChanges();
    httpMock.expectOne(URL_PASES).flush({ status: 404 }, { status: 404, statusText: 'Not Found' });
    httpMock
      .expectOne(`/api/v1/personas/${PERSONA}`)
      .flush({ status: 404 }, { status: 404, statusText: 'Not Found' });
    httpMock.expectOne((r) => r.url === `${BASE}/productos`).flush([]);
    await asentar(fixture);
    expect(textoDe(fixture)).toContain('Persona #512');
    expect(textoDe(fixture)).toContain('No se pudieron leer los pases');
    clickear(fixture, 'Reintentar');
    responderPases();
    await asentar(fixture as ComponentFixture<PasesDePersonaPage>);
    expect(textoDe(fixture)).toContain('5 de 8');
  });

  // ---------------------------------------------------------------- 08.07 / 08.08

  const ADMIN = [...TODOS, 'pase:adjust'];
  const PROBLEMA = 'https://akine.app/problems';

  function conflicto(tipo: string, extras: Record<string, unknown> = {}) {
    return [
      { type: `${PROBLEMA}/${tipo}`, status: 409, detail: 'Detalle tecnico.', ...extras },
      { status: 409, statusText: 'Conflict' },
    ] as const;
  }

  it('vende un abono con su periodo; cambiar el periodo cambia la clave', async () => {
    const fixture = await montar([]);
    escribir(fixture, '#vender-producto', '10');
    expect(textoDe(fixture)).toContain('Abono: cubre 12 creditos en un periodo de hasta 31 días');
    const desde = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
      '#vender-periodo-desde',
    );
    expect(desde?.value).toBe('2026-10-14');

    escribir(fixture, '#vender-periodo-hasta', '2026-10-01');
    clickear(fixture, 'Vender pase');
    expect(textoDe(fixture)).toContain('no puede ser anterior al primero');
    httpMock.expectNone((r) => r.method === 'POST');

    escribir(fixture, '#vender-periodo-hasta', '');
    clickear(fixture, 'Vender pase');
    const primero = httpMock.expectOne(`${BASE}/pases`);
    expect(primero.request.body).toEqual(
      expect.objectContaining({ productoId: 10, periodoDesde: '2026-10-14' }),
    );
    expect(primero.request.body.periodoHasta).toBeUndefined();
    const clave = primero.request.body.idempotencyKey as string;
    primero.flush(...conflicto('abono-periodo-superpuesto'));
    await asentar(fixture);
    // Conflicto con otro abono: pegado al periodo que lo produjo.
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('#vender-periodo-superpuesto')
        ?.textContent,
    ).toContain('ya tiene ese abono en un periodo que se superpone');

    escribir(fixture, '#vender-periodo-desde', '2026-11-14');
    clickear(fixture, 'Vender pase');
    const segundo = httpMock.expectOne(`${BASE}/pases`);
    expect(segundo.request.body.periodoDesde).toBe('2026-11-14');
    expect(segundo.request.body.idempotencyKey).not.toBe(clave);
    segundo.flush({
      creada: true,
      pase: {
        ...PASE,
        tipo: 'ABONO',
        nombre: 'Abono mensual',
        vigenciaDesde: '2026-11-14',
        vigenciaHasta: '2026-12-14',
      },
    });
    responderPases([PASE]);
    await asentar(fixture);
    expect(avisos()).toContain('del 14/11/2026 al 14/12/2026');
  });

  it(
    'el estado es el del backend: VENCIDO, ANULADO con motivo y un abono que todavía no empieza',
    async () => {
      const fixture = await montar([
        { ...PASE, id: 1, estado: 'VENCIDO', vigente: false, creditosDisponibles: 0 },
        {
          ...PASE,
          id: 2,
          estado: 'ANULADO',
          vigente: false,
          anuladoEn: '2026-10-02T13:00:00Z',
          motivoAnulacion: 'Vendido por error',
        },
        {
          ...PASE,
          id: 3,
          tipo: 'ABONO',
          estado: 'ACTIVO',
          vigente: false,
          vigenciaDesde: '2026-11-01',
          vigenciaHasta: '2026-11-30',
        },
      ]);
      const texto = textoDe(fixture);
      expect(texto).toContain('Vencido');
      expect(texto).toContain('Anulado');
      expect(texto).toContain('Motivo: Vendido por error');
      expect(texto).toContain('Periodo del 01/11/2026 al 30/11/2026');
      expect(texto).toContain('Empieza el 01/11/2026');
      // Sin pase:adjust no hay ajuste ni anulacion.
      expect(texto).not.toContain('Ajustar saldo');
      expect(texto).not.toContain('Anular');
      await esperarSinViolaciones(fixture.nativeElement);
    },
    TIMEOUT_AXE,
  );

  it('el ledger explica la devolucion por cancelacion y el vencimiento', async () => {
    const fixture = await montar();
    clickear(fixture, 'Ver movimientos');
    pedirMovimientos().flush(
      pagina([
        { id: 1, tipo: 'COMPRA', cantidad: 8, saldoResultante: 8, origenTipo: 'VENTA' },
        { id: 2, tipo: 'CONSUMO', cantidad: -1, saldoResultante: 7, origenTipo: 'ASISTENCIA' },
        { id: 3, tipo: 'DEVOLUCION', cantidad: 1, saldoResultante: 8, origenTipo: 'CANCELACION' },
        { id: 4, tipo: 'VENCIMIENTO', cantidad: -8, saldoResultante: 0, origenTipo: 'VENCIMIENTO' },
      ]),
    );
    await asentar(fixture);
    const texto = textoDe(fixture);
    expect(texto).toContain('se cancelo la clase: el credito vuelve al pase');
    expect(texto).toContain('vencio el pase: los creditos que quedaban se pierden');
    expect(texto).toContain('-8');
  });

  it(
    'ajusta el saldo con motivo y versión; fuera de rango no sale a la red',
    async () => {
      const fixture = await montar([PASE], PRODUCTOS, ADMIN);
      clickear(fixture, 'Ver movimientos');
      pedirMovimientos().flush(pagina([]));
      await asentar(fixture);
      clickear(fixture, 'Ajustar saldo');
      await esperarSinViolaciones(fixture.nativeElement);

      escribir(fixture, '#ajuste-cantidad', '4');
      expect(textoDe(fixture)).toContain('El saldo tiene que quedar entre 0 y 8.');
      clickearEnPanel(fixture, 'Ajustar saldo');
      expect(textoDe(fixture)).toContain('El motivo es obligatorio');
      httpMock.expectNone((r) => r.method === 'POST');

      escribir(fixture, '#ajuste-cantidad', '0');
      expect(textoDe(fixture)).toContain('Un número entero distinto de cero.');
      escribir(fixture, '#ajuste-cantidad', '-5');
      expect(textoDe(fixture)).toContain('El saldo quedaria en 0 de 8.');
      escribir(fixture, '#ajuste-motivo', ' Cortesia ');
      clickearEnPanel(fixture, 'Ajustar saldo');
      const pedido = httpMock.expectOne(AJUSTES);
      expect(pedido.request.body).toEqual({ cantidad: -5, motivo: 'Cortesia', version: 4 });
      // La pantalla relee la pagina del ledger: el ledger entero en la respuesta sobra (0.117.0).
      expect(pedido.request.params.get('sinMovimientos')).toBe('true');
      const ajuste = {
        id: 9,
        tipo: 'AJUSTE',
        cantidad: -5,
        saldoResultante: 0,
        origenTipo: 'AJUSTE_MANUAL',
        motivo: 'Cortesia',
      };
      // Con sinMovimientos la respuesta trae la lista vacia, y eso no quiere decir que no haya.
      pedido.flush({
        pase: { ...PASE, creditosDisponibles: 0, version: 5 },
        movimientos: [],
      });
      // El ledger abierto se relee en la pagina del movimiento nuevo.
      pedirMovimientos().flush(pagina([ajuste]));
      responderPases([{ ...PASE, creditosDisponibles: 0, version: 5 }]);
      await asentar(fixture);
      const texto = textoDe(fixture);
      expect(avisos()).toContain('Saldo ajustado');
      expect(avisos()).toContain('ahora tiene 0 creditos de 8');
      expect(texto).toContain('ajuste manual');
      expect(texto).toContain('Motivo: Cortesia');
    },
    TIMEOUT_AXE,
  );

  it('un ajuste rechazado muestra el motivo; la versión vieja relee', async () => {
    const fixture = await montar([PASE], PRODUCTOS, ADMIN);
    clickear(fixture, 'Ajustar saldo');
    escribir(fixture, '#ajuste-cantidad', '1');
    escribir(fixture, '#ajuste-motivo', 'Error de carga');
    clickearEnPanel(fixture, 'Ajustar saldo');
    httpMock.expectOne(AJUSTES).flush(
      ...conflicto('pase-no-ajustable', {
        causa: 'FUERA_DE_VIGENCIA',
        motivo: 'su vigencia termino el 2026-10-10',
      }),
    );
    await asentar(fixture);
    expect(textoDe(fixture)).toContain('la vigencia del pase ya termino');
    expect(textoDe(fixture)).not.toContain('2026-10-10');

    clickearEnPanel(fixture, 'Ajustar saldo');
    httpMock.expectOne(AJUSTES).flush(...conflicto('concurrent-modification'));
    responderPases();
    await asentar(fixture);
    expect(textoDe(fixture)).toContain('Alguien lo modifico mientras lo editabas');
    clickear(fixture, 'Cancelar');
    expect(textoDe(fixture)).not.toContain('Ajustar el saldo de');
  });

  it(
    'anula el pase y explica que la deuda queda anulada, no borrada',
    async () => {
      const fixture = await montar([PASE], PRODUCTOS, ADMIN);
      clickear(fixture, 'Anular');
      await esperarSinViolaciones(fixture.nativeElement);
      expect(textoDe(fixture)).toContain('queda anulada, no borrada');
      escribir(fixture, '#anulacion-motivo', 'Vendido por error');
      clickear(fixture, 'Anular pase');
      const pedido = httpMock.expectOne(`${BASE}/pases/77/anulacion`);
      expect(pedido.request.body).toEqual({ motivo: 'Vendido por error', version: 4 });
      pedido.flush({
        anulado: true,
        pase: { ...PASE, estado: 'ANULADO', creditosDisponibles: 0, anulable: false },
        deuda: { importe: 40000, moneda: 'ARS', estado: 'ANULADA' },
      });
      responderPases([{ ...PASE, estado: 'ANULADO', creditosDisponibles: 0, anulable: false }]);
      await asentar(fixture);
      const texto = textoDe(fixture);
      expect(avisos()).toContain('Pase anulado. "Pack Pilates 8": su saldo se descarto.');
      expect(avisos()).toContain('quedo anulada: no se borra, sigue en Pagos y saldos');
      // Un pase anulado ya no ofrece anularse ni ajustarse.
      expect(texto).not.toContain('Ajustar saldo');
      expect(boton(fixture, 'Anular Pack Pilates 8')).toBeNull();
    },
    TIMEOUT_AXE,
  );

  it('la anulación repetida y la venta sin deuda se dicen', async () => {
    const fixture = await montar([PASE], PRODUCTOS, ADMIN);
    clickear(fixture, 'Anular');
    escribir(fixture, '#anulacion-motivo', 'Otra vez');
    clickear(fixture, 'Anular pase');
    httpMock
      .expectOne(`${BASE}/pases/77/anulacion`)
      .flush({ anulado: false, pase: { ...PASE, estado: 'ANULADO', anulable: false } });
    responderPases();
    await asentar(fixture);
    expect(avisos()).toContain('ya estaba anulado. No se cambio nada.');
    expect(avisos()).toContain('La venta no tenia deuda.');
  });

  it('una deuda con cobros no deja anular y lleva a Pagos y saldos', async () => {
    const fixture = await montar([PASE], PRODUCTOS, ADMIN);
    clickear(fixture, 'Anular');
    escribir(fixture, '#anulacion-motivo', 'Vendido por error');
    clickear(fixture, 'Anular pase');
    httpMock
      .expectOne(`${BASE}/pases/77/anulacion`)
      .flush(...conflicto('pase-con-cobros', { obligacionId: 5, cobrado: 15000, moneda: 'ARS' }));
    await asentar(fixture);
    const texto = textoDe(fixture).replace(/\s+/g, ' ');
    expect(texto).toContain('la deuda de esta venta ya tiene cobros ($ 15.000,00 cobrados)');
    expect(texto).toContain('Ir a Pagos y saldos');
  });

  it('ofrece anular solo lo que el backend marca anulable, y muestra los creditos usados', async () => {
    const fixture = await montar(
      [
        { ...PASE, id: 1, nombre: 'Pack sin usar', creditosUsados: 0, anulable: true },
        {
          ...PASE,
          id: 2,
          nombre: 'Pack con asistencias',
          creditosDisponibles: 6,
          creditosUsados: 2,
          anulable: false,
        },
        {
          ...PASE,
          id: 3,
          nombre: 'Pack de lectura vieja',
          creditosUsados: undefined,
          anulable: undefined,
        },
      ],
      PRODUCTOS,
      ADMIN,
    );
    expect(boton(fixture, 'Anular Pack sin usar')).not.toBeNull();
    expect(boton(fixture, 'Anular Pack con asistencias')).toBeNull();
    expect(boton(fixture, 'Anular Pack de lectura vieja')).toBeNull();
    // Activo con asistencias: se ajusta aunque ya no se anule.
    expect(boton(fixture, 'Ajustar saldo de Pack con asistencias')).not.toBeNull();
    const texto = textoDe(fixture);
    expect(texto).toContain('0 usados');
    expect(texto).toContain('2 usados');
  });

  it('una anulación rechazada por creditos usados se explica por la causa', async () => {
    const fixture = await montar([PASE], PRODUCTOS, ADMIN);
    clickear(fixture, 'Anular');
    escribir(fixture, '#anulacion-motivo', 'Vendido por error');
    clickear(fixture, 'Anular pase');
    httpMock
      .expectOne(`${BASE}/pases/77/anulacion`)
      .flush(
        ...conflicto('pase-no-ajustable', { causa: 'CREDITOS_USADOS', motivo: 'tiene 1 usado' }),
      );
    await asentar(fixture);
    expect(textoDe(fixture)).toContain('ya tiene creditos usados en asistencias');
  });

  // ------------------------------------------------------------------ 08.08 (0.116.0)

  function movimientosDe(desde: number, cantidad: number) {
    return Array.from({ length: cantidad }, (_, i) => ({
      id: desde + i,
      tipo: 'CONSUMO',
      cantidad: -1,
      saldoResultante: 100 - desde - i,
      origenTipo: 'ASISTENCIA',
    }));
  }

  /** Resumen del pie del ledger: "Mostrando 1–10 de 45". */
  function resumenDelLedger(fixture: ComponentFixture<unknown>): string {
    return (
      (fixture.nativeElement as HTMLElement).querySelector(
        '.panel-lateral .paginacion-pie__resumen',
      )?.textContent ?? ''
    );
  }

  function paginaActualDelLedger(fixture: ComponentFixture<unknown>): string {
    return (
      (fixture.nativeElement as HTMLElement)
        .querySelector('nav[aria-label="Páginas de movimientos del pase"] [aria-current="page"]')
        ?.textContent?.replace(/\s+/g, ' ')
        .trim() ?? ''
    );
  }

  it(
    'el ledger se lee de a páginas, del mas viejo al mas nuevo, con la posicion dicha en texto',
    async () => {
      const fixture = await montar();
      clickear(fixture, 'Ver movimientos');
      expect(textoDe(fixture)).toContain('Leyendo los movimientos');
      pedirMovimientos(0).flush(pagina(movimientosDe(1, 10), 0, 45));
      await asentar(fixture);
      expect(resumenDelLedger(fixture)).toContain('Mostrando 1–10 de 45');
      expect(textoDe(fixture)).toContain('Del mas viejo al mas nuevo.');
      expect(paginaActualDelLedger(fixture)).toBe('Página 1');
      await esperarSinViolaciones(fixture.nativeElement);

      clickear(fixture, 'Página siguiente');
      // Mientras llega la otra pagina se sigue viendo la anterior, marcada como ocupada.
      const region = (fixture.nativeElement as HTMLElement).querySelector(
        '[aria-label="Movimientos del pase"]',
      );
      expect(region?.getAttribute('aria-busy')).toBe('true');
      expect(paginaActualDelLedger(fixture)).toBe('Página 2');
      pedirMovimientos(1).flush(pagina(movimientosDe(11, 10), 1, 45));
      await asentar(fixture);
      expect(resumenDelLedger(fixture)).toContain('Mostrando 11–20 de 45');
      expect(region?.getAttribute('aria-busy')).toBe('false');

      // Una respuesta vieja no pisa la pagina pedida despues.
      clickear(fixture, 'Página siguiente');
      const tercera = pedirMovimientos(2);
      clickear(fixture, 'Página anterior');
      const segunda = pedirMovimientos(1);
      segunda.flush(pagina(movimientosDe(11, 10), 1, 45));
      tercera.flush(pagina(movimientosDe(21, 10), 2, 45));
      await asentar(fixture);
      expect(resumenDelLedger(fixture)).toContain('Mostrando 11–20 de 45');

      // Filas por pagina: va como `size` y vuelve a la primera pagina.
      const filas = (fixture.nativeElement as HTMLElement).querySelector(
        '.panel-lateral .paginacion-pie__por-pagina select',
      ) as HTMLSelectElement;
      filas.value = '25';
      filas.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      pedirMovimientos(0, 77, 25).flush(pagina(movimientosDe(1, 25), 0, 45, 25));
      await asentar(fixture);
      expect(resumenDelLedger(fixture)).toContain('Mostrando 1–25 de 45');

      clickear(fixture, 'Cerrar movimientos');
      expect(textoDe(fixture)).not.toContain('Saldo actual');
    },
    TIMEOUT_AXE,
  );

  it('el ledger se puede pedir del mas nuevo al mas viejo, desde la primera página', async () => {
    const fixture = await montar();
    clickear(fixture, 'Ver movimientos');
    pedirMovimientos(0).flush(pagina(movimientosDe(1, 10), 0, 45));
    await asentar(fixture);
    clickear(fixture, 'Página siguiente');
    pedirMovimientos(1).flush(pagina(movimientosDe(11, 10), 1, 45));
    await asentar(fixture);

    for (const sort of ['ocurridoEn,asc', 'ocurridoEn,desc']) {
      (fixture.nativeElement as HTMLElement)
        .querySelector<HTMLButtonElement>('[aria-label="Movimientos del pase"] th button')!
        .click();
      const pedido = pedirMovimientos(0);
      expect(decodeURIComponent(pedido.request.params.get('sort')!)).toBe(sort);
      pedido.flush(pagina(movimientosDe(1, 10), 0, 45));
      await asentar(fixture);
    }
    expect(textoDe(fixture)).toContain('Del mas nuevo al mas viejo.');
    expect(resumenDelLedger(fixture)).toContain('Mostrando 1–10 de 45');
  });

  it('después de un ajuste el ledger termina en la página del movimiento nuevo', async () => {
    const fixture = await montar([PASE], PRODUCTOS, ADMIN);
    clickear(fixture, 'Ver movimientos');
    pedirMovimientos(0).flush(pagina(movimientosDe(1, 10), 0, 10));
    await asentar(fixture);
    expect(resumenDelLedger(fixture)).toContain('Mostrando 1–10 de 10');

    clickear(fixture, 'Ajustar saldo');
    escribir(fixture, '#ajuste-cantidad', '1');
    escribir(fixture, '#ajuste-motivo', 'Cortesia');
    clickearEnPanel(fixture, 'Ajustar saldo');
    httpMock
      .expectOne(AJUSTES)
      .flush({ pase: { ...PASE, creditosDisponibles: 6, version: 5 }, movimientos: [] });
    // 10 + 1 movimientos: el nuevo es el primero de la segunda pagina.
    pedirMovimientos(1).flush(pagina(movimientosDe(11, 1), 1, 11));
    responderPases([{ ...PASE, creditosDisponibles: 6, version: 5 }]);
    await asentar(fixture);
    expect(resumenDelLedger(fixture)).toContain('Mostrando 11–11 de 11');
    expect(textoDe(fixture)).toContain('Saldo actual: 6 creditos de 8');
  });

  it('una página que ya no existe lleva a la última', async () => {
    const fixture = await montar([PASE], PRODUCTOS, ADMIN);
    clickear(fixture, 'Ver movimientos');
    pedirMovimientos(0).flush(pagina(movimientosDe(1, 10), 0, 10));
    await asentar(fixture);
    clickear(fixture, 'Anular');
    escribir(fixture, '#anulacion-motivo', 'Vendido por error');
    clickear(fixture, 'Anular pase');
    httpMock.expectOne(`${BASE}/pases/77/anulacion`).flush({
      anulado: true,
      pase: { ...PASE, estado: 'ANULADO', creditosDisponibles: 0, anulable: false },
    });
    // Se esperaba un movimiento mas y no hubo: la pagina 1 llega vacia y se lee la ultima.
    pedirMovimientos(1).flush(pagina([], 1, 10));
    responderPases([{ ...PASE, estado: 'ANULADO', creditosDisponibles: 0, anulable: false }]);
    pedirMovimientos(0).flush(pagina(movimientosDe(1, 10), 0, 10));
    await asentar(fixture);
    expect(resumenDelLedger(fixture)).toContain('Mostrando 1–10 de 10');
  });

  it('vende un abono con renovacion automática; pedirla o no cambia la clave', async () => {
    const fixture = await montar([]);
    escribir(fixture, '#vender-producto', '10');
    const casilla = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
      '#vender-renovacion',
    );
    expect(casilla?.checked).toBe(false);
    clickear(fixture, 'Vender pase');
    const sin = httpMock.expectOne(`${BASE}/pases`);
    expect(sin.request.body.renovacionAutomatica).toBeUndefined();
    const clave = sin.request.body.idempotencyKey as string;
    sin.flush(...conflicto('abono-periodo-superpuesto'));
    await asentar(fixture);

    casilla!.checked = true;
    casilla!.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(textoDe(fixture)).not.toContain('se superpone');
    clickear(fixture, 'Vender pase');
    const con = httpMock.expectOne(`${BASE}/pases`);
    expect(con.request.body).toEqual(
      expect.objectContaining({ productoId: 10, renovacionAutomatica: true }),
    );
    expect(con.request.body.idempotencyKey).not.toBe(clave);
    con.flush({
      creada: true,
      pase: { ...PASE, tipo: 'ABONO', nombre: 'Abono mensual', renovacionAutomatica: true },
    });
    responderPases([]);
    await asentar(fixture);
    expect(avisos()).toContain('Se va a renovar solo al terminar el periodo.');
    // Despues de vender, la casilla vuelve a apagada.
    escribir(fixture, '#vender-producto', '10');
    expect(
      (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('#vender-renovacion')
        ?.checked,
    ).toBe(false);
  });

  it('un pack no ofrece la renovacion ni la manda', async () => {
    const fixture = await montar([]);
    escribir(fixture, '#vender-producto', '9');
    expect((fixture.nativeElement as HTMLElement).querySelector('#vender-renovacion')).toBeNull();
    clickear(fixture, 'Vender pase');
    const pedido = httpMock.expectOne(`${BASE}/pases`);
    expect(pedido.request.body.renovacionAutomatica).toBeUndefined();
    pedido.flush({ creada: true, pase: PASE });
    responderPases();
    await asentar(fixture);
  });

  const ABONO_OCT = {
    ...PASE,
    id: 20,
    tipo: 'ABONO',
    nombre: 'Abono mensual',
    vigenciaDesde: '2026-10-01',
    vigenciaHasta: '2026-10-31',
    renovacionAutomatica: false,
    version: 2,
  };
  const ABONO_NOV = {
    ...ABONO_OCT,
    id: 21,
    nombre: 'Abono mensual',
    vigenciaDesde: '2026-11-01',
    vigenciaHasta: '2026-11-30',
    renovacionAutomatica: true,
    renuevaPaseId: 20,
    version: 0,
  };
  const ABONO_OMITIDO = {
    ...ABONO_OCT,
    id: 30,
    nombre: 'Abono funcional',
    renovacionOmitidaMotivo: 'el producto esta dado de baja',
  };
  const ABONO_SIN = { ...ABONO_OCT, id: 31, nombre: 'Abono yoga' };

  it(
    'la cadena de renovaciones se lee en los dos sentidos y el motivo de una omision se muestra',
    async () => {
      const fixture = await montar([
        { ...ABONO_NOV, renovacionAutorizadaPor: 'Lucia Sintetica' },
        { ...ABONO_OCT, renovadoPorPaseId: 21, renovacionAutorizadaPor: 'Lucia Sintetica' },
        ABONO_OMITIDO,
        ABONO_SIN,
        PASE,
      ]);
      const texto = textoDe(fixture);
      expect(texto).toContain('Ya se renovo: sigue en el periodo del 01/11/2026 al 30/11/2026');
      expect(texto).toContain(
        'Se renueva solo al terminar el periodo. La renovacion la autorizo Lucia Sintetica.',
      );
      expect(texto).toContain(
        'Renovado automaticamente desde el periodo del 01/10/2026 al 31/10/2026',
      );
      expect(texto).toContain('Se renueva solo al terminar el periodo.');
      expect(texto).toContain(
        'No se pudo renovar: el producto esta dado de baja. La renovacion automática quedo apagada.',
      );
      expect(texto).toContain('No se renueva solo.');
      // El periodo ya renovado no se configura: la renovacion paso al nuevo.
      expect(boton(fixture, 'Activar la renovación automática de Abono mensual')).toBeNull();
      expect(boton(fixture, 'Desactivar la renovación automática de Abono mensual')).not.toBeNull();
      expect(boton(fixture, 'Activar la renovación automática de Abono funcional')).not.toBeNull();
      // Un pack no tiene renovacion.
      expect(texto).not.toContain('renovación automática de Pack');
      await esperarSinViolaciones(fixture.nativeElement);

      const enlace = [
        ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>('a.enlace'),
      ].find((a) => (a.textContent ?? '').includes('periodo del 01/10/2026'));
      enlace!.click();
      expect(document.activeElement?.id).toBe('pase-20');
    },
    TIMEOUT_AXE,
  );

  it('la búsqueda mira todo lo que muestra la fila, sin mayúsculas ni acentos', async () => {
    const fixture = await montar([
      PASE,
      {
        ...PASE,
        id: 78,
        nombre: 'Abono Yoga',
        estado: 'ANULADO',
        motivoAnulacion: 'Error de carga',
        precio: 1500,
      },
    ]);
    const filas = () =>
      Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr'));
    escribir(fixture, '#pases-busqueda', 'PILATES');
    expect(filas()).toHaveLength(1);
    escribir(fixture, '#pases-busqueda', '5 de 8');
    expect(filas()).toHaveLength(2);
    escribir(fixture, '#pases-busqueda', 'carga anulado');
    expect(filas()).toHaveLength(1);
    expect(filas()[0].textContent).toContain('Abono Yoga');
    escribir(fixture, '#pases-busqueda', '29/11/2026');
    expect(filas()).toHaveLength(2);
  });

  it('el enlace a un periodo que la busqueda deja afuera lo vuelve a mostrar y lo enfoca', async () => {
    const fixture = await montar([
      { ...ABONO_NOV, nombre: 'Abono de noviembre' },
      { ...ABONO_OCT, nombre: 'Abono de octubre', renovadoPorPaseId: 21 },
    ]);
    escribir(fixture, '#pases-busqueda', 'noviembre');
    const raiz = fixture.nativeElement as HTMLElement;
    expect(raiz.querySelector('#pase-20')).toBeNull();

    [...raiz.querySelectorAll<HTMLAnchorElement>('a.enlace')]
      .find((a) => (a.textContent ?? '').includes('periodo del 01/10/2026'))!
      .click();
    await asentar(fixture);
    expect(raiz.querySelector<HTMLInputElement>('#pases-busqueda')?.value).toBe('');
    expect(document.activeElement?.id).toBe('pase-20');
  });

  it('DP-40: la renovacion apagada por desvinculacion del autorizante se explica', async () => {
    const fixture = await montar([
      {
        ...ABONO_SIN,
        renovacionAutorizadaPor: 'Lucia Sintetica',
        renovacionOmitidaMotivo: 'quien autorizo la renovacion ya no puede vender en la sede',
      },
    ]);
    const texto = textoDe(fixture);
    expect(texto).toContain(
      'La renovación automática se apagó porque Lucia Sintetica, quien la autorizo,',
    );
    expect(texto).toContain(
      'ya no puede vender en esta sede (se lo desvinculo o perdio el permiso)',
    );
    expect(texto).not.toContain('No se pudo renovar');
    expect(boton(fixture, 'Activar la renovación automática de Abono yoga')).not.toBeNull();
  });

  it('el periodo siguiente sale de renovadoPorPaseId, no de deducirlo de la lista', async () => {
    // Renovado por un periodo que no esta cargado: lo dice sin enlace y no ofrece configurar.
    const fixture = await montar([
      { ...ABONO_SIN, renovadoPorPaseId: 999, renovacionAutorizadaPor: 'Lucia Sintetica' },
    ]);
    const texto = textoDe(fixture);
    expect(texto).toContain('Ya se renovo: sigue en otro periodo.');
    expect(texto).toContain('La renovacion la autorizo Lucia Sintetica.');
    expect(boton(fixture, 'Activar la renovación automática de Abono yoga')).toBeNull();
  });

  it('sin renovadoPorPaseId no da por renovado al anterior aunque otro diga renovarlo', async () => {
    const fixture = await montar([ABONO_NOV, ABONO_OCT]);
    expect(textoDe(fixture)).not.toContain('Ya se renovo');
    expect(boton(fixture, 'Activar la renovación automática de Abono mensual')).not.toBeNull();
  });

  it('un periodo que renueva a otro que no esta en la lista lo dice sin enlace', async () => {
    const fixture = await montar([{ ...ABONO_NOV, renuevaPaseId: 999 }]);
    expect(textoDe(fixture)).toContain('Renovado automaticamente desde otro periodo.');
  });

  it('activa y desactiva la renovacion con la versión leida, y relee', async () => {
    const fixture = await montar([ABONO_SIN]);
    boton(fixture, 'Activar la renovación automática de Abono yoga')!.click();
    fixture.detectChanges();
    const prender = httpMock.expectOne(`${BASE}/pases/31/renovacion`);
    expect(prender.request.method).toBe('PUT');
    expect(prender.request.body).toEqual({ activa: true, version: 2 });
    expect(textoDe(fixture)).toContain('Guardando…');
    // Un segundo click mientras viaja no sale a la red.
    boton(fixture, 'Activar la renovación automática de Abono yoga')!.click();
    httpMock.expectNone(`${BASE}/pases/31/renovacion`);
    prender.flush({ ...ABONO_SIN, renovacionAutomatica: true, version: 3 });
    responderPases([{ ...ABONO_SIN, renovacionAutomatica: true, version: 3 }]);
    await asentar(fixture);
    expect(avisos()).toContain('Renovación automática activada. "Abono yoga"');
    expect(avisos()).toContain('31/10/2026');

    boton(fixture, 'Desactivar la renovación automática de Abono yoga')!.click();
    const apagar = httpMock.expectOne(`${BASE}/pases/31/renovacion`);
    expect(apagar.request.body).toEqual({ activa: false, version: 3 });
    apagar.flush({ ...ABONO_SIN, version: 4 });
    responderPases([{ ...ABONO_SIN, version: 4 }]);
    await asentar(fixture);
    expect(avisos()).toContain('Renovación automática desactivada. "Abono yoga"');
  });

  it('YA_RENOVADO tiene su mensaje y relee los pases', async () => {
    const fixture = await montar([ABONO_SIN]);
    boton(fixture, 'Activar la renovación automática de Abono yoga')!.click();
    httpMock
      .expectOne(`${BASE}/pases/31/renovacion`)
      .flush(...conflicto('pase-no-ajustable', { causa: 'YA_RENOVADO' }));
    responderPases([
      { ...ABONO_SIN, renovadoPorPaseId: 21 },
      { ...ABONO_NOV, renuevaPaseId: 31 },
    ]);
    await asentar(fixture);
    // Accion de fila: aviso global de error con el mensaje del backend.
    expect(avisos()).toContain('No pudimos activar la renovación');
    expect(avisos()).toContain('este periodo del abono ya se renovo');
    expect(avisos()).toContain('hacelo sobre el periodo siguiente');
    expect(boton(fixture, 'Activar la renovación automática de Abono yoga')).toBeNull();
  });

  it('sin pase:manage no ofrece configurar la renovacion', async () => {
    otorgar(httpMock, 'pase:read');
    const fixture = crearConCabeceraDeFichaFija(PasesDePersonaPage);
    fixture.componentRef.setInput('personaId', String(PERSONA));
    fixture.detectChanges();
    responderPases([ABONO_SIN]);
    await asentar(fixture);
    expect(textoDe(fixture)).toContain('No se renueva solo.');
    expect(boton(fixture, 'Activar la renovación automática de Abono yoga')).toBeNull();
  });

  function boton(
    fixture: Awaited<ReturnType<typeof montar>>,
    etiqueta: string,
  ): HTMLButtonElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector(`button[aria-label="${etiqueta}"]`);
  }
});
