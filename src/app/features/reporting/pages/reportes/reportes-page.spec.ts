import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { ReportesPage } from './reportes-page';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { provideApi } from '../../../../api/generated/provide-api';
import { AvisosStore } from '../../../../core/services/avisos.store';

/** Lo que responde la api en el armado: el cuerpo, o `'falla'` para un 500. */
type Respuesta = object | 'falla';

const CONSULTORIO = 3;
const BASE = `/api/v1/consultorios/${CONSULTORIO}/reportes`;
/** "Hoy" fijo: el 15/09/2026 al mediodía, el mismo día en cualquier zona de America. */
const AHORA = new Date('2026-09-15T15:00:00Z');
const ESTE_MES = 'desde=2026-09-01&hasta=2026-09-15';

const CATALOGO = {
  reportes: [
    {
      reporte: 'OPERATIVO',
      secciones: [
        { seccion: 'turnos', titulo: 'Turnos', permisoRequerido: 'turno:read', clinica: false },
        { seccion: 'casos', titulo: 'Casos clínicos', permisoRequerido: 'hc:read', clinica: true },
      ],
    },
    { reporte: 'TURNOS', secciones: [] },
    { reporte: 'FINANCIADORES', secciones: [] },
    {
      reporte: 'ECONOMICO',
      secciones: [
        { seccion: 'economia', titulo: 'Economía', permisoRequerido: 'cobro:read', clinica: false },
      ],
    },
    {
      reporte: 'CLINICO',
      secciones: [
        { seccion: 'casos', titulo: 'Casos clínicos', permisoRequerido: 'hc:read', clinica: true },
      ],
    },
  ],
};

/** Un administrador: todos los permisos que pide el catalogo, y los reportes de toda la sede. */
const ADMIN = {
  permissions: ['cobro:read', 'hc:read', 'reporte:read', 'turno:read'],
  ownScopedPermissions: [],
};

const seccion = (nombre: string, permiso: string, clinica = false) => ({
  seccion: nombre,
  titulo: nombre,
  permisoRequerido: permiso,
  clinica,
});

/**
 * El catalogo real de la api (`ReporteService.catalogo`): que seccion trae cada reporte, que
 * permiso pide (`permisoRequerido()` de cada `*EnElReporte`) y si es clinica (`esClinica()`).
 */
const CATALOGO_REAL = {
  reportes: [
    {
      reporte: 'OPERATIVO',
      secciones: [
        seccion('turnos', 'turno:read'),
        seccion('sesiones', 'sesion:register', true),
        seccion('economia', 'cobro:register'),
      ],
    },
    { reporte: 'TURNOS', secciones: [seccion('turnos', 'turno:read')] },
    {
      reporte: 'CLINICO',
      secciones: [seccion('sesiones', 'sesion:register', true), seccion('casos', 'hc:read', true)],
    },
    { reporte: 'ECONOMICO', secciones: [seccion('economia', 'cobro:register')] },
    { reporte: 'FINANCIADORES', secciones: [seccion('financiadores', 'cobro:register')] },
    {
      reporte: 'CLASES',
      secciones: [seccion('clases', 'clase:read'), seccion('participacion', 'inscripcion:read')],
    },
    { reporte: 'CONTINUIDAD', secciones: [seccion('continuidad', 'hc:read', true)] },
    {
      reporte: 'SERVICIOS',
      secciones: [
        seccion('ingresos-por-servicio', 'cobro:register'),
        seccion('rentabilidad-por-servicio', 'cobro:register'),
        seccion('caja-por-servicio', 'cobro:register'),
        seccion('clases', 'clase:read'),
        seccion('creditos-por-servicio', 'pase:read'),
      ],
    },
    { reporte: 'PASES', secciones: [seccion('pases', 'pase:read')] },
  ],
};

/**
 * Un kinesiologo (rol PROFESIONAL, `RolePermissions` de la api): ve turnos, historia clinica,
 * sesiones, clases e inscripciones, y `reporte:read` limitado a su actividad (DP-15). No registra
 * cobros ni lee pases.
 */
const KINE = {
  permissions: [
    'clase:read',
    'hc:read',
    'inscripcion:read',
    'reporte:read',
    'sesion:register',
    'turno:read',
  ],
  ownScopedPermissions: ['reporte:read'],
};

const dinero = (clave: string, valor: number) => ({
  clave,
  etiqueta: `Técnica ${clave}`,
  tipo: 'DINERO',
  moneda: 'ARS',
  valor,
  fuente: 'Cobros registrados',
  criterioDeFecha: 'Por el día del cobro, en el horario de la sede.',
});

function reporte(diferencia = 0, extra: object = {}) {
  return {
    reporte: 'OPERATIVO',
    consultorioId: CONSULTORIO,
    desde: '2026-09-01',
    hasta: '2026-09-15',
    zona: 'America/Argentina/Cordoba',
    secciones: [
      {
        seccion: 'turnos',
        titulo: 'Turnos',
        indicadores: [
          { clave: 'turnos-totales', etiqueta: 'Turnos', tipo: 'CONTEO', valor: 42 },
          { clave: 'turnos-reservados', etiqueta: 'Reservados', tipo: 'CONTEO', valor: 30 },
          { clave: 'turnos-ausentes', etiqueta: 'Ausentes', tipo: 'CONTEO', valor: 12 },
          { clave: 'tasa-ausentismo', etiqueta: 'Ausentismo', tipo: 'PORCENTAJE', valor: 28.57 },
        ],
        columnas: ['Día', 'Estado', 'Turnos'],
        filas: [['2026-09-02', 'AUSENTE', '12']],
      },
      {
        seccion: 'economia',
        titulo: 'Economía',
        indicadores: [
          dinero('devengado', 5000),
          dinero('cobrado', 3500),
          dinero('deuda-vigente', 1500),
          dinero('conciliacion-cobrado-efectivo', 1000),
          dinero('conciliacion-caja-de-cobros', 1000 - diferencia),
          dinero('conciliacion-diferencia', diferencia),
        ],
      },
    ],
    omitidas: [{ seccion: 'casos', permisoRequerido: 'hc:read' }],
    advertencias: [
      { seccion: 'turnos', codigo: 'alcance-actividad-propia', detalle: 'Solo lo tuyo' },
      { seccion: 'turnos', codigo: 'otra', detalle: 'Los ausentes cuentan aparte' },
    ],
    ...extra,
  };
}

/** Serie temporal (DP-45): producido y cobrado, por día. */
const SERIE = {
  reporte: 'OPERATIVO',
  desde: '2026-09-01',
  hasta: '2026-09-03',
  agrupacion: 'DIA',
  series: [
    {
      seccion: 'economia',
      clave: 'cobrado',
      etiqueta: 'Cobrado',
      tipo: 'DINERO',
      moneda: 'ARS',
      total: 1500,
      puntos: [
        { desde: '2026-09-01', hasta: '2026-09-01', valor: 1000 },
        { desde: '2026-09-02', hasta: '2026-09-02', valor: 0 },
        { desde: '2026-09-03', hasta: '2026-09-03', valor: 500 },
      ],
    },
    {
      seccion: 'economia',
      clave: 'devengado',
      etiqueta: 'Producido (devengado)',
      tipo: 'DINERO',
      moneda: 'ARS',
      total: 2000,
      puntos: [
        { desde: '2026-09-01', hasta: '2026-09-01', valor: 2000 },
        { desde: '2026-09-02', hasta: '2026-09-02', valor: 0 },
        { desde: '2026-09-03', hasta: '2026-09-03', valor: 0 },
      ],
    },
  ],
};
const SIN_SERIES = { ...SERIE, series: [] };

/**
 * Reportes (M23), rediseño del 10/12/2026. Cubre lo que decide comportamiento: que se genere solo
 * al cambiar reporte o atajo (sin pedidos repetidos ni con un período inválido), que entre con el
 * Económico, que un reporte clínico espere "Ver reporte" (queda auditado) y que las fechas escritas
 * esperen "Aplicar", los cuatro
 * números por clave, la marca de caja, las pestañas, lo omitido y el recorte propio, y el CSV.
 */
describe('ReportesPage', () => {
  let httpMock: HttpTestingController;
  let tenantContext: TenantContextStore;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(AHORA);
    await TestBed.configureTestingModule({
      imports: [ReportesPage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
      ],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    tenantContext = TestBed.inject(TenantContextStore);
  });

  afterEach(() => {
    httpMock.verify();
    vi.useRealTimers();
  });

  it('se genera solo al entrar, con este mes, y muestra los cuatro números y las pestañas', async () => {
    const fixture = await generado();
    const html = fixture.nativeElement as HTMLElement;
    const texto = contenido(fixture);

    // Sin botón "Generar": el pedido salió solo.
    expect(boton(fixture, 'Generar')).toBeUndefined();
    expect(texto).toContain('01/09/2026 al 15/09/2026');

    // Los cuatro grandes, por clave, con etiqueta clara y nota de una línea.
    const grandes = [...html.querySelectorAll('.grande')].map((g) =>
      (g.querySelector('.grande__etiqueta')?.textContent ?? '').trim(),
    );
    expect(grandes).toEqual(['Producido', 'Cobrado', 'Ausentismo']);
    expect(texto).toContain('Lo que se atendió o vendió, se haya cobrado o no');
    expect(texto).toContain('28,6 %');
    expect(texto).not.toContain('Técnica devengado');

    // La conciliación no se muestra suelta: es la marca de la cabecera.
    expect(texto).toContain('Caja y cobros cuadran');
    expect(texto).not.toContain('Cobrado en efectivo');

    // Pestañas: la primera (Plata) a la vista, con su frase.
    const pestanas = [...html.querySelectorAll('[role="tab"]')].map((t) => t.textContent?.trim());
    // Evolucion va segunda en un reporte clinico: abrirla pide la serie, que queda auditada.
    expect(pestanas).toEqual(['Caja y deudas', 'Evolución', 'Turnos']);
    expect(texto).toContain('La plata de la sede');
    expect(html.querySelector('[role="tabpanel"]')?.textContent).toContain('Lo que te deben');
    expect(html.querySelector('[role="tabpanel"] .saldo-de-hoy')?.textContent).toContain(
      'Saldo de hoy',
    );

    // Lo omitido y el recorte propio, en palabras y sin códigos.
    expect(texto).toContain('Tratamientos (hace falta poder leer historia clínica)');
    expect(texto).not.toContain('hc:read');
    expect(texto).toContain('Ves solo tu propia actividad');
    expect(texto).not.toContain('Solo lo tuyo');
  });

  it('cada pestaña muestra lo suyo: estados apilados, detalle y avisos de su sección', async () => {
    const fixture = await generado();
    await elegirPestana(fixture, 'Turnos');
    const panel = (fixture.nativeElement as HTMLElement).querySelector('[role="tabpanel"]')!;
    const texto = (panel.textContent ?? '').replace(/\s+/g, ' ');

    expect(
      [...panel.querySelectorAll('app-barra-apilada .apilada__leyenda li')].map((li) =>
        (li.textContent ?? '').replace(/\s+/g, ' ').trim(),
      ),
    ).toEqual(['Reservados: 30', 'Ausentes: 12']);
    expect(texto).toContain('Ausente'); // el estado en palabras en la tabla
    expect(texto).toContain('02/09/2026');
    expect(texto).toContain('Para leer bien estos números: Los ausentes cuentan aparte');
    expect(texto).toContain('¿De dónde sale cada número?');
  });

  it('si caja y cobros no cuadran, la marca y el aviso son rojos y dicen la diferencia', async () => {
    const fixture = await generado(reporte(250));
    const texto = contenido(fixture);
    const html = fixture.nativeElement as HTMLElement;

    expect(html.querySelector('.marca-estado--revocada')?.textContent).toContain(
      'Caja y cobros no cuadran',
    );
    expect(texto).toContain(
      'Se cobraron $ 1.000,00 en efectivo, pero por cobros entraron $ 750,00',
    );
    expect(texto).not.toContain('Caja y cobros cuadran');
  });

  it('lo que la configuración no ubica aparece en una pestaña con el título de su sección', async () => {
    const extra = {
      secciones: [
        ...reporte().secciones,
        {
          seccion: 'nueva',
          titulo: 'Algo del financiador',
          indicadores: [{ clave: 'nuevo', etiqueta: 'Nuevo número', tipo: 'CONTEO', valor: 7 }],
        },
      ],
    };
    const fixture = await generado(reporte(0, extra));
    await elegirPestana(fixture, 'Algo de la obra social');

    const panel = (fixture.nativeElement as HTMLElement).querySelector('[role="tabpanel"]')!;
    expect(panel.textContent).toContain('Nuevo número');
    expect(panel.textContent).toContain('7');
  });

  it('la pestaña Evolución dibuja producido y cobrado en un solo gráfico, con sus totales', async () => {
    const fixture = await generado(reporte(), SERIE);
    const html = fixture.nativeElement as HTMLElement;
    expect(html.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim()).toBe(
      'Evolución',
    );

    const titulos = [...html.querySelectorAll('.evolucion__titulo')].map((t) =>
      (t.textContent ?? '').replace(/\s+/g, ' ').trim(),
    );
    expect(titulos).toEqual(['Producido y cobrado por día']);
    // Un solo lienzo, con el orden de la configuración (producido primero) y la misma escala.
    const lienzos = html.querySelectorAll<HTMLElement>('.grafico__lienzo');
    expect(lienzos).toHaveLength(1);
    expect(lienzos[0].getAttribute('aria-label')?.replace(/\s+/g, ' ')).toBe(
      'Barras agrupadas por día, del 01/09/2026 al 03/09/2026: Producido, total $ 2.000,00; ' +
        'Cobrado, total $ 1.500,00.',
    );
    const leyenda = [...html.querySelectorAll('.grafico__serie')].map((l) =>
      (l.textContent ?? '').replace(/\s+/g, ' ').trim(),
    );
    expect(leyenda).toEqual([
      'Producido $ 2.000,00 en el período',
      'Cobrado $ 1.500,00 en el período',
    ]);
    // La tabla de los datos tiene las dos series.
    const encabezados = [...html.querySelectorAll('.grafico__datos thead th')].map((t) =>
      t.textContent?.trim(),
    );
    expect(encabezados).toEqual(['Día', 'Producido', 'Cobrado']);
  });

  it('sin serie, Evolución se queda y lo dice; si la serie falla, el reporte queda', async () => {
    const sinSerie = await generado(reporte(), SIN_SERIES);
    const panel = () => (sinSerie.nativeElement as HTMLElement).querySelector('[role="tabpanel"]');
    expect(panel()?.textContent).toContain('Sin movimiento en el período.');
    expect(boton(sinSerie, 'Evolución')?.getAttribute('aria-selected')).toBe('true');
    sinSerie.destroy();

    const conFalla = await generado(reporte(), 'falla');
    expect(contenido(conFalla)).toContain('No se pudo armar el gráfico');
    expect((conFalla.nativeElement as HTMLElement).querySelector('.grande')).not.toBeNull();
    // Reintentar pide la misma serie.
    boton(conFalla, 'Reintentar').click();
    httpMock.expectOne(`${BASE}/OPERATIVO/serie?${ESTE_MES}&agrupacion=DIA`).flush(SERIE);
    await estabilizar(conFalla);
    expect(contenido(conFalla)).not.toContain('No se pudo armar el gráfico');
    expect(
      (conFalla.nativeElement as HTMLElement).querySelector('.grafico__lienzo'),
    ).not.toBeNull();
  });

  it('la serie de un reporte clínico se pide solo al abrir Evolución, una vez', async () => {
    const fixture = await generado();
    await elegirPestana(fixture, 'Turnos');
    httpMock.expectNone((p) => p.url.startsWith(`${BASE}/OPERATIVO/serie`));
    await elegirPestana(fixture, 'Evolución');
    httpMock.expectOne((p) => p.url === `${BASE}/OPERATIVO/serie`).flush(SIN_SERIES);
    await estabilizar(fixture);
    await elegirPestana(fixture, 'Turnos');
    await elegirPestana(fixture, 'Evolución');
    httpMock.expectNone((p) => p.url.startsWith(`${BASE}/OPERATIVO/serie`));
  });

  it('cambiar de reporte cancela la serie en vuelo', async () => {
    const fixture = await montar('TURNOS', false);
    httpMock.expectOne(`${BASE}/TURNOS?${ESTE_MES}`).flush({ ...reporte(), reporte: 'TURNOS' });
    await estabilizar(fixture);
    const serie = httpMock.expectOne((p) => p.url === `${BASE}/TURNOS/serie`);
    elegirReporte(fixture, 'FINANCIADORES');
    await estabilizar(fixture);
    expect(serie.cancelled).toBe(true);
    httpMock.expectOne(`${BASE}/FINANCIADORES?${ESTE_MES}`);
  });

  it('cambiar el período o el reporte lo vuelve a pedir, una sola vez por combinación', async () => {
    const fixture = await generado();

    boton(fixture, 'Mes pasado').click();
    await estabilizar(fixture);
    httpMock
      .expectOne(`${BASE}/OPERATIVO?desde=2026-08-01&hasta=2026-08-31`)
      .flush(reporte(0, { desde: '2026-08-01', hasta: '2026-08-31' }));
    await estabilizar(fixture);

    // El mismo atajo otra vez no pide nada.
    boton(fixture, 'Mes pasado').click();
    await estabilizar(fixture);
    httpMock.expectNone((p) => p.url === `${BASE}/OPERATIVO`);

    // Otro reporte: otro pedido, con el mismo período.
    elegirReporte(fixture, 'TURNOS');
    await estabilizar(fixture);
    httpMock
      .expectOne(`${BASE}/TURNOS?desde=2026-08-01&hasta=2026-08-31`)
      .flush({ ...reporte(), reporte: 'TURNOS' });
    await estabilizar(fixture);
    httpMock.expectOne((p) => p.url === `${BASE}/TURNOS/serie`).flush(SIN_SERIES);
    await estabilizar(fixture);
    expect(contenido(fixture)).toContain('Todos los turnos del período');
  });

  it('el pedido en vuelo se cancela si se elige otra cosa: la respuesta vieja no pisa', async () => {
    const fixture = await montar();
    const viejo = httpMock.expectOne(`${BASE}/OPERATIVO?${ESTE_MES}`);

    elegirReporte(fixture, 'FINANCIADORES');
    await estabilizar(fixture);
    expect(viejo.cancelled).toBe(true);
    httpMock
      .expectOne(`${BASE}/FINANCIADORES?${ESTE_MES}`)
      .flush({ ...reporte(), reporte: 'FINANCIADORES', secciones: [] });
    await estabilizar(fixture);
    httpMock.expectOne((p) => p.url === `${BASE}/FINANCIADORES/serie`).flush(SIN_SERIES);
    await estabilizar(fixture);
    // El nombre visible, no el código.
    expect(contenido(fixture)).toContain('Obras sociales y prepagas');
  });

  it('"Otro…": escribir las fechas no pide nada; recién "Aplicar", y solo un período válido', async () => {
    const fixture = await generado();

    boton(fixture, 'Otro…').click();
    await estabilizar(fixture);
    const html = fixture.nativeElement as HTMLElement;
    expect(html.querySelector<HTMLInputElement>('#reporte-desde')?.value).toBe('2026-09-01');
    expect(html.querySelector<HTMLInputElement>('#reporte-hasta')?.value).toBe('2026-09-15');
    httpMock.expectNone((p) => p.url.startsWith(`${BASE}/`));
    // Fuera de la grilla del sistema (`container-type` le daba ancho cero y desbordaba la fila
    // en tablet) y "Aplicar" con la clase de botón.
    expect(html.querySelector('form.reporte-contexto__fechas')?.classList).toContain(
      'formulario--libre',
    );
    expect(boton(fixture, 'Aplicar')?.classList).toContain('boton');

    // Escribir una fecha válida no pide nada, ni aunque el campo dispare change.
    escribir(fixture, '#reporte-desde', '2026-08-01');
    await estabilizar(fixture);
    httpMock.expectNone((p) => p.url.startsWith(`${BASE}/`));

    escribir(fixture, '#reporte-hasta', '2026-07-01');
    boton(fixture, 'Aplicar').click();
    await estabilizar(fixture);
    expect(contenido(fixture)).toContain('El período termina antes de empezar');
    expect(html.querySelector('#reporte-desde')?.getAttribute('aria-describedby')).toContain(
      'error-rango',
    );
    httpMock.expectNone((p) => p.url.startsWith(`${BASE}/`));

    escribir(fixture, '#reporte-desde', '2024-01-01');
    escribir(fixture, '#reporte-hasta', '2026-01-01');
    boton(fixture, 'Aplicar').click();
    await estabilizar(fixture);
    expect(contenido(fixture)).toContain('como máximo 366');
    httpMock.expectNone((p) => p.url.startsWith(`${BASE}/`));

    escribir(fixture, '#reporte-desde', '2025-12-01');
    await estabilizar(fixture);
    httpMock.expectNone((p) => p.url.startsWith(`${BASE}/`));
    boton(fixture, 'Aplicar').click();
    await estabilizar(fixture);
    httpMock
      .expectOne(`${BASE}/OPERATIVO?desde=2025-12-01&hasta=2026-01-01`)
      .flush(reporte(0, { desde: '2025-12-01', hasta: '2026-01-01' }));
    await estabilizar(fixture);
    expect(contenido(fixture)).not.toContain('como máximo 366');
    expect(html.querySelector('.grande')).not.toBeNull();
  });

  it('el rango que rechaza el servidor se dice junto al período, sin alerta', async () => {
    const fixture = await montar();
    httpMock.expectOne(`${BASE}/OPERATIVO?${ESTE_MES}`).flush(
      {
        type: 'https://akine.app/problems/rango-de-reporte-invalido',
        detail: 'El periodo pedido son 400 días y el máximo es 366',
        maximoDias: 366,
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await estabilizar(fixture);

    const raiz = fixture.nativeElement as HTMLElement;
    expect(raiz.querySelector('#error-rango.campo__error')?.textContent).toContain(
      'El periodo pedido son 400 días y el máximo es 366',
    );
    expect(raiz.querySelector('app-alerta')).toBeNull();
  });

  it('un error del servidor se reintenta con el mismo pedido', async () => {
    const fixture = await montar();
    httpMock
      .expectOne(`${BASE}/OPERATIVO?${ESTE_MES}`)
      .flush('', { status: 500, statusText: 'Server Error' });
    await estabilizar(fixture);
    expect(contenido(fixture)).toContain('No se pudo generar el reporte');

    boton(fixture, 'Reintentar').click();
    await estabilizar(fixture);
    httpMock.expectOne(`${BASE}/OPERATIVO?${ESTE_MES}`).flush(reporte());
    await estabilizar(fixture);
    expect(contenido(fixture)).not.toContain('No se pudo generar el reporte');
  });

  it('un 403 no ofrece Reintentar: no cambia por volver a pedir', async () => {
    const fixture = await montar();
    httpMock
      .expectOne(`${BASE}/OPERATIVO?${ESTE_MES}`)
      .flush({ type: 'about:blank' }, { status: 403, statusText: 'Forbidden' });
    await estabilizar(fixture);
    expect(contenido(fixture)).toContain('No se pudo generar el reporte');
    expect(boton(fixture, 'Reintentar')).toBeUndefined();
  });

  it('el "?" no nombra secciones que el reporte no dibuja', async () => {
    const fixture = await montar('SERVICIOS', false, {
      catalogo: CATALOGO_REAL,
      permisos: { permissions: ['cobro:register', 'clase:read', 'pase:read'] },
    });
    httpMock.expectOne(`${BASE}/SERVICIOS?${ESTE_MES}`);
    const ayuda = (fixture.nativeElement as HTMLElement).querySelector('app-ayuda')!;
    const previstas = [...ayuda.querySelectorAll('.previstas__lista li')].map((li) =>
      (li.textContent ?? '').trim(),
    );
    expect(previstas.length).toBeGreaterThan(0);
    expect(previstas).not.toContain('Clases');
  });

  it('anuncia la carga a los lectores de pantalla', async () => {
    const fixture = await montar();
    const vivo = (fixture.nativeElement as HTMLElement).querySelector('[aria-live="polite"]');
    expect(vivo?.textContent).toContain('Calculando el reporte');
    httpMock.expectOne(`${BASE}/OPERATIVO?${ESTE_MES}`).flush(reporte());
    await estabilizar(fixture);
    expect(vivo?.textContent).toContain('Reporte Operativo de la sede listo');
  });

  it('el "?" dice qué trae el reporte y de dónde salen los números grandes', async () => {
    const fixture = await generado();
    const ayuda = (fixture.nativeElement as HTMLElement).querySelector('app-ayuda')!;
    const texto = (ayuda.textContent ?? '').replace(/\s+/g, ' ');
    expect(texto).toContain('Este reporte trae');
    expect(texto).toContain('consultarla queda registrada');
    expect(texto).toContain('Cobros registrados. Por el día del cobro, en el horario de la sede.');
  });

  it('descarga el CSV pidiéndolo como text/csv y con el período del reporte', async () => {
    const fixture = await generado();
    const crear = vi.fn(() => 'blob:x');
    const revocar = vi.fn();
    Object.assign(URL, { createObjectURL: crear, revokeObjectURL: revocar });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    boton(fixture, 'Descargar CSV').click();
    const pedido = httpMock.expectOne(`${BASE}/OPERATIVO/export?${ESTE_MES}`);
    expect(pedido.request.headers.get('Accept')).toBe('text/csv');
    pedido.flush('seccion,clave,valor\n', {
      headers: {
        'Content-Disposition': 'attachment; filename="reporte-operativo-2026-09-01_2026-09-15.csv"',
      },
    });
    await estabilizar(fixture);

    expect(crear).toHaveBeenCalled();
    expect(revocar).toHaveBeenCalledWith('blob:x');
    expect((click.mock.contexts.at(-1) as HTMLAnchorElement).download).toBe(
      'reporte-operativo-2026-09-01_2026-09-15.csv',
    );
    click.mockRestore();
  });

  it('una descarga rechazada va al aviso global con Reintentar', async () => {
    const fixture = await generado();

    boton(fixture, 'Descargar CSV').click();
    httpMock
      .expectOne(`${BASE}/OPERATIVO/export?${ESTE_MES}`)
      .flush('', { status: 500, statusText: 'Server Error' });
    await estabilizar(fixture);

    const [aviso] = TestBed.inject(AvisosStore).avisos();
    expect(aviso?.tipo).toBe('error');
    expect(aviso?.titulo).toBe('No pudimos descargar el CSV');
    expect(aviso?.accion?.etiqueta).toBe('Reintentar');
    expect(boton(fixture, 'Descargar CSV').disabled).toBe(false);
  });

  it('al entrar pide el Económico, que no es clínico, y nada de lo clínico', async () => {
    const fixture = await montar(null, false);
    httpMock
      .expectOne(`${BASE}/ECONOMICO?${ESTE_MES}`)
      .flush({ ...reporte(), reporte: 'ECONOMICO' });
    await estabilizar(fixture);
    httpMock.expectOne((p) => p.url === `${BASE}/ECONOMICO/serie`).flush(SIN_SERIES);
    await estabilizar(fixture);
    sinPedidosClinicos();
    expect(contenido(fixture)).not.toContain('queda registrado');
  });

  describe('la compuerta clínica no depende de lo que el front deduce', () => {
    /** Elige cada reporte clinico y comprueba que espera "Ver reporte" sin pedir nada. */
    async function cadaClinicoEspera(fixture: ComponentFixture<ReportesPage>) {
      for (const clinico of ['OPERATIVO', 'CLINICO', 'CONTINUIDAD']) {
        elegirReporte(fixture, clinico);
        await estabilizar(fixture);
        sinPedidosClinicos();
        expect(boton(fixture, 'Ver reporte'), clinico).toBeDefined();
        expect((fixture.nativeElement as HTMLElement).querySelector('.grande')).toBeNull();
      }
    }

    it('con el catálogo caído, los tres clínicos esperan "Ver reporte"', async () => {
      const fixture = await montar(null, false, { catalogo: 'falla' });
      httpMock
        .expectOne(`${BASE}/ECONOMICO?${ESTE_MES}`)
        .flush({ ...reporte(), reporte: 'ECONOMICO' });
      await estabilizar(fixture);
      httpMock.expectOne((p) => p.url === `${BASE}/ECONOMICO/serie`).flush(SIN_SERIES);
      await estabilizar(fixture);
      await cadaClinicoEspera(fixture);
    });

    it('con un catálogo sin secciones, los tres clínicos esperan "Ver reporte"', async () => {
      const sinSecciones = {
        reportes: CATALOGO_REAL.reportes.map((r) => ({ reporte: r.reporte })),
      };
      const fixture = await montar(null, false, { catalogo: sinSecciones });
      httpMock
        .expectOne(`${BASE}/ECONOMICO?${ESTE_MES}`)
        .flush({ ...reporte(), reporte: 'ECONOMICO' });
      await estabilizar(fixture);
      httpMock.expectOne((p) => p.url === `${BASE}/ECONOMICO/serie`).flush(SIN_SERIES);
      await estabilizar(fixture);
      await cadaClinicoEspera(fixture);
    });

    it('con los permisos caídos, la sección clínica cuenta como visible', async () => {
      const fixture = await montar('CLINICO', false, { permisos: 'falla' });
      sinPedidosClinicos();
      expect(boton(fixture, 'Ver reporte')).toBeDefined();
      // Se ofrece todo lo del catalogo y el servidor decide.
      expect(
        (fixture.nativeElement as HTMLElement).querySelectorAll('#reporte-codigo option'),
      ).toHaveLength(CATALOGO.reportes.length);
    });

    it('cambiar de sede con un clínico confirmado vuelve a pedir "Ver reporte"', async () => {
      const fixture = await montar('CLINICO');
      httpMock.expectOne(`${BASE}/CLINICO?${ESTE_MES}`).flush({ ...reporte(), reporte: 'CLINICO' });
      await estabilizar(fixture);
      httpMock.match((p) => p.url === `${BASE}/CLINICO/serie`).forEach((p) => p.flush(SIN_SERIES));
      await estabilizar(fixture);
      expect(contenido(fixture)).toContain('Consultar este reporte queda registrado.');
      expect(
        (fixture.nativeElement as HTMLElement).querySelector('.reporte-detalle, .grande'),
      ).not.toBeNull();

      tenantContext.select({
        organizationId: 1,
        organizationName: 'Centro Belgrano',
        consultorioId: 4,
        consultorioName: 'Sede Norte',
      });
      await estabilizar(fixture);
      const otra = '/api/v1/consultorios/4/reportes';
      await leerCatalogoYPermisos(fixture, otra, CATALOGO, ADMIN);
      sinPedidosClinicos(otra);
      expect(boton(fixture, 'Ver reporte')).toBeDefined();
      // Los numeros de la sede anterior no quedan a la vista.
      expect(
        (fixture.nativeElement as HTMLElement).querySelector('.reporte-detalle, .grande'),
      ).toBeNull();
    });

    it('salir de la pantalla con un clínico en vuelo lo cancela y no pide su serie', async () => {
      const fixture = await montar('CLINICO');
      const enVuelo = httpMock.expectOne(`${BASE}/CLINICO?${ESTE_MES}`);
      fixture.destroy();
      expect(enVuelo.cancelled).toBe(true);
      httpMock.expectNone((p) => p.url.startsWith(`${BASE}/CLINICO/serie`));
    });

    it('el catálogo de la sede anterior en vuelo se descarta al cambiar de sede', async () => {
      tenantContext.select({
        organizationId: 1,
        organizationName: 'Centro Belgrano',
        consultorioId: CONSULTORIO,
        consultorioName: 'Sede Centro',
      });
      const fixture = TestBed.createComponent(ReportesPage);
      fixture.detectChanges();
      const viejo = httpMock.expectOne(BASE);
      tenantContext.select({
        organizationId: 1,
        organizationName: 'Centro Belgrano',
        consultorioId: 4,
        consultorioName: 'Sede Norte',
      });
      await estabilizar(fixture);
      expect(viejo.cancelled).toBe(true);
      const otra = '/api/v1/consultorios/4/reportes';
      httpMock.expectOne(otra).flush(CATALOGO);
      await estabilizar(fixture);
      // El store junta los dos pedidos de permisos de la misma epoca en uno.
      httpMock.match('/api/v1/me/permissions').forEach((p) => {
        if (!p.cancelled) {
          p.flush(ADMIN);
        }
      });
      await estabilizar(fixture);
      httpMock.expectOne(`${otra}/ECONOMICO?${ESTE_MES}`);
    });

    it('sin ningún reporte visible no pide nada y lo dice', async () => {
      const fixture = await montar(null, false, {
        catalogo: CATALOGO_REAL,
        permisos: { permissions: [], ownScopedPermissions: [] },
      });
      httpMock.expectNone((p) => p.url.startsWith(`${BASE}/`));
      expect(contenido(fixture)).toContain('No tenés reportes para ver en esta sede.');
    });
  });

  it('un reporte clínico no se pide hasta "Ver reporte"; después, el período lo vuelve a pedir con aviso', async () => {
    const fixture = await montar(null, false);
    httpMock
      .expectOne(`${BASE}/ECONOMICO?${ESTE_MES}`)
      .flush({ ...reporte(), reporte: 'ECONOMICO' });
    await estabilizar(fixture);
    httpMock.expectOne((p) => p.url === `${BASE}/ECONOMICO/serie`).flush(SIN_SERIES);
    await estabilizar(fixture);

    elegirReporte(fixture, 'CLINICO');
    await estabilizar(fixture);
    httpMock.expectNone((p) => p.url.startsWith(`${BASE}/CLINICO`));
    expect(contenido(fixture)).toContain(
      'Este reporte incluye datos clínicos de pacientes: consultarlo queda registrado.',
    );
    // El reporte anterior no queda a la vista como si fuera este.
    expect((fixture.nativeElement as HTMLElement).querySelector('.grande')).toBeNull();

    // Un atajo tampoco lo pide solo.
    boton(fixture, 'Mes pasado').click();
    await estabilizar(fixture);
    httpMock.expectNone((p) => p.url.startsWith(`${BASE}/CLINICO`));

    boton(fixture, 'Ver reporte').click();
    await estabilizar(fixture);
    httpMock
      .expectOne(`${BASE}/CLINICO?desde=2026-08-01&hasta=2026-08-31`)
      .flush({ ...reporte(), reporte: 'CLINICO' });
    await estabilizar(fixture);
    expect(contenido(fixture)).toContain('Consultar este reporte queda registrado.');

    // Ya confirmado, cambiar el período lo vuelve a pedir.
    boton(fixture, 'Este mes').click();
    await estabilizar(fixture);
    httpMock.expectOne(`${BASE}/CLINICO?${ESTE_MES}`).flush({ ...reporte(), reporte: 'CLINICO' });
    await estabilizar(fixture);

    // Ir a otro reporte y volver pide confirmar de nuevo.
    elegirReporte(fixture, 'TURNOS');
    await estabilizar(fixture);
    httpMock.expectOne(`${BASE}/TURNOS?${ESTE_MES}`).flush({ ...reporte(), reporte: 'TURNOS' });
    await estabilizar(fixture);
    httpMock.expectOne((p) => p.url === `${BASE}/TURNOS/serie`).flush(SIN_SERIES);
    await estabilizar(fixture);
    elegirReporte(fixture, 'CLINICO');
    await estabilizar(fixture);
    httpMock.expectNone((p) => p.url.startsWith(`${BASE}/CLINICO`));
    expect(boton(fixture, 'Ver reporte')).toBeDefined();
  });

  it('el reporte clínico que trae la ruta también espera "Ver reporte"', async () => {
    const fixture = await montar('OPERATIVO', false);
    httpMock.expectNone((p) => p.url.startsWith(`${BASE}/`));
    // No es una pantalla colgada: el reporte esta elegido y pide la confirmacion.
    expect(
      (fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>('#reporte-codigo')
        ?.value,
    ).toBe('OPERATIVO');
    expect(contenido(fixture)).toContain(
      'Este reporte incluye datos clínicos de pacientes: consultarlo queda registrado.',
    );
    expect(boton(fixture, 'Ver reporte')).toBeDefined();
  });

  it('"Ver reporte" anuncia lo que pasa y deja el foco en el resultado', async () => {
    const fixture = await montar('OPERATIVO', false);
    const html = fixture.nativeElement as HTMLElement;
    const vivo = html.querySelector('[aria-live="polite"]');
    expect(vivo?.textContent).toContain('tocá Ver reporte para consultarlo');

    const verReporte = boton(fixture, 'Ver reporte');
    verReporte.focus();
    verReporte.click();
    await estabilizar(fixture);
    expect(document.activeElement?.tagName).toBe('H2');
    expect(document.activeElement?.textContent?.trim()).toBe('Operativo de la sede');
    expect(vivo?.textContent).toContain('Calculando el reporte');
    httpMock.expectOne(`${BASE}/OPERATIVO?${ESTE_MES}`).flush(reporte());
    await estabilizar(fixture);
    expect(vivo?.textContent).toContain('Reporte Operativo de la sede listo');
  });

  it('siempre dice qué período muestra, y marca lo escrito sin aplicar', async () => {
    const fixture = await generado();
    const rango = () =>
      (
        (fixture.nativeElement as HTMLElement).querySelector('.reporte-contexto__rango')
          ?.textContent ?? ''
      ).replace(/\s+/g, ' ');
    expect(rango()).toContain('Mostrando del 01/09/2026 al 15/09/2026');

    boton(fixture, 'Otro…').click();
    await estabilizar(fixture);
    expect(rango()).toContain('Mostrando del 01/09/2026 al 15/09/2026');
    expect(rango()).not.toContain('Sin aplicar');

    escribir(fixture, '#reporte-desde', '2026-08-01');
    await estabilizar(fixture);
    expect(rango()).toContain('Mostrando del 01/09/2026 al 15/09/2026');
    expect(rango()).toContain('Sin aplicar');

    // Un "Aplicar" invalido deja los numeros de antes, pero dice de que periodo son.
    escribir(fixture, '#reporte-hasta', '2026-07-01');
    boton(fixture, 'Aplicar').click();
    await estabilizar(fixture);
    httpMock.expectNone((p) => p.url.startsWith(`${BASE}/`));
    expect(contenido(fixture)).toContain('termina antes de empezar');
    expect(rango()).toContain('Mostrando del 01/09/2026 al 15/09/2026');
    expect(rango()).toContain('Sin aplicar');
  });

  it('"Este mes" vuelve a leer hoy: pasada la medianoche cuenta desde el día nuevo', async () => {
    const fixture = await generado();
    vi.setSystemTime(new Date('2026-09-16T15:00:00Z'));
    boton(fixture, 'Este mes').click();
    await estabilizar(fixture);
    httpMock.expectOne(`${BASE}/OPERATIVO?desde=2026-09-01&hasta=2026-09-16`);
  });

  describe('lo que ve un kinesiólogo', () => {
    it('arranca en Turnos, el primero visible y no clínico, sin pedir nada antes', async () => {
      const fixture = await montar(null, false, { catalogo: CATALOGO_REAL, permisos: KINE });
      httpMock.expectNone((p) => p.url.startsWith(`${BASE}/ECONOMICO`));
      httpMock.expectOne(`${BASE}/TURNOS?${ESTE_MES}`).flush({ ...reporte(), reporte: 'TURNOS' });
      await estabilizar(fixture);
      httpMock.expectOne((p) => p.url === `${BASE}/TURNOS/serie`).flush(SIN_SERIES);
      await estabilizar(fixture);
      const opciones = [
        ...(fixture.nativeElement as HTMLElement).querySelectorAll('#reporte-codigo option'),
      ].map((o) => o.textContent?.trim());
      expect(opciones).toEqual(['Operativo de la sede', 'Turnos', 'Clases', 'Actividad clínica']);
      // Agrupados; "Plata" no aparece: el kinesiólogo no ve ninguno de sus reportes.
      const grupos = [
        ...(fixture.nativeElement as HTMLElement).querySelectorAll('#reporte-codigo optgroup'),
      ].map((g) => g.getAttribute('label'));
      expect(grupos).toEqual(['Resumen', 'Agenda y clases', 'Clínica']);
    });

    it('un reporte oculto en la ruta cae al inicial con un aviso', async () => {
      const fixture = await montar('ECONOMICO', false, {
        catalogo: CATALOGO_REAL,
        permisos: KINE,
      });
      httpMock.expectNone((p) => p.url.startsWith(`${BASE}/ECONOMICO`));
      httpMock.expectOne(`${BASE}/TURNOS?${ESTE_MES}`).flush({ ...reporte(), reporte: 'TURNOS' });
      await estabilizar(fixture);
      httpMock.expectOne((p) => p.url === `${BASE}/TURNOS/serie`).flush(SIN_SERIES);
      await estabilizar(fixture);
      expect(contenido(fixture)).toContain('No tenés permiso para ver ese reporte.');

      // El aviso es de la ruta: al elegir otro reporte se va.
      elegirReporte(fixture, 'CLASES');
      await estabilizar(fixture);
      httpMock.expectOne(`${BASE}/CLASES?${ESTE_MES}`);
      expect(contenido(fixture)).not.toContain('No tenés permiso para ver ese reporte.');
    });

    it('Continuidad no cuenta como clínico si su sección clínica no se ve', async () => {
      // Con `reporte:read` sin limitar pero sin `hc:read`: la seccion clinica falta.
      const sinHistoria = {
        permissions: ['reporte:read', 'turno:read'],
        ownScopedPermissions: [],
      };
      const catalogo = {
        reportes: [
          {
            reporte: 'CONTINUIDAD',
            secciones: [seccion('continuidad', 'hc:read', true), seccion('turnos', 'turno:read')],
          },
        ],
      };
      const fixture = await montar('CONTINUIDAD', false, { catalogo, permisos: sinHistoria });
      expect(boton(fixture, 'Ver reporte')).toBeUndefined();
      httpMock
        .expectOne(`${BASE}/CONTINUIDAD?${ESTE_MES}`)
        .flush({ ...reporte(), reporte: 'CONTINUIDAD', secciones: [] });
      await estabilizar(fixture);
      httpMock.expectOne((p) => p.url === `${BASE}/CONTINUIDAD/serie`).flush(SIN_SERIES);
      await estabilizar(fixture);
    });

    it('"Ves solo tu propia actividad" no aparece si el reporte no trae nada visible', async () => {
      const fixture = await montar(null, false, { catalogo: CATALOGO_REAL, permisos: KINE });
      httpMock.expectOne(`${BASE}/TURNOS?${ESTE_MES}`).flush({
        ...reporte(),
        reporte: 'TURNOS',
        secciones: [],
        advertencias: [{ codigo: 'alcance-actividad-propia', detalle: 'Solo lo tuyo' }],
      });
      await estabilizar(fixture);
      httpMock.expectOne((p) => p.url === `${BASE}/TURNOS/serie`).flush(SIN_SERIES);
      await estabilizar(fixture);
      expect(contenido(fixture)).toContain('Este reporte no tiene nada que puedas ver');
      expect(contenido(fixture)).not.toContain('Ves solo tu propia actividad');
    });
  });

  it('el administrador, con todo visible, sigue arrancando en el Económico', async () => {
    const fixture = await montar(null, false, {
      catalogo: CATALOGO_REAL,
      permisos: {
        permissions: [
          'clase:read',
          'cobro:register',
          'hc:read',
          'inscripcion:read',
          'pase:read',
          'reporte:read',
          'sesion:register',
          'turno:read',
        ],
        ownScopedPermissions: [],
      },
    });
    httpMock
      .expectOne(`${BASE}/ECONOMICO?${ESTE_MES}`)
      .flush({ ...reporte(), reporte: 'ECONOMICO' });
    await estabilizar(fixture);
    httpMock.expectOne((p) => p.url === `${BASE}/ECONOMICO/serie`).flush(SIN_SERIES);
    await estabilizar(fixture);
    expect(
      (fixture.nativeElement as HTMLElement).querySelectorAll('#reporte-codigo option'),
    ).toHaveLength(9);
  });

  it('sin sede en el contexto no pide nada y manda al selector', async () => {
    const fixture = TestBed.createComponent(ReportesPage);
    fixture.detectChanges();
    await estabilizar(fixture);

    httpMock.expectNone((p) => p.url.startsWith(BASE));
    expect(contenido(fixture)).toContain('Elegir contexto');
  });

  it(
    'no tiene violaciones de accesibilidad con el reporte y su gráfico',
    async () => {
      const fixture = await generado(reporte(), SERIE);
      await esperarSinViolaciones(fixture.nativeElement as HTMLElement);
      await elegirPestana(fixture, 'Turnos');
      await esperarSinViolaciones(fixture.nativeElement as HTMLElement);
    },
    TIMEOUT_AXE,
  );

  // ------------------------------------------------------------------------------------

  /**
   * Monta la pantalla con `?reporte=` (por defecto OPERATIVO, el de los datos de prueba) y, si es
   * clínico, toca "Ver reporte". `null` entra sin reporte en la ruta.
   */
  async function montar(
    deLaRuta: string | null = 'OPERATIVO',
    confirmar = true,
    { catalogo = CATALOGO, permisos = ADMIN }: { catalogo?: Respuesta; permisos?: Respuesta } = {},
  ): Promise<ComponentFixture<ReportesPage>> {
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: CONSULTORIO,
      consultorioName: 'Sede Centro',
    });
    const fixture = TestBed.createComponent(ReportesPage);
    if (deLaRuta !== null) {
      fixture.componentRef.setInput('reporte', deLaRuta);
    }
    fixture.detectChanges();
    await leerCatalogoYPermisos(fixture, BASE, catalogo, permisos);
    if (confirmar) {
      const verReporte = boton(fixture, 'Ver reporte');
      expect(verReporte, 'montar() pidió confirmar y no hay "Ver reporte"').toBeDefined();
      verReporte.click();
      await estabilizar(fixture);
    }
    return fixture;
  }

  /** Hasta tener el catalogo y los permisos de la sede no se pide ningun reporte. */
  async function leerCatalogoYPermisos(
    fixture: ComponentFixture<ReportesPage>,
    base: string,
    catalogo: Respuesta,
    permisos: Respuesta,
  ): Promise<void> {
    httpMock.expectNone((p) => p.url.startsWith(`${base}/`));
    responder(httpMock.expectOne(base), catalogo);
    await estabilizar(fixture);
    httpMock.expectNone((p) => p.url.startsWith(`${base}/`));
    responder(httpMock.expectOne('/api/v1/me/permissions'), permisos);
    await estabilizar(fixture);
  }

  function responder(pedido: TestRequest, respuesta: Respuesta): void {
    if (respuesta === 'falla') {
      pedido.flush('', { status: 500, statusText: 'Server Error' });
    } else {
      pedido.flush(respuesta);
    }
  }

  /** Ninguna de las tres rutas de un reporte clinico salio hacia la api. */
  function sinPedidosClinicos(base = BASE): void {
    for (const clinico of ['OPERATIVO', 'CLINICO', 'CONTINUIDAD']) {
      httpMock.expectNone((p) => p.url.startsWith(`${base}/${clinico}`));
    }
  }

  /**
   * El Operativo ya confirmado y generado. Es clinico: su serie no se pide hasta abrir Evolucion;
   * con `serie`, se abre y se responde con ella.
   */
  async function generado(respuesta: object = reporte(), serie?: Respuesta) {
    const fixture = await montar();
    httpMock.expectOne(`${BASE}/OPERATIVO?${ESTE_MES}`).flush(respuesta);
    await estabilizar(fixture);
    httpMock.expectNone((p) => p.url.startsWith(`${BASE}/OPERATIVO/serie`));
    if (serie !== undefined) {
      await elegirPestana(fixture, 'Evolución');
      responder(httpMock.expectOne(`${BASE}/OPERATIVO/serie?${ESTE_MES}&agrupacion=DIA`), serie);
      await estabilizar(fixture);
    }
    return fixture;
  }

  async function estabilizar(fixture: ComponentFixture<ReportesPage>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function elegirPestana(fixture: ComponentFixture<ReportesPage>, nombre: string) {
    const pestana = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    ].find((t) => t.textContent?.trim() === nombre);
    expect(pestana, nombre).toBeDefined();
    pestana!.click();
    await estabilizar(fixture);
  }

  function elegirReporte(fixture: ComponentFixture<ReportesPage>, codigo: string) {
    const select = (fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>(
      '#reporte-codigo',
    )!;
    select.value = codigo;
    select.dispatchEvent(new Event('change'));
  }

  function contenido(fixture: ComponentFixture<ReportesPage>): string {
    return ((fixture.nativeElement as HTMLElement).textContent ?? '').replace(/\s+/g, ' ');
  }

  /** Escribe en un campo como lo haría la persona: input y change, sin "Aplicar". */
  function escribir(fixture: ComponentFixture<ReportesPage>, selector: string, valor: string) {
    const campo = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(selector)!;
    campo.value = valor;
    campo.dispatchEvent(new Event('input'));
    campo.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  function boton(fixture: ComponentFixture<ReportesPage>, texto: string): HTMLButtonElement {
    const botones = (fixture.nativeElement as HTMLElement).querySelectorAll('button');
    return Array.from(botones).find((b) => b.textContent?.includes(texto))!;
  }
});
