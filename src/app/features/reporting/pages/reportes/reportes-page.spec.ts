import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { ReportesPage } from './reportes-page';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { provideApi } from '../../../../api/generated/provide-api';
import { signal } from '@angular/core';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { FuncionesIaStore } from '../../../../core/services/funciones-ia.store';
import { AvisosStore } from '../../../../core/services/avisos.store';

const CONSULTORIO = 3;
const BASE = `/api/v1/consultorios/${CONSULTORIO}/reportes`;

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
  ],
};

/** Lo que manda el servidor (datos sinteticos), con los campos que el contrato 0.66.0 no declara. */
const REPORTE = {
  reporte: 'OPERATIVO',
  consultorioId: CONSULTORIO,
  desde: '2026-09-01',
  hasta: '2026-09-30',
  zona: 'America/Argentina/Cordoba',
  generadoEn: '2026-10-01T12:00:00Z',
  secciones: [
    {
      seccion: 'turnos',
      titulo: 'Turnos',
      indicadores: [
        {
          clave: 'turnos-atendidos',
          etiqueta: 'Turnos atendidos',
          tipo: 'CONTEO',
          valor: 42,
          fuente: 'M12 turno',
          criterioDeFecha: 'inicio del turno, en la zona de la sede',
        },
      ],
      columnas: ['Estado', 'Cantidad'],
      filas: [['ATENDIDO', '42']],
    },
  ],
  omitidas: [{ seccion: 'casos', permisoRequerido: 'hc:read' }],
  advertencias: [
    { seccion: 'turnos', codigo: 'alcance-actividad-propia', detalle: 'Solo lo tuyo' },
    { seccion: 'turnos', codigo: 'otra', detalle: 'Los ausentes cuentan aparte' },
  ],
};

/** Serie temporal (DP-45): dos indicadores de dos secciones, por dia. */
const SERIE = {
  reporte: 'OPERATIVO',
  consultorioId: CONSULTORIO,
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
      fuente: 'M19 cobro',
      criterioDeFecha: 'cobrado_en',
      total: 1500,
      puntos: [
        { desde: '2026-09-01', hasta: '2026-09-01', valor: 1000 },
        { desde: '2026-09-02', hasta: '2026-09-02', valor: 0 },
        { desde: '2026-09-03', hasta: '2026-09-03', valor: 500 },
      ],
    },
    {
      seccion: 'turnos',
      clave: 'turnos-totales',
      etiqueta: 'Turnos',
      tipo: 'CONTEO',
      total: 4,
      puntos: [
        { desde: '2026-09-01', hasta: '2026-09-01', valor: 1 },
        { desde: '2026-09-02', hasta: '2026-09-02', valor: 3 },
        { desde: '2026-09-03', hasta: '2026-09-03', valor: 0 },
      ],
    },
  ],
};

/**
 * Tablero de reportes (M23). Cubre lo que decide comportamiento: que el periodo se valide antes de
 * pedir, que cada indicador diga de donde sale, que lo omitido y el recorte a actividad propia se
 * declaren, y que el CSV se pida como CSV.
 */
describe('ReportesPage', () => {
  // La IA se ve con la funcion ASISTENTE activa y asistente:use; cada spec puede apagarlas.
  const iaActiva = signal(true);
  const permisoAsistente = signal(true);
  let httpMock: HttpTestingController;
  let tenantContext: TenantContextStore;

  beforeEach(async () => {
    iaActiva.set(true);
    permisoAsistente.set(true);
    await TestBed.configureTestingModule({
      imports: [ReportesPage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
        {
          provide: PermissionsStore,
          useValue: {
            cargados: () => false,
            tiene: (p: string) => p !== 'asistente:use' || permisoAsistente(),
          },
        },
        { provide: FuncionesIaStore, useValue: { activa: () => iaActiva() } },
      ],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    tenantContext = TestBed.inject(TenantContextStore);
  });

  afterEach(() => httpMock.verify());

  it('genera el reporte con fuente, criterio, detalle, omitidas y el recorte propio', async () => {
    const fixture = await generado();
    const texto = contenido(fixture);

    expect(texto).toContain('Turnos atendidos');
    expect(texto).toContain('42');
    expect(texto).toContain('M12 turno');
    expect(texto).toContain('inicio del turno, en la zona de la sede');
    expect(texto).toContain('Atendido');
    expect(texto).toContain('Casos clínicos: hace falta leer historia clínica (hc:read)');
    expect(texto).toContain('Ves solo tu propia actividad');
    expect(texto).toContain('Los ausentes cuentan aparte');
    expect(texto).not.toContain('Solo lo tuyo');
    expect(texto).toContain('Del 01/09/2026 al 30/09/2026');
  });

  it('el gráfico de evolución dibuja un indicador por vez con el total del servidor', async () => {
    const fixture = await generado(SERIE);
    const html = fixture.nativeElement as HTMLElement;

    expect(contenido(fixture)).toContain('Evolución por día');
    expect(html.querySelector('.serie-resumen')?.textContent?.replace(/\s+/g, '')).toBe(
      'Cobrado$1.500,00enelperíodo',
    );
    expect(contenido(fixture)).toContain('M19 cobro');
    const lienzo = html.querySelector<HTMLElement>('[role="group"]')!;
    expect(lienzo.getAttribute('aria-label')?.replace(/\s+/g, ' ')).toBe(
      'Barras de Cobrado por día, del 01/09/2026 al 03/09/2026; total $ 1.500,00; ' +
        'la más alta, 01/09/2026: $ 1.000,00.',
    );
    // La misma informacion en tabla, para quien no ve el dibujo.
    const filas = [...html.querySelectorAll('.grafico__datos tbody tr')].map((f) =>
      [...f.querySelectorAll('td')].map((c) => (c.textContent ?? '').replace(/\s+/g, ' ').trim()),
    );
    expect(filas).toEqual([
      ['01/09/2026', '$ 1.000,00'],
      ['02/09/2026', '$ 0,00'],
      ['03/09/2026', '$ 500,00'],
    ]);

    // Otro indicador: otra serie, no la suma de las dos.
    const selector = html.querySelector<HTMLSelectElement>('#serie-indicador')!;
    selector.value = 'turnos/turnos-totales';
    selector.dispatchEvent(new Event('change'));
    await estabilizar(fixture);
    expect(html.querySelector('.serie-resumen')?.textContent?.replace(/\s+/g, '')).toBe(
      'Turnos4enelperíodo',
    );
    expect(html.querySelectorAll('.grafico__datos tbody tr')).toHaveLength(3);
  });

  it('un período de más de dos meses se pide por semana', async () => {
    const fixture = await montar();
    escribir(fixture, '#reporte-desde', '2026-07-01');
    escribir(fixture, '#reporte-hasta', '2026-09-30');
    enviar(fixture);
    httpMock.expectOne(`${BASE}/OPERATIVO?desde=2026-07-01&hasta=2026-09-30`).flush(REPORTE);
    await estabilizar(fixture);

    const pedido = httpMock.expectOne((p) => p.url === `${BASE}/OPERATIVO/serie`);
    expect(pedido.request.params.get('agrupacion')).toBe('SEMANA');
    pedido.flush({ message: 'boom' }, { status: 500, statusText: 'Server Error' });
    await estabilizar(fixture);
    // El reporte queda; el gráfico dice que no pudo.
    expect(contenido(fixture)).toContain('Turnos atendidos');
    expect(contenido(fixture)).toContain('No se pudo armar el gráfico de evolución');
  });

  it(
    'rentabilidad y caja por servicio (DP-39): importes legibles, una columna por medio y la advertencia en su sección',
    async () => {
      const fixture = await montar();
      escribir(fixture, '#reporte-desde', '2026-09-01');
      escribir(fixture, '#reporte-hasta', '2026-09-30');
      enviar(fixture);
      httpMock.expectOne(`${BASE}/OPERATIVO?desde=2026-09-01&hasta=2026-09-30`).flush({
        ...REPORTE,
        reporte: 'SERVICIOS',
        omitidas: [],
        secciones: [
          {
            seccion: 'rentabilidad-por-servicio',
            titulo: 'Rentabilidad por servicio',
            indicadores: [],
            columnas: [
              'Servicio',
              'Naturaleza',
              'Oferta',
              'Ingresos (devengado)',
              'Egresos imputados',
              'Resultado',
            ],
            filas: [
              ['Kinesiologia', 'CLINICA', 'Kinesio', '1500.00', '250.00', '1250.00'],
              ['(sin imputar)', '', '(egresos sin oferta)', '0.00', '1000.00', '-1000.00'],
            ],
          },
          {
            seccion: 'caja-por-servicio',
            titulo: 'Caja por servicio',
            indicadores: [],
            columnas: ['Servicio', 'Naturaleza', 'Oferta', 'EFECTIVO', 'TRANSFERENCIA', 'Total'],
            filas: [['Pilates', 'BIENESTAR', 'Pilates grupal', '33.33', '366.67', '400.00']],
          },
        ],
        advertencias: [
          {
            seccion: 'rentabilidad-por-servicio',
            codigo: 'rentabilidad-sin-costos',
            detalle: 'Ningún egreso del periodo esta imputado a un servicio',
          },
          { codigo: 'general', detalle: 'Aviso de todo el reporte' },
        ],
      });
      await estabilizar(fixture);
      // Un reporte sin series (los de F9) no dibuja grafico.
      responderSerie({ ...SERIE, series: [] });
      await estabilizar(fixture);
      expect(contenido(fixture)).not.toContain('Evolución por');
      const html = fixture.nativeElement as HTMLElement;
      const texto = contenido(fixture);

      expect(texto).toContain('1.500,00');
      expect(texto).toContain('-1.000,00');
      expect(texto).toContain('366,67');
      expect(texto).toContain('TRANSFERENCIA');
      // Lo que no es importe se deja como vino.
      expect(texto).toContain('(egresos sin oferta)');
      expect(html.querySelectorAll('td.importe').length).toBe(9);

      // La advertencia de la seccion va dentro de la seccion; la general, arriba.
      const secciones = [...html.querySelectorAll('section')];
      const rentabilidad = secciones.find((x) =>
        (x.textContent ?? '').includes('Rentabilidad por servicio'),
      )!;
      expect(rentabilidad.textContent).toContain('Ningún egreso del periodo esta imputado');
      expect(texto.match(/Ningún egreso del periodo/g)?.length).toBe(1);
      expect(texto).toContain('Aviso de todo el reporte');
      await esperarSinViolaciones(html);
    },
    TIMEOUT_AXE,
  );

  it('muestra de antemano las secciones del reporte elegido', async () => {
    const fixture = await montar();
    expect(contenido(fixture)).toContain('Este reporte trae');
    expect(contenido(fixture)).toContain('consultarla queda auditada');
  });

  it('no pide nada con el periodo invertido o mas ancho que la ventana', async () => {
    const fixture = await montar();

    escribir(fixture, '#reporte-desde', '2026-09-30');
    escribir(fixture, '#reporte-hasta', '2026-09-01');
    enviar(fixture);
    expect(contenido(fixture)).toContain('El periodo termina antes de empezar');

    escribir(fixture, '#reporte-desde', '2024-01-01');
    escribir(fixture, '#reporte-hasta', '2026-01-01');
    enviar(fixture);
    expect(contenido(fixture)).toContain('como máximo 366');

    httpMock.expectNone((p) => p.url.startsWith(`${BASE}/`));
  });

  it('traduce el rango que rechaza el servidor', async () => {
    const fixture = await montar();
    escribir(fixture, '#reporte-desde', '2026-09-01');
    escribir(fixture, '#reporte-hasta', '2026-09-30');
    enviar(fixture);

    httpMock.expectOne(`${BASE}/OPERATIVO?desde=2026-09-01&hasta=2026-09-30`).flush(
      {
        type: 'https://akine.app/problems/rango-de-reporte-invalido',
        detail: 'El periodo pedido son 400 días y el máximo es 366',
        maximoDias: 366,
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await estabilizar(fixture);

    // El rango es un dato a corregir: va junto a las fechas, que apuntan al mensaje (UX-12).
    const raiz = fixture.nativeElement as HTMLElement;
    expect(raiz.querySelector('#error-rango.campo__error')?.textContent).toContain(
      'El periodo pedido son 400 días y el máximo es 366',
    );
    expect(raiz.querySelector('#reporte-desde')?.getAttribute('aria-describedby')).toContain(
      'error-rango',
    );
    expect(raiz.querySelector('app-alerta')).toBeNull();
  });

  it('descarga el CSV pidiendolo como text/csv y con el periodo del reporte', async () => {
    const fixture = await generado();
    const crear = vi.fn(() => 'blob:x');
    const revocar = vi.fn();
    Object.assign(URL, { createObjectURL: crear, revokeObjectURL: revocar });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    boton(fixture, 'Descargar CSV').click();
    const pedido = httpMock.expectOne(`${BASE}/OPERATIVO/export?desde=2026-09-01&hasta=2026-09-30`);
    expect(pedido.request.headers.get('Accept')).toBe('text/csv');
    pedido.flush('seccion,clave,valor\n');
    await estabilizar(fixture);

    expect(crear).toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
    expect(revocar).toHaveBeenCalledWith('blob:x');
    // Sin Content-Disposition, el nombre armado aca queda de respaldo.
    expect((click.mock.contexts.at(-1) as HTMLAnchorElement).download).toMatch(/\.csv$/);
    click.mockRestore();
  });

  it('el CSV se guarda con el nombre que decide el servidor en Content-Disposition', async () => {
    const fixture = await generado();
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:y'), revokeObjectURL: vi.fn() });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    boton(fixture, 'Descargar CSV').click();
    httpMock
      .expectOne(`${BASE}/OPERATIVO/export?desde=2026-09-01&hasta=2026-09-30`)
      .flush('seccion,clave,valor\n', {
        headers: {
          'Content-Disposition':
            'attachment; filename="reporte-operativo-2026-09-01_2026-09-30.csv"',
        },
      });
    await estabilizar(fixture);

    expect((click.mock.contexts.at(-1) as HTMLAnchorElement).download).toBe(
      'reporte-operativo-2026-09-01_2026-09-30.csv',
    );
    click.mockRestore();
  });

  it('una descarga rechazada va al aviso global con Reintentar', async () => {
    const fixture = await generado();

    boton(fixture, 'Descargar CSV').click();
    httpMock
      .expectOne(`${BASE}/OPERATIVO/export?desde=2026-09-01&hasta=2026-09-30`)
      .flush('', { status: 500, statusText: 'Server Error' });
    await estabilizar(fixture);

    // Boton suelto, sin formulario: aviso global de error, no un texto dentro del reporte.
    const [aviso] = TestBed.inject(AvisosStore).avisos();
    expect(aviso?.tipo).toBe('error');
    expect(aviso?.titulo).toBe('No pudimos descargar el CSV');
    expect(aviso?.accion?.etiqueta).toBe('Reintentar');
    expect(boton(fixture, 'Descargar CSV').disabled).toBe(false);
  });

  it('sin sede en el contexto no pide nada y manda al selector', async () => {
    const fixture = TestBed.createComponent(ReportesPage);
    fixture.detectChanges();
    await estabilizar(fixture);

    httpMock.expectNone(BASE);
    expect(contenido(fixture)).toContain('Elegir contexto');
  });

  it(
    'no tiene violaciones de accesibilidad con un reporte generado y su gráfico',
    async () => {
      const fixture = await generado(SERIE);
      await esperarSinViolaciones(fixture.nativeElement as HTMLElement);
    },
    TIMEOUT_AXE,
  );

  // ------------------------------------------------------------------------------------

  describe('Generar con IA', () => {
    it('sin la función ASISTENTE del centro, el botón no se renderiza', async () => {
      iaActiva.set(false);
      const fixture = await montar();
      expect(
        Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button')).some((b) =>
          b.textContent?.includes('Generar con IA'),
        ),
      ).toBe(false);
    });

    it('sin asistente:use, el botón no se renderiza', async () => {
      permisoAsistente.set(false);
      const fixture = await montar();
      expect(contenido(fixture)).not.toContain('Generar con IA');
    });

    it('si la IA deja de estar disponible con el panel abierto, el panel desaparece', async () => {
      const fixture = await montar();
      boton(fixture, 'Generar con IA').click();
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).querySelector('#pedido-ia')).not.toBeNull();
      permisoAsistente.set(false);
      fixture.detectChanges();
      await estabilizar(fixture);
      expect((fixture.nativeElement as HTMLElement).querySelector('#pedido-ia')).toBeNull();
    });

    const INTERPRETAR = `/api/v1/consultorios/${CONSULTORIO}/asistente/reportes/interpretar`;

    async function pedir(texto: string) {
      const fixture = await montar();
      boton(fixture, 'Generar con IA').click();
      fixture.detectChanges();
      escribir(fixture, '#pedido-ia', texto);
      armar(fixture);
      return fixture;
    }

    it('completa el formulario, dice qué entendió y genera el reporte de siempre', async () => {
      const fixture = await pedir('turnos de los últimos 5 días');
      expect(contenido(fixture)).toContain('Pensando…');
      expect(boton(fixture, 'Armar reporte').disabled).toBe(true);

      const pedido = httpMock.expectOne(INTERPRETAR);
      expect(pedido.request.body).toEqual({ texto: 'turnos de los últimos 5 días' });
      pedido.flush({
        reporte: 'TURNOS',
        desde: '2026-09-05',
        hasta: '2026-09-09',
        entendido: 'Turnos, del 05/09/2026 al 09/09/2026',
      });
      httpMock.expectOne(`${BASE}/TURNOS?desde=2026-09-05&hasta=2026-09-09`).flush({
        ...REPORTE,
        reporte: 'TURNOS',
      });
      await estabilizar(fixture);
      httpMock
        .expectOne(`${BASE}/TURNOS/serie?desde=2026-09-05&hasta=2026-09-09&agrupacion=DIA`)
        .flush({ ...SERIE, series: [] });
      await estabilizar(fixture);

      const html = fixture.nativeElement as HTMLElement;
      expect(html.querySelector<HTMLSelectElement>('#reporte-codigo')!.value).toBe('TURNOS');
      expect(html.querySelector<HTMLInputElement>('#reporte-desde')!.value).toBe('2026-09-05');
      expect(html.querySelector<HTMLInputElement>('#reporte-hasta')!.value).toBe('2026-09-09');
      expect(contenido(fixture)).toContain('Entendí: Turnos, del 05/09/2026 al 09/09/2026');
      expect(contenido(fixture)).not.toContain('Pensando…');
    });

    it('si no entendió muestra el aviso y no genera nada', async () => {
      const fixture = await pedir('borrá los turnos de ayer');
      httpMock
        .expectOne(INTERPRETAR)
        .flush({ entendido: 'No encontré un reporte para ese pedido.' });
      await estabilizar(fixture);

      expect(contenido(fixture)).toContain('No encontré un reporte para ese pedido.');
      expect(contenido(fixture)).not.toContain('Entendí:');
      httpMock.expectNone((p) => p.url.startsWith(`${BASE}/`));
    });

    it('409 asistente-deshabilitado: dice que la IA no está activa, con role alert', async () => {
      const fixture = await pedir('turnos');
      httpMock
        .expectOne(INTERPRETAR)
        .flush(
          { type: 'https://akine.app/problems/asistente-deshabilitado', status: 409 },
          { status: 409, statusText: 'Conflict' },
        );
      await estabilizar(fixture);

      const alerta = (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]');
      expect(alerta?.textContent).toContain('La IA no está activa en este centro.');
    });

    it('503 y 403 tienen su mensaje', async () => {
      const fixture = await pedir('turnos');
      httpMock
        .expectOne(INTERPRETAR)
        .flush({ status: 503 }, { status: 503, statusText: 'Service Unavailable' });
      await estabilizar(fixture);
      expect(contenido(fixture)).toContain(
        'La IA no está disponible ahora. Probá de nuevo en un rato.',
      );

      armar(fixture);
      httpMock
        .expectOne(INTERPRETAR)
        .flush({ status: 403 }, { status: 403, statusText: 'Forbidden' });
      await estabilizar(fixture);
      expect(contenido(fixture)).toContain('No tenés permiso para usar el asistente.');
    });

    it('Escape cierra el panel y devuelve el foco al botón', async () => {
      const fixture = await montar();
      const abrir = boton(fixture, 'Generar con IA');
      abrir.click();
      fixture.detectChanges();
      const html = fixture.nativeElement as HTMLElement;
      expect(html.querySelector('#pedido-ia')).not.toBeNull();

      html
        .querySelector('#pedido-ia')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
      expect(html.querySelector('#pedido-ia')).toBeNull();
      expect(document.activeElement).toBe(abrir);
    });
  });

  function armar(fixture: ComponentFixture<ReportesPage>) {
    (fixture.nativeElement as HTMLElement)
      .querySelector('#panel-ia')!
      .dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  }

  async function montar(): Promise<ComponentFixture<ReportesPage>> {
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: CONSULTORIO,
      consultorioName: 'Sede Centro',
    });
    const fixture = TestBed.createComponent(ReportesPage);
    fixture.detectChanges();
    httpMock.expectOne(BASE).flush(CATALOGO);
    await estabilizar(fixture);
    return fixture;
  }

  async function generado(serie: object = { ...SERIE, series: [] }) {
    const fixture = await montar();
    escribir(fixture, '#reporte-desde', '2026-09-01');
    escribir(fixture, '#reporte-hasta', '2026-09-30');
    enviar(fixture);
    httpMock.expectOne(`${BASE}/OPERATIVO?desde=2026-09-01&hasta=2026-09-30`).flush(REPORTE);
    await estabilizar(fixture);
    responderSerie(serie);
    await estabilizar(fixture);
    return fixture;
  }

  /** La serie del grafico se pide despues del reporte, con su periodo; 30 dias van por dia. */
  function responderSerie(serie: object) {
    httpMock
      .expectOne(`${BASE}/OPERATIVO/serie?desde=2026-09-01&hasta=2026-09-30&agrupacion=DIA`)
      .flush(serie);
  }

  async function estabilizar(fixture: ComponentFixture<ReportesPage>): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function contenido(fixture: ComponentFixture<ReportesPage>): string {
    return ((fixture.nativeElement as HTMLElement).textContent ?? '').replace(/\s+/g, ' ');
  }

  function escribir(fixture: ComponentFixture<ReportesPage>, selector: string, valor: string) {
    const campo = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(selector)!;
    campo.value = valor;
    campo.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function enviar(fixture: ComponentFixture<ReportesPage>) {
    (fixture.nativeElement as HTMLElement)
      .querySelector('form')!
      .dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  }

  function boton(fixture: ComponentFixture<ReportesPage>, texto: string): HTMLButtonElement {
    const botones = (fixture.nativeElement as HTMLElement).querySelectorAll('button');
    return Array.from(botones).find((b) => b.textContent?.includes(texto))!;
  }
});
