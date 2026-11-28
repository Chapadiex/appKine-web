import { HttpRequest, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';

import { CalendarioSedePage } from './calendario-sede-page';
import { PoliticaDeSobreturnos } from '../../components/politica-de-sobreturnos/politica-de-sobreturnos';
import { PERMISO_CONSULTORIO_MANAGE } from '../../../../core/models/permisos';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { RUTA_PERMISOS_EFECTIVOS, rutaCalendarioSede } from '../../../../core/testing/rutas-api';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { provideApi } from '../../../../api/generated/provide-api';

const ORG = 1;
const SEDE = 3;
const CALENDARIO = rutaCalendarioSede(SEDE);

const FERIADOS = [
  { id: 9, fecha: '2026-09-10', nombre: 'Día del maestro', pais: 'AR', tipo: 'INAMOVIBLE' },
  { id: 10, fecha: '2026-12-25', nombre: 'Navidad', pais: 'AR', tipo: 'INAMOVIBLE' },
];

const POLITICA = {
  consultorioId: SEDE,
  pais: 'AR',
  cierraPorFeriado: true,
  existePersistida: true,
  feriados: FERIADOS,
  version: 4,
};

/**
 * Spec del calendario de la sede (M05, AKINE-02.04).
 *
 * <p>Cubre las dos cosas que se rompen sin dar error:
 *
 * <ol>
 *   <li>Que apagar el interruptor <b>diga que implica</b>. Un switch pelado deja al
 *       administrador creyendo que desactivo algo menor cuando en realidad abrio todos los
 *       feriados del calendario para todos los profesionales de la sede.</li>
 *   <li>Que la respuesta del `PUT` —que trae la lista de feriados VACIA porque no tiene
 *       ventana— <b>no pise</b> la lista que ya estaba. Si la pisara, la pantalla se quedaria
 *       sin feriados justo despues de tocar la politica que los rige, y eso se lee como "esta
 *       sede no tiene feriados".</li>
 * </ol>
 */
describe('CalendarioSedePage', () => {
  let httpMock: HttpTestingController;
  let tenantContext: TenantContextStore;
  let permisos: PermissionsStore;

  /** La query string con la que se abre la pantalla. Se lee al crear el componente. */
  let queryParams: Record<string, string> = {};

  beforeEach(async () => {
    queryParams = {};

    // La seccion de sobreturnos lee su propia politica: aca se prueba el calendario, sin ese pedido.
    TestBed.overrideComponent(CalendarioSedePage, {
      remove: { imports: [PoliticaDeSobreturnos] },
      add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
    });
    await TestBed.configureTestingModule({
      imports: [CalendarioSedePage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              get queryParamMap() {
                return convertToParamMap(queryParams);
              },
            },
          },
        },
      ],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    tenantContext = TestBed.inject(TenantContextStore);
    permisos = TestBed.inject(PermissionsStore);
  });

  // La seccion de sobreturnos (RQ-CAL-04) lee su propia politica al montarse; tiene su spec.
  afterEach(() => {
    httpMock
      .match((peticion) => peticion.url.endsWith('/agenda/politica'))
      .forEach((peticion) => peticion.flush({ consultorioId: 0, version: 0 }));
    httpMock.verify();
  });

  it('muestra la politica vigente y los feriados del periodo', async () => {
    const fixture = await montar();
    const contenido = texto(fixture);

    expect(contenido).toContain('Calendario nacional en uso:');
    expect(contenido).toContain('AR');
    expect(contenido).toContain('10 de septiembre de 2026');
    expect(contenido).toContain('Día del maestro');
    expect(contenido).toContain('Navidad');

    // El tipo se rotula: `INAMOVIBLE` es un valor del `CHECK` de la migracion, no una palabra
    // que un administrador tenga que leer en una tabla.
    expect(contenido).toContain('Inamovible');
    expect(contenido).not.toContain('INAMOVIBLE');

    // Con la politica de cerrar puesta, la consecuencia de apagarla NO se muestra todavia.
    expect(casilla(fixture).checked).toBe(true);
    expect(contenido).not.toContain('La sede pasa a atender los feriados');
  });

  /**
   * Venir desde la explicacion de un dia cerrado por feriado tiene que mostrar ESE feriado.
   *
   * <p>La ventana por defecto es un año hacia adelante: un dia ya pasado —que es lo que se mira
   * cuando alguien reconstruye por que una agenda quedo vacia— no cae adentro, y la pantalla se
   * abre sin el feriado del que hablaba el enlace.
   */
  it('un enlace con un día concreto consulta ese día y no el año por defecto', async () => {
    queryParams = { desde: '2026-09-10', hasta: '2026-09-11' };

    tenantContext.select({
      organizationId: ORG,
      organizationName: 'Belgrano',
      consultorioId: SEDE,
      consultorioName: 'Sede Centro',
    });

    permisos.cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: [] });

    const fixture = TestBed.createComponent(CalendarioSedePage);
    fixture.detectChanges();

    const consulta = httpMock.expectOne(
      (peticion: HttpRequest<unknown>) => peticion.method === 'GET' && peticion.url === CALENDARIO,
    );
    expect(consulta.request.params.get('desde')).toBe('2026-09-10');
    expect(consulta.request.params.get('hasta')).toBe('2026-09-11');

    consulta.flush({ ...POLITICA, feriados: [FERIADOS[0]] });
    await estabilizar(fixture);

    expect(texto(fixture)).toContain('Día del maestro');
  });

  it('apagar el interruptor dice que la sede pasa a atender los feriados', async () => {
    const fixture = await montar();

    marcar(fixture, false);

    // La consecuencia se dice ANTES de guardar: es lo unico que permite decidir con
    // conocimiento, y el cambio alcanza a todos los feriados y a todos los profesionales.
    const antes = texto(fixture);
    expect(antes).toContain('La sede pasa a atender los feriados');
    expect(antes).toContain('salvo que exista un');
    expect(antes).toContain('cierre explicito');
    expect(antes).toContain('también para los que ya pasaron');
    // Y ofrece la alternativa correcta para el caso frecuente: abrir UN feriado puntual.
    expect(antes).toContain('carga una apertura de sede para ese día');
    expect(antes).toContain('Hay un cambio sin guardar');

    // Nada salio a la red todavia: apagar la casilla no guarda.
    httpMock.expectNone((peticion: HttpRequest<unknown>) => peticion.method === 'PUT');

    enviar(fixture, '#form-politica');

    const guardado = httpMock.expectOne(
      (peticion: HttpRequest<unknown>) => peticion.method === 'PUT' && peticion.url === CALENDARIO,
    );
    // Solo el flag. Mandar `pais` de paso convertiria un cambio de politica en un cambio de
    // calendario nacional, porque el PUT tiene semantica de PATCH: lo omitido queda como estaba.
    expect(guardado.request.body).toEqual({ cierraPorFeriado: false });

    // La respuesta del PUT trae la lista VACIA porque el PUT no tiene ventana.
    guardado.flush({
      consultorioId: SEDE,
      pais: 'AR',
      cierraPorFeriado: false,
      existePersistida: true,
      feriados: [],
      version: 5,
    });
    await estabilizar(fixture);

    const despues = texto(fixture);
    const [aviso] = TestBed.inject(AvisosStore).avisos();
    expect(aviso?.titulo).toBe('La sede atiende los feriados');
    expect(aviso?.descripcion).toContain('salvo que cargues un cierre');
    // Vacia significa "no se pregunto", nunca "no hay feriados": la lista que ya estaba sigue.
    expect(despues).toContain('Día del maestro');
    expect(despues).toContain('son informativos');
    expect(despues).not.toContain('Hay un cambio sin guardar');
  });

  it('volver a encenderlo lo dice con las mismas palabras y sin rodeos', async () => {
    const fixture = await montar({ ...POLITICA, cierraPorFeriado: false });

    expect(casilla(fixture).checked).toBe(false);
    expect(texto(fixture)).toContain('La sede pasa a atender los feriados');

    marcar(fixture, true);
    enviar(fixture, '#form-politica');

    const guardado = httpMock.expectOne(
      (peticion: HttpRequest<unknown>) => peticion.method === 'PUT' && peticion.url === CALENDARIO,
    );
    expect(guardado.request.body).toEqual({ cierraPorFeriado: true });

    guardado.flush({ ...POLITICA, feriados: [], version: 5 });
    await estabilizar(fixture);

    expect(titulosDeAvisos()).toEqual(['La sede cierra los feriados']);
  });

  /**
   * Una sede sin fila propia no es una sede sin politica.
   *
   * <p>La lectura no crea la fila —un GET que escribe es una mutacion que nadie pidio—, asi que
   * `existePersistida: false` significa que nadie la edito nunca y lo que se ve es el default.
   */
  it('una sede que nunca edito su politica lo dice, y su default es cerrar', async () => {
    const fixture = await montar({
      consultorioId: SEDE,
      pais: 'AR',
      existePersistida: false,
      feriados: [],
      version: 0,
    });

    expect(texto(fixture)).toContain('Nadie edito nunca la politica de esta sede');
    // Sin `cierraPorFeriado` en la respuesta, la casilla queda marcada: lo conservador es cerrar.
    expect(casilla(fixture).checked).toBe(true);
    expect(texto(fixture)).toContain('No hay feriados del calendario nacional');
  });

  it('si el guardado falla lo dice y no cambia lo que muestra la lista', async () => {
    const fixture = await montar();

    marcar(fixture, false);
    enviar(fixture, '#form-politica');

    httpMock
      .expectOne((peticion: HttpRequest<unknown>) => peticion.method === 'PUT')
      .flush(
        { type: 'https://akine.app/problems/consultorio-inactive' },
        { status: 409, statusText: 'Conflict' },
      );
    await estabilizar(fixture);

    expect(texto(fixture)).toContain('La sede esta dada de baja');
    expect(texto(fixture)).toContain('Día del maestro');
  });

  it('una ventana invertida o mas larga que el tope no sale a la red', async () => {
    const fixture = await montar();

    escribir(fixture, '#calendario-hasta', '2020-01-01');
    enviar(fixture, '#form-ventana');
    httpMock.expectNone((peticion: HttpRequest<unknown>) => peticion.method === 'GET');
    expect(texto(fixture)).toContain('tiene que ser posterior al inicio');

    escribir(fixture, '#calendario-desde', '2026-01-01');
    escribir(fixture, '#calendario-hasta', '2030-01-01');
    enviar(fixture, '#form-ventana');
    httpMock.expectNone((peticion: HttpRequest<unknown>) => peticion.method === 'GET');
    expect(texto(fixture)).toContain('no puede superar los 366 días');

    // Una ventana valida si consulta, y con las fechas que se escribieron.
    escribir(fixture, '#calendario-hasta', '2026-06-01');
    enviar(fixture, '#form-ventana');
    const consulta = httpMock.expectOne(
      (peticion: HttpRequest<unknown>) => peticion.method === 'GET' && peticion.url === CALENDARIO,
    );
    expect(consulta.request.params.get('desde')).toBe('2026-01-01');
    expect(consulta.request.params.get('hasta')).toBe('2026-06-01');
    consulta.flush({ ...POLITICA, feriados: [] });
    await estabilizar(fixture);
  });

  it('un error de lectura se puede reintentar sin recargar la página', async () => {
    tenantContext.select({
      organizationId: ORG,
      organizationName: 'Belgrano',
      consultorioId: SEDE,
      consultorioName: 'Sede Centro',
    });

    permisos.cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: [] });

    const fixture = TestBed.createComponent(CalendarioSedePage);
    fixture.detectChanges();

    httpMock
      .expectOne((peticion: HttpRequest<unknown>) => peticion.url === CALENDARIO)
      .flush(
        {
          type: 'https://akine.app/problems/internal-error',
          detail: 'No se pudo leer el calendario de la sede',
        },
        { status: 500, statusText: 'X' },
      );
    await estabilizar(fixture);

    // Con cuerpo de Problem Details gana la prosa del backend, que nombra el hecho concreto.
    expect(texto(fixture)).toContain('No se pudo leer el calendario de la sede');

    abrir(fixture, 'Reintentar');
    httpMock
      .expectOne((peticion: HttpRequest<unknown>) => peticion.url === CALENDARIO)
      .flush(POLITICA);
    await estabilizar(fixture);

    // Sin `consultorio:manage` se puede mirar, pero no se ofrece guardar: seria un 403 seguro.
    expect(texto(fixture)).toContain('Día del maestro');
    expect(texto(fixture)).not.toContain('Guardar la politica');
  });

  it('sin sede elegida no consulta nada y ofrece elegir consultorio', async () => {
    tenantContext.select({ organizationId: ORG, organizationName: 'Belgrano' });

    const fixture = TestBed.createComponent(CalendarioSedePage);
    fixture.detectChanges();
    await estabilizar(fixture);

    httpMock.expectNone((peticion: HttpRequest<unknown>) => peticion.url === CALENDARIO);
    httpMock.match(RUTA_PERMISOS_EFECTIVOS).forEach((p) => p.flush({ permissions: [] }));

    const contenido = texto(fixture);
    expect(contenido).toContain('Todavía no elegiste un consultorio');
    expect(contenido).toContain('Tu sesión sigue abierta');
    expect(fixture.nativeElement.querySelector('a[href="/seleccionar-contexto"]')).not.toBeNull();
  });

  describe('horario general (A-8, RF-M03-003)', () => {
    const CON_HORARIO = {
      ...POLITICA,
      horarioGeneral: [{ diaSemana: 1, horaDesde: '09:00', horaHasta: '18:00' }],
    };

    it('guardar manda SOLO el horario, reemplazandolo, y no pisa los feriados', async () => {
      const fixture = await montar(CON_HORARIO);

      expect(texto(fixture)).toContain('Limita la agenda');
      expect(valor(fixture, '#calendario-horario-hasta-0')).toBe('18:00');

      escribir(fixture, '#calendario-horario-hasta-0', '24:00');
      expect(texto(fixture)).toContain('Hay cambios sin guardar en el horario');
      enviar(fixture, '#form-horario-general');

      const put = httpMock.expectOne(
        (peticion: HttpRequest<unknown>) =>
          peticion.method === 'PUT' && peticion.url === CALENDARIO,
      );
      // Ni `pais` ni `cierraPorFeriado`: omitidos quedan como estaban.
      expect(put.request.body).toEqual({
        horarioGeneral: [{ diaSemana: 1, horaDesde: '09:00', horaHasta: '24:00' }],
      });
      put.flush({
        ...POLITICA,
        feriados: [],
        horarioGeneral: [{ diaSemana: 1, horaDesde: '09:00', horaHasta: '24:00' }],
      });
      await estabilizar(fixture);

      expect(titulosDeAvisos()).toEqual(['Horario general guardado']);
      expect(texto(fixture)).not.toContain('Hay cambios sin guardar en el horario');
      expect(texto(fixture)).toContain('Navidad');
      // Sin impacto en la respuesta no hay aviso: en cero no se muestra nada.
      expect(
        (fixture.nativeElement as HTMLElement).querySelector(
          '[aria-label="Turnos fuera del horario"]',
        ),
      ).toBeNull();
    });

    it('si el horario nuevo deja turnos afuera lo dice, con la lista y sin cancelarlos', async () => {
      const fixture = await montar(CON_HORARIO);

      escribir(fixture, '#calendario-horario-hasta-0', '17:00');
      enviar(fixture, '#form-horario-general');

      httpMock
        .expectOne((peticion: HttpRequest<unknown>) => peticion.method === 'PUT')
        .flush({
          ...POLITICA,
          feriados: [],
          horarioGeneral: [{ diaSemana: 1, horaDesde: '09:00', horaHasta: '17:00' }],
          impactoDelHorario: {
            turnosAfectados: 3,
            primerTurnoAfectado: '2026-10-12T20:00:00Z',
            evaluadoHasta: '2027-01-10',
            turnos: [
              {
                turnoId: 71,
                membershipId: 5,
                inicio: '2026-10-12T20:00:00Z',
                fin: '2026-10-12T20:30:00Z',
              },
              {
                turnoId: 72,
                membershipId: 6,
                inicio: '2026-10-19T20:00:00Z',
                fin: '2026-10-19T20:30:00Z',
              },
            ],
          },
        });
      await estabilizar(fixture);

      const contenido = texto(fixture);
      expect(contenido).toContain('3 turnos quedan fuera del horario; revisalos en la agenda');
      expect(contenido).toContain('Se muestran los primeros 2 de 3');
      expect(
        fixture.nativeElement.querySelectorAll('ul[aria-label="Turnos fuera del horario"] li')
          .length,
      ).toBe(2);
      expect(fixture.nativeElement.querySelector('a[href="/agenda"]')).not.toBeNull();
    });

    it('si el horario nuevo deja franjas de profesionales afuera avisa y recorta con el mismo horario (0.162.0)', async () => {
      const fixture = await montar(CON_HORARIO);

      escribir(fixture, '#calendario-horario-hasta-0', '13:00');
      enviar(fixture, '#form-horario-general');

      httpMock
        .expectOne((peticion: HttpRequest<unknown>) => peticion.method === 'PUT')
        .flush(
          {
            type: 'https://akine.app/problems/franjas-de-profesionales-fuera-del-horario',
            detail: 'prosa del backend',
            franjasDeProfesionales: [
              {
                bloqueId: 12,
                membershipId: 7,
                profesionalNombre: 'Ana Sintetica',
                diaSemana: 1,
                horaDesde: '08:00',
                horaHasta: '14:00',
                resultantes: [{ horaDesde: '09:00', horaHasta: '13:00' }],
              },
            ],
          },
          { status: 409, statusText: 'Conflict' },
        );
      await estabilizar(fixture);

      const contenido = texto(fixture);
      expect(contenido).toContain('Una franja de profesionales queda fuera del horario nuevo.');
      expect(contenido).toContain('Ana Sintetica');
      expect(contenido).toContain('quedaría de 09:00 a 13:00');
      expect(contenido).not.toContain('No pudimos guardar el horario general');
      expect(
        fixture.nativeElement.querySelector('a[href="/horarios?membershipId=7"]'),
      ).not.toBeNull();

      botonConTexto(fixture, 'Recortarlas al nuevo horario').click();
      fixture.detectChanges();

      const put = httpMock.expectOne(
        (peticion: HttpRequest<unknown>) =>
          peticion.method === 'PUT' && peticion.url === CALENDARIO,
      );
      expect(put.request.body).toEqual({
        horarioGeneral: [{ diaSemana: 1, horaDesde: '09:00', horaHasta: '13:00' }],
        franjasFueraDelHorario: 'RECORTAR',
      });
      put.flush({
        ...POLITICA,
        feriados: [],
        horarioGeneral: [{ diaSemana: 1, horaDesde: '09:00', horaHasta: '13:00' }],
        franjasFueraDelHorario: [
          {
            bloqueId: 12,
            membershipId: 7,
            diaSemana: 1,
            horaDesde: '08:00',
            horaHasta: '14:00',
            resultantes: [{ horaDesde: '09:00', horaHasta: '13:00' }],
            accion: 'RECORTADA',
          },
        ],
      });
      await estabilizar(fixture);

      expect(titulosDeAvisos()).toEqual(['Horario general guardado']);
      expect(texto(fixture)).not.toContain('queda fuera del horario nuevo');
    });

    it('borrar manda una lista vacía, que no es lo mismo que omitir el campo', async () => {
      const fixture = await montar(CON_HORARIO);

      botonConTexto(fixture, 'Borrar el horario general').click();
      fixture.detectChanges();

      const put = httpMock.expectOne(
        (peticion: HttpRequest<unknown>) =>
          peticion.method === 'PUT' && peticion.url === CALENDARIO,
      );
      expect(put.request.body).toEqual({ horarioGeneral: [] });
      put.flush({ ...POLITICA, feriados: [], horarioGeneral: [] });
      await estabilizar(fixture);

      expect(titulosDeAvisos()).toEqual(['Horario general borrado']);
      expect(fixture.nativeElement.querySelector('#calendario-horario-desde-0')).toBeNull();
    });

    it('un 400 sobre una franja la marca junto a la fila', async () => {
      const fixture = await montar(CON_HORARIO);

      escribir(fixture, '#calendario-horario-desde-0', '08:00');
      enviar(fixture, '#form-horario-general');

      httpMock
        .expectOne((peticion: HttpRequest<unknown>) => peticion.method === 'PUT')
        .flush(
          {
            type: 'https://akine.app/problems/validation-error',
            detail: 'La solicitud contiene campos invalidos',
            errors: { 'horarioGeneral[0].horaDesde': 'La hora de apertura tiene que ser HH:mm' },
          },
          { status: 400, statusText: 'Bad Request' },
        );
      await estabilizar(fixture);

      expect(
        fixture.nativeElement.querySelector('#calendario-horario-error-0')?.textContent,
      ).toContain('La hora de apertura tiene que ser HH:mm');
      // El cartel no repite lo que ya se marca junto a la franja.
      expect(texto(fixture)).toContain('Revisá los campos marcados.');
      expect(texto(fixture).split('La hora de apertura tiene que ser HH:mm')).toHaveLength(2);
    });

    it('sin consultorio:manage se lee el horario pero no hay editor', async () => {
      const fixture = await montar(CON_HORARIO, []);

      expect(texto(fixture)).toContain('Lunes: 09:00 a 18:00');
      expect(fixture.nativeElement.querySelector('#form-horario-general')).toBeNull();
    });
  });

  it(
    'la pantalla no tiene violaciones de accesibilidad',
    async () => {
      const fixture = await montar({
        ...POLITICA,
        horarioGeneral: [{ diaSemana: 2, horaDesde: '09:00', horaHasta: '13:00' }],
      });
      await esperarSinViolaciones(fixture.nativeElement);
    },
    TIMEOUT_AXE,
  );

  async function montar(
    politica: Record<string, unknown> = POLITICA,
    permisosEfectivos: string[] = [PERMISO_CONSULTORIO_MANAGE],
  ): Promise<ComponentFixture<CalendarioSedePage>> {
    tenantContext.select({
      organizationId: ORG,
      organizationName: 'Belgrano',
      consultorioId: SEDE,
      consultorioName: 'Sede Centro',
    });

    permisos.cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: permisosEfectivos });

    const fixture = TestBed.createComponent(CalendarioSedePage);
    fixture.detectChanges();

    httpMock
      .expectOne(
        (peticion: HttpRequest<unknown>) =>
          peticion.method === 'GET' && peticion.url === CALENDARIO,
      )
      .flush(politica);
    await estabilizar(fixture);

    return fixture;
  }

  function casilla(fixture: ComponentFixture<CalendarioSedePage>): HTMLInputElement {
    const raiz = fixture.nativeElement as HTMLElement;
    const control = raiz.querySelector<HTMLInputElement>('#calendario-cierra');
    if (control === null) {
      throw new Error('No existe la casilla de la politica');
    }
    return control;
  }

  function marcar(fixture: ComponentFixture<CalendarioSedePage>, valor: boolean): void {
    const control = casilla(fixture);
    control.checked = valor;
    control.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }
});

async function estabilizar(fixture: ComponentFixture<CalendarioSedePage>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
}

function texto(fixture: { nativeElement: HTMLElement }): string {
  return fixture.nativeElement.textContent ?? '';
}

function abrir(fixture: { nativeElement: HTMLElement; detectChanges(): void }, etiqueta: string) {
  const boton = [...fixture.nativeElement.querySelectorAll('button')].find(
    (candidato) => (candidato.textContent ?? '').trim() === etiqueta,
  );
  if (boton === undefined) {
    throw new Error(`No existe el botón ${etiqueta}`);
  }
  boton.click();
  fixture.detectChanges();
}

function valor(fixture: { nativeElement: HTMLElement }, selector: string): string | undefined {
  return fixture.nativeElement.querySelector<HTMLInputElement>(selector)?.value;
}

function botonConTexto(
  fixture: { nativeElement: HTMLElement },
  etiqueta: string,
): HTMLButtonElement {
  const boton = Array.from(
    fixture.nativeElement.querySelectorAll<HTMLButtonElement>('button'),
  ).find((candidato) => candidato.textContent?.includes(etiqueta));
  if (boton === undefined) {
    throw new Error(`No existe el botón "${etiqueta}"`);
  }
  return boton;
}

function escribir(
  fixture: { nativeElement: HTMLElement; detectChanges(): void },
  selector: string,
  valor: string,
) {
  const campo = fixture.nativeElement.querySelector<HTMLInputElement>(selector);
  if (campo === null) {
    throw new Error(`No existe el campo ${selector}`);
  }
  campo.value = valor;
  campo.dispatchEvent(new Event('input'));
  // Las horas del horario general son `<select>`, que avisan con `change`.
  campo.dispatchEvent(new Event('change'));
  fixture.detectChanges();
}

function enviar(fixture: { nativeElement: HTMLElement; detectChanges(): void }, selector: string) {
  const formulario = fixture.nativeElement.querySelector<HTMLFormElement>(selector);
  // Falla cerrado. Con `?.` este helper se volvia un no-op silencioso ante un selector que
  // no casa, y TODOS los `expectNone` del spec pasaban sin que se enviara nada: el spec
  // quedaba verde afirmando que la pantalla no sale a la red.
  if (formulario === null) {
    throw new Error(`No existe el formulario ${selector}`);
  }
  formulario.dispatchEvent(new Event('submit'));
  fixture.detectChanges();
}

/** Titulos de los avisos globales publicados (UX-12): el shell los dibuja, el spec mira el store. */
function titulosDeAvisos(): string[] {
  return TestBed.inject(AvisosStore)
    .avisos()
    .map((aviso) => aviso.titulo);
}
