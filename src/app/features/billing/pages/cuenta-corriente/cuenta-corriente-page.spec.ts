import { AvisosStore } from '../../../../core/services/avisos.store';
import { HttpRequest, provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { CuentaCorrientePage } from './cuenta-corriente-page';
import { PERMISO_COBRO_REGISTER } from '../../../../core/models/permisos';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { RUTA_PERMISOS_EFECTIVOS } from '../../../../core/testing/rutas-api';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { CambioEnVivo, CambiosEnVivo } from '../../../../core/services/cambios-en-vivo';
import {
  CambiosEnVivoFalso,
  pasarLaEsperaDeEventos,
} from '../../../../core/testing/cambios-en-vivo-falso';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { provideApi } from '../../../../api/generated/provide-api';
import { crearConCabeceraDeFichaFija } from '../../../../layout/cabecera-de-ficha-fija/cabecera-de-ficha-fija.testing';

const CONSULTORIO = 3;
const PERSONA = 128;

const OBLIGACIONES = `/api/v1/consultorios/${CONSULTORIO}/obligaciones?personaId=${PERSONA}`;
const FICHA = `/api/v1/personas/${PERSONA}`;
const COBROS = `/api/v1/consultorios/${CONSULTORIO}/cobros?personaId=${PERSONA}`;
const ANTICIPO_ID = 5002;
const IMPUTAR = `/api/v1/consultorios/${CONSULTORIO}/cobros/${ANTICIPO_ID}/imputaciones`;

/** Un anticipo puro de 5.000 sin imputar (F-3). */
const ANTICIPO = {
  id: ANTICIPO_ID,
  comprobanteNumero: 150,
  consultorioId: CONSULTORIO,
  personaId: PERSONA,
  moneda: 'ARS',
  total: 5000,
  saldoAFavor: 5000,
  estado: 'VIGENTE',
  cobradoEn: '2026-09-10T13:00:00Z',
  medios: [{ medio: 'EFECTIVO', importe: 5000 }],
  imputaciones: [],
  version: 0,
};

const ahora = (): string => new Date().toISOString();

const PENDIENTE = {
  id: 9001,
  personaId: PERSONA,
  consultorioId: CONSULTORIO,
  sesionId: 501,
  ofertaId: 42,
  estado: 'PENDIENTE',
  responsable: 'PACIENTE',
  moneda: 'ARS',
  importeOriginal: 8500.5,
  saldo: 8500.5,
  snapshotPrecio: 8500.5,
  snapshotNombre: 'Kinesiologia - sesión',
  devengadaEn: '2026-09-15T12:48:00Z',
  version: 0,
};

/**
 * Spec de la cuenta corriente (M18, AKINE-07.01).
 *
 * <p>Cubre solo lo que decide comportamiento:
 *
 * <ol>
 *   <li><b>Los importes se formatean con la moneda de la respuesta</b>, y <b>no se suman</b>. Una
 *       aritmetica de punto flotante sobre plata produce centavos que no cuadran, y el total es el
 *       numero que despues alguien le dice a un paciente.</li>
 *   <li><b>Los tres rechazos de la anulacion se mapean por `problemType`.</b> Con un mensaje
 *       generico, `obligacion-con-cobros` se leeria como "no se puede" y el administrativo nunca
 *       se enteraria de que lo que corresponde es una devolucion.</li>
 *   <li><b>El motivo es obligatorio</b> y el envio vacio no manda nada.</li>
 * </ol>
 */
describe('CuentaCorrientePage', () => {
  let enVivo: CambiosEnVivoFalso;
  let httpMock: HttpTestingController;
  let tenantContext: TenantContextStore;
  let permisos: PermissionsStore;

  beforeEach(async () => {
    enVivo = new CambiosEnVivoFalso();
    await TestBed.configureTestingModule({
      imports: [CuentaCorrientePage],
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
    permisos = TestBed.inject(PermissionsStore);
  });

  afterEach(() => {
    // Cada `cargar()` relee tambien los cobros (saldo a favor). Las relecturas que un test no
    // mira se responden vacias aca.
    httpMock.match(esCobros()).forEach((pedido) => pedido.flush([]));
    httpMock.verify();
  });

  // -------------------------------------------------------------------------------------
  // 1. Importes
  // -------------------------------------------------------------------------------------

  it('formatea los importes con la moneda de la respuesta y sin perder los centavos', async () => {
    const fixture = await montar([PENDIENTE]);

    // 8500.5 tiene que leerse "8.500,50" y no "8500.5": una columna de plata se lee comparando.
    expect(texto(fixture)).toContain('8.500,50');
    expect(texto(fixture)).toContain('$');
  });

  it('no muestra ningún total: no se suma plata en la pantalla', async () => {
    // Dos deudas cuya suma en punto flotante da 0.30000000000000004. Si la pantalla sumara, ese
    // numero -o su redondeo- terminaria en el DOM.
    const fixture = await montar([
      { ...PENDIENTE, id: 9001, importeOriginal: 0.1, saldo: 0.1, snapshotPrecio: 0.1 },
      { ...PENDIENTE, id: 9002, importeOriginal: 0.2, saldo: 0.2, snapshotPrecio: 0.2 },
    ]);

    const contenido = texto(fixture);
    expect(contenido).not.toContain('0,30');
    expect(contenido).not.toContain('0.30000000000000004');
    expect(contenido).toContain('No se muestra un total');
  });

  it('rotula el precio como el del momento de devengar, no como el vigente', async () => {
    const fixture = await montar([PENDIENTE]);

    // Sin la aclaracion, alguien "corrige" una deuda vieja que esta bien porque la oferta hoy vale
    // otra cosa.
    expect(texto(fixture)).toContain('Precio al devengar');
  });

  it('dice el concepto de cada deuda, avisa la práctica no habilitada y manda la parte de la obra social a presentaciones', async () => {
    const fixture = await montar([
      { ...PENDIENTE, id: 9001, concepto: 'PARTICULAR' },
      {
        ...PENDIENTE,
        id: 9002,
        concepto: 'COSEGURO',
        practicaId: 77,
        alertaPracticaNoHabilitada: true,
        convenio: { convenioNombre: 'OSDE 210' },
      },
    ]);

    const contenido = texto(fixture);
    expect(contenido).toContain('Particular');
    expect(contenido).toContain('Coseguro');
    expect(contenido).toContain('Convenio OSDE 210');
    expect(contenido).not.toContain('COSEGURO');
    expect(contenido).toContain('la práctica facturada no está habilitada en la actividad');
    const enlace = (fixture.nativeElement as HTMLElement).querySelector(
      'a[href="/presentaciones"]',
    );
    expect(enlace?.textContent).toContain('Ir a presentaciones');
  });

  it('una deuda de venta de pase se lista con su origen y no ofrece anularse sola: manda a los pases', async () => {
    const fixture = await montar([
      {
        ...PENDIENTE,
        sesionId: undefined,
        origen: 'VENTA_PASE',
        paseId: 77,
        concepto: 'PARTICULAR',
        snapshotNombre: 'Pack Pilates 8',
      },
    ]);

    const contenido = texto(fixture);
    expect(contenido).toContain('Pack Pilates 8');
    expect(contenido).toContain('Venta de pase');
    // 0.114.0: DELETE /obligaciones/{id} sobre esta deuda responde 409 obligacion-de-venta.
    // Ofrecer el boton seria ofrecer una accion que sabemos que falla.
    expect(rotulosDeBoton(fixture)).not.toContain('Anular');
    expect(enlaceA(fixture, `/pacientes/${PERSONA}/pases`)?.textContent).toContain(
      'Anular desde los pases',
    );
    expect(contenido).toContain('Se anula el pase y esta deuda juntos.');
  });

  it('la deuda de una venta de abono tampoco se anula desde acá', async () => {
    const fixture = await montar([
      { ...PENDIENTE, sesionId: undefined, origen: 'VENTA_ABONO', paseId: 78 },
    ]);

    expect(rotulosDeBoton(fixture)).not.toContain('Anular');
    expect(enlaceA(fixture, `/pacientes/${PERSONA}/pases`)).not.toBeNull();
  });

  it('la deuda de una clase asistida dice "Clase del dd/mm" y se anula como la de una sesión (U-39)', async () => {
    const DE_CLASE = {
      ...PENDIENTE,
      sesionId: undefined,
      origen: 'ASISTENCIA_CLASE',
      asistenciaId: 501,
      claseId: 90,
      concepto: 'PARTICULAR',
      snapshotNombre: 'Yoga por clase',
    };
    const fixture = await montar([
      DE_CLASE,
      { ...DE_CLASE, id: PENDIENTE.id + 1, asistenciaId: 502 },
    ]);

    // Dos deudas de la misma clase: la fecha se pide una sola vez.
    const clase = httpMock.expectOne(`/api/v1/consultorios/${CONSULTORIO}/clases/90`);
    clase.flush({ id: 90, inicio: '2026-10-20T15:00:00Z', fin: '2026-10-20T16:00:00Z' });
    await estabilizar(fixture);

    const contenido = texto(fixture);
    expect(contenido).toContain('Yoga por clase');
    expect(contenido).toContain('Clase del 20/10');
    // No es de venta: no manda a los pases, ofrece anular aca.
    expect(enlaceA(fixture, `/pacientes/${PERSONA}/pases`)).toBeNull();
    expect(rotulosDeBoton(fixture)).toContain('Anular');

    anular(fixture, 'Se corrigio la asistencia.');
    const pedido = httpMock.expectOne(esAnular());
    expect((pedido.request.body as Record<string, unknown>)['motivo']).toBe(
      'Se corrigio la asistencia.',
    );
    pedido.flush({ ...DE_CLASE, estado: 'ANULADA', version: 1 });
    await estabilizar(fixture);
    httpMock.expectOne(FICHA).flush({ id: PERSONA, apellido: 'Gomez', nombre: 'Ana' });
    responderListado(httpMock.expectOne(esListado()), []);
    await estabilizar(fixture);
  });

  it('la clase de otra sede del centro se pide a la sede de su deuda, no a la activa', async () => {
    const OTRA_SEDE = CONSULTORIO + 1;
    const fixture = await montar([
      {
        ...PENDIENTE,
        sesionId: undefined,
        origen: 'ASISTENCIA_CLASE',
        claseId: 92,
        consultorioId: OTRA_SEDE,
      },
      {
        ...PENDIENTE,
        id: PENDIENTE.id + 1,
        sesionId: undefined,
        origen: 'ASISTENCIA_CLASE',
        claseId: 93,
        consultorioId: undefined,
      },
    ]);

    httpMock
      .expectOne(`/api/v1/consultorios/${OTRA_SEDE}/clases/92`)
      .flush({ id: 92, inicio: '2026-10-21T15:00:00Z', fin: '2026-10-21T16:00:00Z' });
    // Sin sede en la deuda, la activa.
    httpMock
      .expectOne(`/api/v1/consultorios/${CONSULTORIO}/clases/93`)
      .flush({ id: 93, inicio: '2026-10-22T15:00:00Z', fin: '2026-10-22T16:00:00Z' });
    await estabilizar(fixture);

    expect(texto(fixture)).toContain('Clase del 21/10');
    expect(texto(fixture)).toContain('Clase del 22/10');
    expect(texto(fixture)).not.toContain('Clase asistida');
  });

  it('si la clase no se puede leer, la deuda dice "Clase asistida" y la cuenta se ve igual', async () => {
    const fixture = await montar([
      { ...PENDIENTE, sesionId: undefined, origen: 'ASISTENCIA_CLASE', claseId: 91 },
    ]);

    httpMock
      .expectOne(`/api/v1/consultorios/${CONSULTORIO}/clases/91`)
      .flush(
        { type: 'https://akine.app/problems/forbidden' },
        { status: 403, statusText: 'Forbidden' },
      );
    await estabilizar(fixture);

    expect(texto(fixture)).toContain('Clase asistida');
    expect(rotulosDeBoton(fixture)).toContain('Anular');
  });

  it('una deuda de venta ya anulada muestra su motivo y no manda a los pases', async () => {
    const fixture = await montar([
      {
        ...PENDIENTE,
        origen: 'VENTA_PASE',
        paseId: 77,
        estado: 'ANULADA',
        motivoAnulacion: 'Pase anulado: vendido por error.',
      },
    ]);

    expect(enlaceA(fixture, `/pacientes/${PERSONA}/pases`)).toBeNull();
    expect(texto(fixture)).toContain('Pase anulado: vendido por error.');
  });

  it('sin coseguros no habla de la obra social ni avisa nada', async () => {
    const fixture = await montar([{ ...PENDIENTE, concepto: 'PARTICULAR' }]);

    const contenido = texto(fixture);
    expect(contenido).not.toContain('presentaciones a financiadores');
    expect(contenido).not.toContain('Revisar:');
  });

  it('sin cargos no muestra la lista de cargos, sólo el saldo a favor', async () => {
    const fixture = await montar([]);

    const raiz = fixture.nativeElement as HTMLElement;
    expect(raiz.querySelector('section[aria-label="Cargos"]')).toBeNull();
    expect(texto(fixture)).toContain('Saldo a favor');
  });

  it('busca por fecha, estado e importe tal como se muestran, sin mayúsculas ni tildes', async () => {
    const fixture = await montar([
      PENDIENTE,
      {
        ...PENDIENTE,
        id: 9002,
        estado: 'ANULADA',
        snapshotNombre: 'Pilates',
        devengadaEn: '2026-10-20T12:00:00Z',
        importeOriginal: 100,
        saldo: 0,
        snapshotPrecio: 100,
        motivoAnulacion: 'Cargado por equivocación',
      },
    ]);
    const raiz = fixture.nativeElement as HTMLElement;
    const resultados = () => raiz.querySelector('.filtros-barra__resultados')?.textContent?.trim();
    const buscar = (valor: string) => {
      const buscador = raiz.querySelector<HTMLInputElement>('#buscar-deuda')!;
      buscador.value = valor;
      buscador.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };

    buscar('20/10/2026');
    expect(resultados()).toBe('1 cargo');
    buscar('EQUIVOCACION');
    expect(resultados()).toBe('1 cargo');
    buscar('kinesiologia pendiente');
    expect(resultados()).toBe('1 cargo');
    buscar('kinesiologia anulada');
    expect(raiz.querySelector('app-estado-vacio')).not.toBeNull();
  });

  it('busca por prestación, cuenta en la barra y ofrece limpiar si no encuentra', async () => {
    const fixture = await montar([PENDIENTE]);
    const raiz = fixture.nativeElement as HTMLElement;
    const resultados = () => raiz.querySelector('.filtros-barra__resultados')?.textContent?.trim();

    expect(resultados()).toBe('1 cargo');
    const buscador = raiz.querySelector<HTMLInputElement>('#buscar-deuda')!;
    buscador.value = 'kinesiologia';
    buscador.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(resultados()).toBe('1 cargo');

    buscador.value = 'no existe';
    buscador.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(raiz.querySelector('app-estado-vacio')?.textContent).toContain(
      'No hay cargos con esa búsqueda',
    );
    apretar(fixture, 'Limpiar filtros');
    expect(raiz.querySelectorAll('tbody tr').length).toBeGreaterThan(0);
  });

  it('un 403 al cargar dice que falta el permiso, no un error generico', async () => {
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: CONSULTORIO,
      consultorioName: 'Sede Centro',
    });

    // Sin `cobro:register` la directiva esconde el enlace de cobrar: quien no puede cobrar no ve
    // el boton, y el 403 de la lectura se explica igual.
    permisos.cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: [] });

    const fixture = crearConCabeceraDeFichaFija(CuentaCorrientePage);
    fixture.componentRef.setInput('personaId', String(PERSONA));
    fixture.detectChanges();

    httpMock.expectOne(FICHA).flush({ id: PERSONA, apellido: 'Gomez', nombre: 'Ana' });
    httpMock
      .expectOne(esListado())
      .flush(
        { type: 'https://akine.app/problems/forbidden', status: 403, detail: 'Sin permiso.' },
        { status: 403, statusText: 'Forbidden' },
      );
    await estabilizar(fixture);

    expect(texto(fixture)).toContain('No tenés permiso');
    // Reintentar, y NO mandar a elegir contexto: el contexto esta, lo que falta es el permiso.
    expect(rotulosDeBoton(fixture)).toContain('Reintentar');
  });

  it('una deuda ya anulada no ofrece anularse otra vez, y muestra su motivo', async () => {
    const fixture = await montar([
      {
        ...PENDIENTE,
        estado: 'ANULADA',
        version: 1,
        motivoAnulacion: 'Cargada con la oferta equivocada.',
      },
    ]);

    // Ofrecer el boton seria ofrecer una accion que el backend rechaza con 409. Y el motivo se
    // muestra porque es lo que hace auditable la baja logica.
    expect(rotulosDeBoton(fixture)).not.toContain('Anular');
    expect(texto(fixture)).toContain('Cargada con la oferta equivocada.');
  });

  // -------------------------------------------------------------------------------------
  // 2. Los tres rechazos de la anulacion
  // -------------------------------------------------------------------------------------

  it('ante obligacion-con-cobros NO dice "no se puede": explica la devolucion y el importe cobrado', async () => {
    const fixture = await montar([PENDIENTE]);
    anular(fixture, 'Cargada por error.');

    rechazar(httpMock.expectOne(esAnular()), 'obligacion-con-cobros', { yaCobrado: 3000 });
    await estabilizar(fixture);

    const contenido = texto(fixture);
    expect(contenido).toContain('devolucion');
    // El importe ya cobrado es lo que hace decidible el paso siguiente, y va formateado con la
    // moneda de ESA obligacion: el `ProblemDetail` no la trae.
    expect(contenido).toContain('3.000,00');
    expect(contenido).not.toContain('no se puede');
  });

  it('si obligacion-de-venta llega igual, explica que se anula el pase y enlaza a los pases', async () => {
    // Una fila sin `origen` (p. ej. leida antes de que el backend lo informe) ofrece el boton; el
    // backend es la autoridad y rechaza.
    const fixture = await montar([PENDIENTE]);
    anular(fixture, 'Vendido por error.');

    rechazar(httpMock.expectOne(esAnular()), 'obligacion-de-venta', {
      obligacionId: PENDIENTE.id,
      paseId: 77,
      origen: 'VENTA_PASE',
    });
    await estabilizar(fixture);

    const contenido = texto(fixture);
    expect(contenido).toContain('anular el pase');
    expect(contenido).not.toContain('no se puede');
    expect(enlaceA(fixture, `/pacientes/${PERSONA}/pases`)?.textContent).toContain(
      'Ir a los pases de la persona',
    );
    // No es un dato viejo: recargar no lo destraba.
    expect(rotulosDeBoton(fixture)).not.toContain('Recargar Pagos y saldos');
  });

  it('ante obligacion-already-anulada no lo trata como una falla, y ofrece recargar', async () => {
    const fixture = await montar([PENDIENTE]);
    anular(fixture, 'Duplicada.');

    rechazar(httpMock.expectOne(esAnular()), 'obligacion-already-anulada');
    await estabilizar(fixture);

    // El estado buscado ya esta: reintentar la misma anulacion no aporta nada.
    expect(texto(fixture)).toContain('ya estaba anulada');
    expect(rotulosDeBoton(fixture)).toContain('Recargar Pagos y saldos');
  });

  it('ante concurrent-modification dice que no se piso nada y manda a recargar', async () => {
    const fixture = await montar([PENDIENTE]);
    anular(fixture, 'Error de carga.');

    rechazar(httpMock.expectOne(esAnular()), 'concurrent-modification');
    await estabilizar(fixture);

    expect(texto(fixture)).toContain('No se piso nada');
    expect(rotulosDeBoton(fixture)).toContain('Recargar Pagos y saldos');
  });

  // -------------------------------------------------------------------------------------
  // 3. El motivo
  // -------------------------------------------------------------------------------------

  it('con el motivo vacío no manda la anulación', async () => {
    const fixture = await montar([PENDIENTE]);

    apretar(fixture, 'Anular');
    // Sin escribir nada en el campo. Una deuda que se borra sin explicacion es exactamente lo que
    // una auditoria busca, asi que el envio tiene que quedarse acá.
    apretar(fixture, 'Anular la deuda');

    httpMock.expectNone(esAnular());
  });

  it('anular manda motivo y versión, y la deuda queda anulada, no borrada', async () => {
    const fixture = await montar([PENDIENTE]);
    anular(fixture, 'Cargada con la oferta equivocada.');

    const pedido = httpMock.expectOne(esAnular());
    const cuerpo = pedido.request.body as Record<string, unknown>;
    expect(cuerpo['motivo']).toBe('Cargada con la oferta equivocada.');
    expect(cuerpo['version']).toBe(0);

    pedido.flush({
      ...PENDIENTE,
      estado: 'ANULADA',
      version: 1,
      motivoAnulacion: 'Cargada con la oferta equivocada.',
    });
    await estabilizar(fixture);

    // Recarga sola: la fila tiene que reflejar el estado nuevo. La recarga vuelve a pedir la
    // ficha junto con el listado, porque `cargar()` rehace las dos lecturas.
    httpMock.expectOne(FICHA).flush({ id: PERSONA, apellido: 'Gomez', nombre: 'Ana' });
    responderListado(httpMock.expectOne(esListado()), [
      {
        ...PENDIENTE,
        estado: 'ANULADA',
        version: 1,
        motivoAnulacion: 'Cargada con la oferta equivocada.',
      },
    ]);
    await estabilizar(fixture);

    const [aviso] = TestBed.inject(AvisosStore).avisos();
    expect(aviso?.titulo).toContain('Se anulo la deuda de');
    expect(aviso?.descripcion).toContain('no se borra');
    expect(texto(fixture)).toContain('Anulada');
  });

  // -------------------------------------------------------------------------------------
  // 4. Saldo a favor e imputacion posterior (F-3)
  // -------------------------------------------------------------------------------------

  it('imputa el saldo a favor solo a deudas de la misma sede, una por pedido, y relee', async () => {
    const otraSede = { ...PENDIENTE, id: 9100, consultorioId: 99, snapshotNombre: 'Otra sede' };
    const fixture = await montar([PENDIENTE, otraSede], [ANTICIPO]);

    expect(texto(fixture)).toContain('Saldo a favor');
    expect(texto(fixture)).toContain('5.000,00');

    apretar(fixture, 'Imputar a pendientes');
    // La deuda de otra sede no se ofrece: el backend exige la misma sede que el cobro.
    expect(fixture.nativeElement.querySelector(`#imputar-${ANTICIPO_ID}-9100`)).toBeNull();

    escribirEn(fixture, `#imputar-${ANTICIPO_ID}-${PENDIENTE.id}`, '3000');
    fixture.detectChanges();
    apretar(fixture, 'Imputar');

    const pedido = httpMock.expectOne(esImputar());
    const cuerpo = pedido.request.body as Record<string, unknown>;
    expect(cuerpo['obligacionId']).toBe(PENDIENTE.id);
    expect(cuerpo['importe']).toBe(3000);
    expect(typeof cuerpo['idempotencyKey']).toBe('string');
    pedido.flush({ ...ANTICIPO, saldoAFavor: 2000 });
    await estabilizar(fixture);

    // Relee deuda y cobros: los saldos cambiaron de los dos lados.
    httpMock.expectOne(FICHA).flush({ id: PERSONA, apellido: 'Gomez', nombre: 'Ana' });
    httpMock.expectOne(esCobros()).flush([{ ...ANTICIPO, saldoAFavor: 2000 }]);
    responderListado(httpMock.expectOne(esListado()), [{ ...PENDIENTE, saldo: 5500.5 }]);
    await estabilizar(fixture);

    const [aviso] = TestBed.inject(AvisosStore).avisos();
    expect(aviso?.titulo).toContain('Se imputo el saldo a favor');
    expect(aviso?.descripcion).toContain('No se movio la caja');
    expect(texto(fixture)).toContain('2.000,00');
  });

  it('no manda la imputacion si supera el saldo a favor', async () => {
    const fixture = await montar([PENDIENTE], [{ ...ANTICIPO, saldoAFavor: 1000 }]);

    apretar(fixture, 'Imputar a pendientes');
    escribirEn(fixture, `#imputar-${ANTICIPO_ID}-${PENDIENTE.id}`, '1000,01');
    fixture.detectChanges();
    apretar(fixture, 'Imputar');
    await estabilizar(fixture);

    httpMock.expectNone(esImputar());
    expect(texto(fixture)).toContain('suman mas que el saldo a favor');
  });

  it('ante saldo-a-favor-insuficiente explica que otro lo uso y ofrece recargar', async () => {
    const fixture = await montar([PENDIENTE], [ANTICIPO]);

    apretar(fixture, 'Imputar a pendientes');
    escribirEn(fixture, `#imputar-${ANTICIPO_ID}-${PENDIENTE.id}`, '3000');
    fixture.detectChanges();
    apretar(fixture, 'Imputar');
    rechazar(httpMock.expectOne(esImputar()), 'saldo-a-favor-insuficiente', {
      disponible: 0,
      importeIntentado: 3000,
    });
    await estabilizar(fixture);

    expect(texto(fixture)).toContain('ya no alcanza');
    expect(rotulosDeBoton(fixture)).toContain('Recargar Pagos y saldos');
  });

  // -------------------------------------------------------------------------------------
  // Accesibilidad
  // -------------------------------------------------------------------------------------

  it(
    'no tiene violaciones de accesibilidad',
    async () => {
      const fixture = await montar([PENDIENTE], [ANTICIPO]);
      apretar(fixture, 'Imputar a pendientes');
      await esperarSinViolaciones(fixture.nativeElement as HTMLElement);
    },
    TIMEOUT_AXE,
  );

  // -------------------------------------------------------------------------------------
  // Apoyo
  // -------------------------------------------------------------------------------------

  async function montar(
    obligaciones: object[],
    cobros: object[] = [],
  ): Promise<ComponentFixture<CuentaCorrientePage>> {
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: CONSULTORIO,
      consultorioName: 'Sede Centro',
    });

    // El enlace a "Registrar un cobro" va detras de `*akinePermiso`. Se siembra el store antes de
    // montar para que la directiva no salga a pedir los permisos por su cuenta.
    permisos.cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: [PERMISO_COBRO_REGISTER] });

    const fixture = crearConCabeceraDeFichaFija(CuentaCorrientePage);
    fixture.componentRef.setInput('personaId', String(PERSONA));
    fixture.detectChanges();

    // La ficha es el encabezado: se responde para que la pantalla diga de quien es la deuda.
    httpMock.expectOne(FICHA).flush({ id: PERSONA, apellido: 'Gomez', nombre: 'Ana' });
    httpMock.expectOne(esCobros()).flush(cobros);
    responderListado(httpMock.expectOne(esListado()), obligaciones);
    await estabilizar(fixture);
    return fixture;
  }

  async function estabilizar(fixture: ComponentFixture<CuentaCorrientePage>): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  /** Abre el panel de anulacion, escribe el motivo y confirma. */
  function anular(fixture: ComponentFixture<CuentaCorrientePage>, motivo: string): void {
    apretar(fixture, 'Anular');
    escribirEn(fixture, `#anular-${PENDIENTE.id}`, motivo);
    fixture.detectChanges();
    apretar(fixture, 'Anular la deuda');
  }

  function responderListado(pedido: TestRequest, obligaciones: object[]): void {
    pedido.flush(obligaciones);
  }

  function rechazar(
    pedido: TestRequest,
    tipo: string,
    extension: Record<string, unknown> = {},
  ): void {
    pedido.flush(
      {
        type: `https://akine.app/problems/${tipo}`,
        status: 409,
        detail: 'Rechazado.',
        ...extension,
      },
      { status: 409, statusText: 'Conflict' },
    );
  }

  function escribirEn(
    fixture: ComponentFixture<CuentaCorrientePage>,
    selector: string,
    valor: string,
  ): void {
    const campo = fixture.nativeElement.querySelector(selector) as HTMLInputElement;
    campo.value = valor;
    campo.dispatchEvent(new Event('input'));
  }

  function apretar(fixture: ComponentFixture<CuentaCorrientePage>, rotulo: string): void {
    const boton = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').trim() === rotulo);
    if (boton === undefined) {
      throw new Error(`No hay ningún botón rotulado "${rotulo}".`);
    }
    boton.click();
    fixture.detectChanges();
  }

  function rotulosDeBoton(fixture: ComponentFixture<CuentaCorrientePage>): string[] {
    return Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).map((boton) => (boton.textContent ?? '').trim());
  }

  function enlaceA(
    fixture: ComponentFixture<CuentaCorrientePage>,
    ruta: string,
  ): HTMLAnchorElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector(`a[href="${ruta}"]`);
  }

  function texto(fixture: ComponentFixture<CuentaCorrientePage>): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  function esListado() {
    return (p: HttpRequest<unknown>) => p.method === 'GET' && p.urlWithParams === OBLIGACIONES;
  }

  function esCobros() {
    return (p: HttpRequest<unknown>) => p.method === 'GET' && p.urlWithParams === COBROS;
  }

  function esImputar() {
    return (p: HttpRequest<unknown>) => p.method === 'POST' && p.url === IMPUTAR;
  }

  function esAnular() {
    return (p: HttpRequest<unknown>) =>
      p.method === 'DELETE' &&
      p.url === `/api/v1/consultorios/${CONSULTORIO}/obligaciones/${PENDIENTE.id}`;
  }

  describe('en vivo', () => {
    const NUEVO = { ...ANTICIPO, id: 5003, total: 3000, saldoAFavor: 500, cobradoEn: ahora() };
    const PAGADA = { ...PENDIENTE, estado: 'PARCIAL', saldo: 6000 };

    async function cobrar(
      fixture: ComponentFixture<CuentaCorrientePage>,
      cambio: Partial<CambioEnVivo> = {},
    ): Promise<void> {
      enVivo.emitir({ tema: 'cobros', ids: [NUEVO.id], personaIds: [PERSONA], ...cambio });
      await pasarLaEsperaDeEventos();
      fixture.detectChanges();
    }

    async function releido(
      fixture: ComponentFixture<CuentaCorrientePage>,
      obligaciones: object[],
      cobros: object[],
    ): Promise<void> {
      httpMock.expectOne(esCobros()).flush(cobros);
      httpMock.expectOne(esListado()).flush(obligaciones);
      await estabilizar(fixture);
    }

    const raiz = (fixture: ComponentFixture<CuentaCorrientePage>) =>
      fixture.nativeElement as HTMLElement;

    it('un cobro ajeno de esta persona relee sin «Cargando», marca lo que movió y avisa', async () => {
      const fixture = await montar([PENDIENTE]);
      await cobrar(fixture);
      expect(texto(fixture)).not.toContain('Cargando pagos y saldos');

      await releido(fixture, [PAGADA], [NUEVO]);

      expect(raiz(fixture).querySelectorAll('tbody tr.recien')).toHaveLength(2);
      expect(raiz(fixture).querySelector('tr.recien .marca-nuevo')?.textContent).toBe('Nuevo');
      const aviso = raiz(fixture).querySelector('app-aviso-en-vivo')?.textContent ?? '';
      expect(aviso).toContain('Cobro nuevo: $');
      expect(aviso).toContain('3.000,00');
      expect(aviso).toContain('Hoy a las');
      expect(aviso).toContain('Efectivo');
    });

    it('lo propio se marca sin aviso, y lo de otra persona no hace nada', async () => {
      const fixture = await montar([PENDIENTE]);
      await cobrar(fixture, { personaIds: [PERSONA + 1] });
      httpMock.expectNone(esListado());

      await cobrar(fixture, { propio: true });
      await releido(fixture, [PAGADA], [NUEVO]);

      expect(raiz(fixture).querySelector('.marca-nuevo')).not.toBeNull();
      expect(raiz(fixture).querySelector('.aviso-en-vivo')).toBeNull();
    });

    it('una anulación se marca sin aviso y no cierra el panel que se está escribiendo', async () => {
      const fixture = await montar([PAGADA], [NUEVO]);
      apretar(fixture, 'Anular');
      escribirEn(fixture, `#anular-${PENDIENTE.id}`, 'Cargado dos veces');

      await cobrar(fixture, { tipo: 'cambio' });
      await releido(fixture, [PENDIENTE], []);

      expect(raiz(fixture).querySelector('tbody tr.recien')).not.toBeNull();
      expect(raiz(fixture).querySelector('.aviso-en-vivo')).toBeNull();
      expect(
        (raiz(fixture).querySelector(`#anular-${PENDIENTE.id}`) as HTMLTextAreaElement).value,
      ).toBe('Cargado dos veces');
    });

    it('al reconectar relee en silencio', async () => {
      const fixture = await montar([PENDIENTE]);

      enVivo.reconectado.next();

      await releido(fixture, [PENDIENTE], []);
      expect(texto(fixture)).toContain('Kinesiologia - sesión');
    });
  });
});
