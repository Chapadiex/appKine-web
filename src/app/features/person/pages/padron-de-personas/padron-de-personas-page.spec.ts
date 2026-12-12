import { AvisosStore } from '../../../../core/services/avisos.store';
import { HttpRequest, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { PERMISO_PACIENTE_MANAGE } from '../../../../core/models/permisos';
import { PadronDePersonasPage } from './padron-de-personas-page';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { RUTA_PERMISOS_EFECTIVOS } from '../../../../core/testing/rutas-api';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { ContratacionStore } from '../../../../core/services/contratacion.store';
import { ContratacionResponse } from '../../../../api/generated/model/contratacion-response';
import { WritableSignal, signal } from '@angular/core';
import { PerfilPropioStore } from '../../../../core/services/perfil-propio.store';
import { MyProfileResponse } from '../../../../api/generated/model/my-profile-response';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { provideApi } from '../../../../api/generated/provide-api';

const PERSONAS = '/api/v1/personas';

/** Una persona sin perfil clinico. Es una ficha completa y correcta, no una a medio cargar. */
const SIN_PERFIL = {
  id: 10,
  tipoDocumento: 'DNI',
  numeroDocumento: '30111222',
  apellido: 'Perez',
  nombre: 'Ana Maria',
  telefono: '1155550000',
  esPaciente: false,
  estado: 'ACTIVO',
  version: 0,
};

/** La misma persona, ya con perfil clinico activo. */
const PACIENTE = {
  id: 11,
  tipoDocumento: 'DNI',
  numeroDocumento: '30333444',
  apellido: 'Gomez',
  nombre: 'Luis',
  esPaciente: true,
  perfilPacienteId: 7,
  estado: 'ACTIVO',
  version: 2,
};

/** Sin documento. Es un estado legitimo, no un dato faltante. */
const SIN_DOCUMENTO = {
  id: 12,
  apellido: 'Ruiz',
  nombre: 'Tomas',
  esPaciente: false,
  estado: 'ACTIVO',
  version: 0,
};

const PAGINA = {
  content: [SIN_PERFIL, PACIENTE, SIN_DOCUMENTO],
  page: 0,
  size: 10,
  totalElements: 3,
  totalPages: 1,
};

/**
 * Spec del padron de personas (M07, AKINE-03.01).
 *
 * <p>Cubre lo que el criterio de aceptacion exige y nada mas. Los casos elegidos tienen algo en
 * comun: <b>cuando estan mal, el sintoma no es un error visible</b>.
 *
 * <ol>
 *   <li>El alta no puede crear un paciente. Si algun dia el cuerpo llevara un `esPaciente`, el
 *       backend respondería `201` igual y nadie se enteraria hasta que un cliente de pilates
 *       apareciera en un listado clinico.</li>
 *   <li>El 409 de posible duplicado tiene que <b>mostrar las fichas</b> y ofrecer confirmar. Si se
 *       tratara como un conflicto generico, el operador con dos homonimos queda trabado sin
 *       entender por que.</li>
 *   <li>El 409 de documento repetido <b>no</b> puede ofrecer confirmar. Si lo ofreciera, el
 *       operador lo confirmaria y recibiria el mismo error otra vez, sin salida.</li>
 *   <li>La confirmacion tiene que viajar como `confirmaPosibleDuplicado`. Sin ella el reenvio
 *       vuelve a chocar y el alta es imposible.</li>
 *   <li>Una persona sin documento se muestra como tal. Una celda vacia invita a "completarla"
 *       inventando un numero, que es lo que contamina el padron.</li>
 * </ol>
 */
describe('PadronDePersonasPage', () => {
  let httpMock: HttpTestingController;
  let tenantContext: TenantContextStore;
  let permisos: PermissionsStore;
  /** Rol del contexto y si ya se sabe; por defecto, quien mira no atiende. */
  let perfil: WritableSignal<MyProfileResponse | null>;
  let perfilResuelto: WritableSignal<boolean>;

  beforeEach(async () => {
    perfil = signal<MyProfileResponse | null>(null);
    perfilResuelto = signal(true);
    await TestBed.configureTestingModule({
      imports: [PadronDePersonasPage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
        {
          provide: PerfilPropioStore,
          useValue: { perfil, resuelto: perfilResuelto, asegurarCargado: () => undefined },
        },
      ],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    tenantContext = TestBed.inject(TenantContextStore);
    permisos = TestBed.inject(PermissionsStore);
  });

  afterEach(() => {
    // Los conteos del filtro de historia acompañan a cada carga; no son lo que se prueba.
    httpMock
      .match(esConteo())
      .forEach((r) => r.flush({ content: [], page: 0, size: 1, totalElements: 0, totalPages: 0 }));
    // El alta pide las obras sociales al abrirse (bloque abierto por defecto, 05/12/2026).
    httpMock.match((r) => r.url.endsWith('/financiadores')).forEach((r) => r.flush([]));
    httpMock.verify();
  });

  it('distingue una persona de un paciente, y no llama "pendiente" a la que no lo es', async () => {
    const fixture = await montar();
    const filas = fixture.nativeElement.querySelectorAll('tbody tr');
    const texto = (fixture.nativeElement as HTMLElement).textContent ?? '';

    expect(filas.length).toBe(3);
    // La columna Situación junta perfil e historia en una sola marca (05/12/2026).
    expect((filas[0] as HTMLElement).textContent).toContain('No es paciente');
    expect((filas[1] as HTMLElement).textContent).toContain('Paciente · sin HC');

    // "Pendiente" empujaria al operador a activarle un perfil clinico para "terminar" la ficha.
    expect(texto).not.toContain('Pendiente');

    // Y la nota de arriba explica la distincion una sola vez, en vez de repetirla por fila.
    expect(texto).toContain('Persona y paciente no son lo mismo');
    expect(texto).toContain('no crea historia clínica');
  });

  it('muestra "Sin documento" y no una celda vacía', async () => {
    const fixture = await montar();
    const filas = fixture.nativeElement.querySelectorAll('tbody tr');

    expect((filas[2] as HTMLElement).textContent).toContain('Sin documento');
  });

  it('con el plan en su tope de pacientes no deja dar de alta y dice por qué', async () => {
    const fixture = await montar();
    // El tope sale de la contratación del centro; el store se lee de la sesión real en la app.
    (
      TestBed.inject(ContratacionStore) as unknown as {
        actual: WritableSignal<ContratacionResponse | null>;
      }
    ).actual.set({ maxPacientes: 20 });

    abrir(fixture, 'Dar de alta una persona');
    const conteo = httpMock.expectOne(
      (p) => p.method === 'GET' && p.url === PERSONAS && p.params.get('perfil') === 'CON_PERFIL',
    );
    expect(conteo.request.params.get('size')).toBe('1');
    conteo.flush({ ...PAGINA, content: [], totalElements: 20 });
    fixture.detectChanges();

    const panel = fixture.nativeElement as HTMLElement;
    expect(panel.textContent).toContain('El plan llegó al tope de pacientes');
    expect(panel.textContent).toContain('Tiene 20 pacientes activos y el plan admite 20');
    const guardar = panel.querySelector<HTMLButtonElement>(
      'form.formulario-persona button[type="submit"]',
    );
    expect(guardar?.disabled).toBe(true);

    // Ni enviando el formulario a mano sale el alta.
    escribir(fixture, '#alta-persona-apellido', 'Suarez');
    escribir(fixture, '#alta-persona-nombre', 'Carla');
    enviar(fixture);
    httpMock.expectNone(esAlta());
  });

  it('el alta crea la persona y le activa el perfil de paciente en otro pedido', async () => {
    const fixture = await montar();

    abrir(fixture, 'Dar de alta una persona');
    escribir(fixture, '#alta-persona-apellido', 'Suarez');
    escribir(fixture, '#alta-persona-nombre', 'Carla');
    enviar(fixture);

    const alta = httpMock.expectOne(esAlta());
    const cuerpo = alta.request.body as Record<string, unknown>;

    expect(cuerpo['apellido']).toBe('Suarez');
    expect(cuerpo['nombre']).toBe('Carla');
    // RF-M07-010 en un assert: el cuerpo no tiene ninguna forma de pedir un perfil clinico, y no
    // la tiene porque el contrato tampoco la ofrece.
    expect(cuerpo['esPaciente']).toBeUndefined();
    expect(cuerpo['activarPerfil']).toBeUndefined();
    expect(cuerpo['perfilPaciente']).toBeUndefined();
    // Sin documento no viaja ni el tipo ni el numero: el par es indivisible.
    expect(cuerpo['tipoDocumento']).toBeUndefined();
    expect(cuerpo['numeroDocumento']).toBeUndefined();

    alta.flush({ ...SIN_PERFIL, id: 20, apellido: 'Suarez', nombre: 'Carla' });
    // Todo alta queda como paciente (05/12/2026): la activacion es su propio pedido.
    httpMock
      .expectOne(
        (candidata) =>
          candidata.method === 'POST' && candidata.url === `${PERSONAS}/20/perfil-paciente`,
      )
      .flush({ ...SIN_PERFIL, id: 20, apellido: 'Suarez', nombre: 'Carla', esPaciente: true });
    httpMock.expectOne(esListado()).flush(PAGINA);
    await fixture.whenStable();
    fixture.detectChanges();

    const [aviso] = TestBed.inject(AvisosStore).avisos();
    expect(aviso?.titulo).toBe('Paciente registrado');
    expect(aviso?.descripcion).toContain('ya es paciente');
    expect((fixture.nativeElement as HTMLElement).querySelector('app-panel-lateral')).toBeNull();
  });

  it('un correo o una fecha imposibles no salen al backend y dicen qué corregir', async () => {
    const fixture = await montar();

    abrir(fixture, 'Dar de alta una persona');
    escribir(fixture, '#alta-persona-apellido', 'Suarez');
    escribir(fixture, '#alta-persona-nombre', 'Carla');
    escribir(fixture, '#alta-persona-email', 'sin-arroba');
    escribir(fixture, '#alta-persona-fecha-nacimiento', '0052-12-15');
    enviar(fixture);

    httpMock.expectNone(esAlta());
    const texto = (fixture.nativeElement as HTMLElement).textContent;
    expect(texto).toContain('El correo no tiene un formato válido.');
    expect(texto).toContain('Revisá la fecha');

    escribir(fixture, '#alta-persona-email', 'carla@ejemplo.test');
    escribir(fixture, '#alta-persona-fecha-nacimiento', '1985-03-14');
    enviar(fixture);

    const alta = httpMock.expectOne(esAlta());
    expect(alta.request.body).toMatchObject({
      email: 'carla@ejemplo.test',
      fechaNacimiento: '1985-03-14',
    });
    alta.flush({ ...SIN_PERFIL, id: 20, apellido: 'Suarez', nombre: 'Carla' });
    activacionDelAlta(20);
    httpMock.expectOne(esListado()).flush(PAGINA);
    await fixture.whenStable();
  });

  it('el 409 de posible duplicado muestra las fichas y ofrece confirmar', async () => {
    const fixture = await montar();

    abrir(fixture, 'Dar de alta una persona');
    escribir(fixture, '#alta-persona-apellido', 'Perez');
    escribir(fixture, '#alta-persona-nombre', 'Ana Maria');
    enviar(fixture);

    httpMock.expectOne(esAlta()).flush(
      {
        type: 'https://akine.app/problems/persona-posible-duplicado',
        title: 'Posible duplicado',
        status: 409,
        detail: 'El alta coincide con personas ya registradas.',
        candidatos: [10],
      },
      { status: 409, statusText: 'Conflict' },
    );
    await fixture.whenStable();
    fixture.detectChanges();

    // Las fichas candidatas se resuelven de a una: un "coincide con la persona #10" seria pedirle
    // al operador que memorice numeros.
    httpMock.expectOne(`${PERSONAS}/10`).flush(SIN_PERFIL);
    await fixture.whenStable();
    fixture.detectChanges();

    const texto = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(texto).toContain('Ya hay personas parecidas registradas');
    expect(texto).toContain('Perez, Ana Maria');
    expect(texto).toContain('DNI 30111222');
    expect(botonPorTexto(fixture, 'Es otra persona: darla de alta igual')).not.toBeNull();

    // Volver a revisar saca las fichas y deja el formulario como estaba.
    abrir(fixture, 'Volver a revisar los datos');
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain(
      'Ya hay personas parecidas registradas',
    );
  });

  it('confirmar el duplicado reenvia el alta con confirmaPosibleDuplicado', async () => {
    const fixture = await montar();

    abrir(fixture, 'Dar de alta una persona');
    escribir(fixture, '#alta-persona-apellido', 'Perez');
    escribir(fixture, '#alta-persona-nombre', 'Ana Maria');
    enviar(fixture);

    httpMock.expectOne(esAlta()).flush(
      {
        type: 'https://akine.app/problems/persona-posible-duplicado',
        status: 409,
        detail: 'Coincide.',
        candidatos: [10],
      },
      { status: 409, statusText: 'Conflict' },
    );
    await fixture.whenStable();
    fixture.detectChanges();
    httpMock.expectOne(`${PERSONAS}/10`).flush(SIN_PERFIL);
    await fixture.whenStable();
    fixture.detectChanges();

    botonPorTexto(fixture, 'Es otra persona: darla de alta igual')?.click();
    fixture.detectChanges();

    const reenvio = httpMock.expectOne(esAlta());
    // Sin esta bandera el reenvio vuelve a chocar contra la misma advertencia y el alta se
    // vuelve imposible: es la traduccion por interfaz de "ya hice la busqueda previa".
    expect((reenvio.request.body as Record<string, unknown>)['confirmaPosibleDuplicado']).toBe(
      true,
    );

    reenvio.flush({ ...SIN_PERFIL, id: 21 });
    activacionDelAlta(21);
    httpMock.expectOne(esListado()).flush(PAGINA);
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('el 409 de documento repetido NO ofrece confirmar: es un invariante duro', async () => {
    const fixture = await montar();

    abrir(fixture, 'Dar de alta una persona');
    escribir(fixture, '#alta-persona-apellido', 'Perez');
    escribir(fixture, '#alta-persona-nombre', 'Otra');
    escribir(fixture, '#alta-persona-numero-documento', '30111222');
    elegir(fixture, '#alta-persona-tipo-documento', 'DNI');
    enviar(fixture);

    httpMock.expectOne(esAlta()).flush(
      {
        type: 'https://akine.app/problems/persona-documento-taken',
        status: 409,
        detail: 'Ya existe una persona vigente con ese documento.',
        personaExistenteId: 10,
      },
      { status: 409, statusText: 'Conflict' },
    );
    await fixture.whenStable();
    fixture.detectChanges();

    httpMock.expectOne(`${PERSONAS}/10`).flush(SIN_PERFIL);
    await fixture.whenStable();
    fixture.detectChanges();

    const texto = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(texto).toContain('Este documento ya está registrado');
    expect(texto).toContain('Perez, Ana Maria');

    // Ofrecerlo seria un callejon: el operador confirmaria y recibiria el mismo error otra vez.
    expect(botonPorTexto(fixture, 'Es otra persona: darla de alta igual')).toBeNull();
  });

  it('un número sin tipo de documento no sale al backend y pide el tipo', async () => {
    // Antes el tipo se omitia, el numero viajaba solo y el backend lo informaba como "documento
    // ya registrado": el operador buscaba en el padron una ficha que no existia.
    const fixture = await montar();

    abrir(fixture, 'Dar de alta una persona');
    escribir(fixture, '#alta-persona-apellido', 'Perez');
    escribir(fixture, '#alta-persona-nombre', 'Ana');
    // El tipo arranca en DNI: para este caso hay que elegir "Sin documento" a mano.
    elegir(fixture, '#alta-persona-tipo-documento', '');
    escribir(fixture, '#alta-persona-numero-documento', '30111222');
    enviar(fixture);

    httpMock.expectNone(esAlta());
    const texto = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(texto).toContain('Elegí el tipo del documento que cargaste.');
    expect(texto).not.toContain('Este documento ya está registrado');
  });

  it('los filtros recargan con su parametro y vuelven a la primera página', async () => {
    const fixture = await montar();

    // Un solo selector para el mostrador; el backend recibe perfil y actividad por separado.
    elegir(fixture, '#padron-filtro-tipo', 'AMBAS');
    const filtrada = httpMock.expectOne(
      (peticion: HttpRequest<unknown>) =>
        esListado()(peticion) && peticion.params.get('perfil') === 'CON_PERFIL',
    );
    expect(filtrada.request.params.get('actividad')).toBe('CON_ACTIVIDAD');
    // El estado sigue en su defecto: los dos filtros son independientes.
    expect(filtrada.request.params.get('estado')).toBe('ACTIVO');
    expect(filtrada.request.params.get('page')).toBe('0');
    filtrada.flush({ ...PAGINA, content: [PACIENTE], totalElements: 1 });
    await fixture.whenStable();
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Gomez, Luis');

    // El orden de columna se pide al servidor (DP-45) y conserva los filtros.
    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('th[appOrdenable] button')!
      .click();
    const ordenada = httpMock.expectOne(esListado());
    expect(decodeURIComponent(ordenada.request.params.get('sort')!)).toBe('apellido,asc');
    expect(ordenada.request.params.get('perfil')).toBe('CON_PERFIL');
    expect(ordenada.request.params.get('actividad')).toBe('CON_ACTIVIDAD');
    ordenada.flush({ ...PAGINA, content: [PACIENTE], totalElements: 1 });
  });

  it('los filtros rápidos piden pacientes o historia clínica y vuelven a la primera página', async () => {
    const fixture = await montar();

    abrir(fixture, 'Pacientes');
    const pacientes = httpMock.expectOne(esListado());
    expect(pacientes.request.params.get('perfil')).toBe('CON_PERFIL');
    expect(pacientes.request.params.has('historia')).toBe(false);
    expect(pacientes.request.params.get('page')).toBe('0');
    pacientes.flush({ ...PAGINA, content: [PACIENTE], totalElements: 1 });
    await fixture.whenStable();
    fixture.detectChanges();

    // "Con HC" mira la historia y deja de filtrar por perfil.
    abrir(fixture, 'Con HC');
    const conHistoria = httpMock.expectOne(esListado());
    expect(conHistoria.request.params.get('historia')).toBe('CON_HISTORIA');
    expect(conHistoria.request.params.get('perfil')).not.toBe('CON_PERFIL');
    conHistoria.flush({ ...PAGINA, content: [], totalElements: 0 });
    await fixture.whenStable();
    fixture.detectChanges();

    // El estado del embudo también recarga desde la primera página.
    elegir(fixture, '#padron-filtro-estado', 'INACTIVO');
    const inactivas = httpMock.expectOne(esListado());
    expect(inactivas.request.params.get('estado')).toBe('INACTIVO');
    inactivas.flush({ ...PAGINA, content: [], totalElements: 0 });
  });

  it('elegir la obra social en el alta trae sus planes y elige el único; cancelar cierra', async () => {
    const fixture = await montar();
    abrir(fixture, 'Dar de alta una persona');
    httpMock
      .expectOne((r) => r.method === 'GET' && r.url === '/api/v1/financiadores')
      .flush([{ id: 41, nombre: 'Obra Social Demo Salud' }]);
    fixture.detectChanges();

    elegir(fixture, '#alta-persona-financiador', '41');
    httpMock
      .expectOne((r) => r.method === 'GET' && r.url === '/api/v1/financiadores/41/planes')
      .flush([{ id: 70, nombre: 'Plan 210' }]);
    fixture.detectChanges();

    const plan = (fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>(
      '#alta-persona-plan',
    );
    expect(plan?.value).toBe('70');
    expect(plan?.getAttribute('aria-invalid')).toBeNull();

    abrir(fixture, 'Cancelar');
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('#alta-persona-financiador'),
    ).toBeNull();
  });

  it('la búsqueda manda el texto tal como se tipeo: normalizar es del backend', async () => {
    const fixture = await montar();

    escribirYCambiar(fixture, '#padron-busqueda', '30.111.222');
    const buscada = httpMock.expectOne(
      (peticion: HttpRequest<unknown>) =>
        esListado()(peticion) && peticion.params.get('q') === '30.111.222',
    );
    // La pantalla NO saca los puntos: las claves normalizadas las calcula el backend, y hacerlo
    // tambien aca daria dos normalizaciones que se despegan la primera vez que una cambie.
    buscada.flush({ ...PAGINA, content: [SIN_PERFIL], totalElements: 1 });
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('el buscador avisa que acepta número de afiliado y lo manda en el mismo parametro q', async () => {
    const fixture = await montar();
    const pantalla = fixture.nativeElement as HTMLElement;

    // El campo es el de siempre: no hay un parametro nuevo para el afiliado.
    const etiqueta = pantalla.querySelector('label[for="padron-busqueda"]');
    expect(etiqueta?.textContent).toContain('número de afiliado');
    expect(pantalla.querySelector('#padron-busqueda')?.getAttribute('aria-describedby')).toBe(
      'padron-busqueda-ayuda',
    );
    expect(pantalla.textContent).toContain('número de afiliado; no hace falta escribir puntos');

    escribirYCambiar(fixture, '#padron-busqueda', 'OSDE123456');
    const buscada = httpMock.expectOne(
      (peticion: HttpRequest<unknown>) =>
        esListado()(peticion) && peticion.params.get('q') === 'OSDE123456',
    );
    expect(buscada.request.params.keys()).not.toContain('afiliado');
    buscada.flush({ ...PAGINA, content: [SIN_PERFIL], totalElements: 1 });
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('la edicion manda expectedVersion para no pisar el cambio ajeno', async () => {
    const fixture = await montar();

    abrir(fixture, 'Editar');
    // Refactor UX/UI del 28/10/2026: el formulario se abre en un panel lateral, fuera de la tabla,
    // y la fila queda marcada.
    const raiz = fixture.nativeElement as HTMLElement;
    const campo = raiz.querySelector('#edicion-apellido-10')!;
    expect(campo.closest('dialog.panel-lateral')).not.toBeNull();
    expect(campo.closest('table')).toBeNull();
    expect(raiz.querySelector('tr.fila--seleccionada')?.textContent).toContain('Perez, Ana Maria');
    escribir(fixture, '#edicion-apellido-10', 'Perez Gomez');
    enviar(fixture);

    const edicion = httpMock.expectOne(
      (peticion: HttpRequest<unknown>) =>
        peticion.method === 'PATCH' && peticion.url === `${PERSONAS}/10`,
    );
    const cuerpo = edicion.request.body as Record<string, unknown>;
    expect(cuerpo['apellido']).toBe('Perez Gomez');
    // Sin la version, el backend no puede detectar la edicion concurrente y el ultimo en guardar
    // pisa al anterior en silencio.
    expect(cuerpo['expectedVersion']).toBe(0);

    edicion.flush({ ...SIN_PERFIL, apellido: 'Perez Gomez', version: 1 });
    httpMock.expectOne(esListado()).flush(PAGINA);
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('la edicion de un paciente cambia afiliado y fechas de su cobertura, sin fin antes del inicio', async () => {
    const fixture = await montar();
    (fixture.componentInstance as unknown as { abrirEdicion(p: unknown): void }).abrirEdicion(
      PACIENTE,
    );
    fixture.detectChanges();
    httpMock
      .expectOne((r) => r.method === 'GET' && r.url === `${PERSONAS}/11/coberturas`)
      .flush([
        {
          id: 5,
          financiadorNombre: 'OSDE',
          planNombre: '310',
          numeroAfiliado: '111',
          vigenciaDesde: '2026-08-15',
          principal: true,
          version: 3,
        },
      ]);
    await fixture.whenStable();
    fixture.detectChanges();

    escribir(fixture, '#edicion-cobertura-hasta', '2026-01-01');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'No puede ser anterior a "Vigente desde"',
    );
    enviar(fixture);
    httpMock.expectNone((r) => r.method === 'PATCH');

    escribir(fixture, '#edicion-cobertura-hasta', '2026-12-31');
    escribir(fixture, '#edicion-cobertura-afiliado', '222');
    enviar(fixture);
    httpMock
      .expectOne((r) => r.method === 'PATCH' && r.url === `${PERSONAS}/11`)
      .flush({ ...PACIENTE, version: 3 });
    const cobertura = httpMock.expectOne((r) => r.url === `${PERSONAS}/11/coberturas/5`);
    expect(cobertura.request.body).toEqual({
      expectedVersion: 3,
      numeroAfiliado: '222',
      vigenciaDesde: '2026-08-15',
      vigenciaHasta: '2026-12-31',
    });
    cobertura.flush({});
    httpMock.match(esListado()).forEach((r) => r.flush(PAGINA));
    await fixture.whenStable();
  });

  it('sin contexto de trabajo ofrece elegirlo, no reintentar', async () => {
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: 3,
      consultorioName: 'Sede Centro',
    });
    permisos.cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: [] });

    const fixture = TestBed.createComponent(PadronDePersonasPage);
    fixture.detectChanges();

    httpMock.expectOne(esListado()).flush(
      {
        type: 'https://akine.app/problems/missing-tenant-context',
        status: 403,
        detail: 'Falta contexto.',
      },
      { status: 403, statusText: 'Forbidden' },
    );
    await fixture.whenStable();
    fixture.detectChanges();

    const texto = (fixture.nativeElement as HTMLElement).textContent ?? '';
    // Reintentar no arregla nada acá: lo que falta es elegir contexto. Y la sesion sigue abierta,
    // asi que el mensaje no puede sonar a que se venció.
    expect(texto).toContain('sesión sigue abierta');
    expect(texto).toContain('Elegir contexto de trabajo');
    expect(botonPorTexto(fixture, 'Reintentar')).toBeNull();
  });

  it('un padron vacío no es un error, y lo dice como tal', async () => {
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: 3,
      consultorioName: 'Sede Centro',
    });
    permisos.cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: [PERMISO_PACIENTE_MANAGE] });

    const fixture = TestBed.createComponent(PadronDePersonasPage);
    fixture.detectChanges();
    httpMock
      .expectOne(esListado())
      .flush({ content: [], page: 0, size: 10, totalElements: 0, totalPages: 0 });
    await fixture.whenStable();
    fixture.detectChanges();

    const raiz = fixture.nativeElement as HTMLElement;
    const vacio = raiz.querySelector('app-estado-vacio');
    // Sin busqueda ni filtros es "todavia no hay": invita al alta, no a limpiar.
    expect(vacio?.textContent).toContain('Todavía no hay personas en el padrón');
    expect(vacio?.textContent).toContain('Dar de alta la primera persona');
    expect(raiz.querySelector('table')).toBeNull();
    expect(raiz.textContent).not.toContain('No pudimos completar');
  });

  it('una búsqueda sin coincidencias ofrece limpiar los filtros, y limpiar vuelve al padrón', async () => {
    const fixture = await montar();

    escribirYCambiar(fixture, '#padron-busqueda', 'Nadie');
    httpMock
      .expectOne(
        (peticion: HttpRequest<unknown>) =>
          esListado()(peticion) && peticion.params.get('q') === 'Nadie',
      )
      .flush({ content: [], page: 0, size: 10, totalElements: 0, totalPages: 0 });
    await fixture.whenStable();
    fixture.detectChanges();

    const raiz = fixture.nativeElement as HTMLElement;
    const vacio = raiz.querySelector('app-estado-vacio');
    expect(vacio?.textContent).toContain('No hay personas que coincidan con la búsqueda');
    expect(raiz.querySelector('.filtros-barra__resultados')?.textContent?.trim()).toBe(
      '0 personas',
    );

    (vacio?.querySelector('button') as HTMLButtonElement).click();
    fixture.detectChanges();
    const limpia = httpMock.expectOne(esListado());
    expect(limpia.request.params.get('q')).toBeNull();
    expect(limpia.request.params.get('page')).toBe('0');
    limpia.flush(PAGINA);
  });

  it('búsqueda, filtros, resultados, tabla y pie van en la misma tarjeta (UX-14)', async () => {
    const fixture = await montar();
    const raiz = fixture.nativeElement as HTMLElement;

    const tarjeta = raiz.querySelector('section.tarjeta[aria-label="Padrón de personas"]');
    expect(tarjeta?.querySelector('app-filtros #padron-busqueda')).not.toBeNull();
    expect(tarjeta?.querySelector('.filtros-barra__resultados')?.textContent?.trim()).toBe(
      '3 personas',
    );
    expect(tarjeta?.querySelector('table.tabla')).not.toBeNull();
    expect(tarjeta?.querySelector('app-paginacion')?.textContent).toContain('Mostrando 1–3 de 3');
    // Sin titulo que repita el de la pantalla ni contador suelto arriba de la tabla.
    expect(tarjeta?.querySelector('h2')).toBeNull();
    expect(raiz.querySelector('caption')).toBeNull();
  });

  it('pide 10 por página y el pie cambia las filas por página volviendo a la primera', async () => {
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: 3,
      consultorioName: 'Sede Centro',
    });
    permisos.cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: [PERMISO_PACIENTE_MANAGE] });
    const fixture = TestBed.createComponent(PadronDePersonasPage);
    fixture.detectChanges();
    const primera = httpMock.expectOne(esListado());
    expect(primera.request.params.get('size')).toBe('10');
    primera.flush({ ...PAGINA, size: 10, totalElements: 47, totalPages: 5 });
    await fixture.whenStable();
    fixture.detectChanges();

    const raiz = fixture.nativeElement as HTMLElement;
    expect(raiz.querySelector('app-paginacion')?.textContent).toContain('Mostrando 1–10 de 47');

    botonPorTexto(fixture, 'Página siguiente')?.click();
    fixture.detectChanges();
    const segunda = httpMock.expectOne(esListado());
    expect(segunda.request.params.get('page')).toBe('1');
    segunda.flush({ ...PAGINA, page: 1, size: 10, totalElements: 47, totalPages: 5 });
    await fixture.whenStable();
    fixture.detectChanges();

    elegir(fixture, '.paginacion-pie__por-pagina select', '25');
    const conMas = httpMock.expectOne(esListado());
    expect(conMas.request.params.get('size')).toBe('25');
    expect(conMas.request.params.get('page')).toBe('0');
    conMas.flush({ ...PAGINA, size: 25, totalElements: 47, totalPages: 2 });
  });

  it('una persona dada de baja no ofrece acciones, y su ficha se sigue viendo', async () => {
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: 3,
      consultorioName: 'Sede Centro',
    });
    permisos.cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: [PERMISO_PACIENTE_MANAGE] });

    const fixture = TestBed.createComponent(PadronDePersonasPage);
    fixture.detectChanges();
    httpMock.expectOne(esListado()).flush({
      ...PAGINA,
      content: [{ ...SIN_PERFIL, estado: 'INACTIVO' }],
      totalElements: 1,
    });
    await fixture.whenStable();
    fixture.detectChanges();

    // RN-M07-004: el historico sigue resolviendo. Lo que no admite son cambios.
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Perez, Ana Maria');
    expect(botonPorTexto(fixture, 'Editar')).toBeNull();
    expect(botonPorTexto(fixture, 'Activar perfil de paciente')).toBeNull();
    // La ficha 360 SI se ofrece sobre una dada de baja: es donde se consulta su historico.
    expect(enlaceAFicha(fixture)).not.toBeNull();
  });

  it('cada fila enlaza a su ficha 360, que es la entrada a todo lo demas de F3', async () => {
    const fixture = await montar();

    // Sin este enlace, las cuatro pantallas que cuelgan de la ficha —documentos, coberturas,
    // ordenes y cuenta corriente— solo son alcanzables tipeando la URL a mano.
    const enlace = enlaceAFicha(fixture);
    expect(enlace).not.toBeNull();
    expect(enlace?.getAttribute('href')).toBe(`/pacientes/${SIN_PERFIL.id}`);
  });

  it('activar el perfil avisa que no crea historia clínica', async () => {
    const fixture = await montar();

    botonPorTexto(fixture, 'Activar perfil de paciente')?.click();
    fixture.detectChanges();

    const texto = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(texto).toContain('NO le crea historia clínica');
    // Y avisa que repetir la accion no rompe nada: del lado del servidor es idempotente.
    expect(texto).toContain('Si ya tenía perfil, la acción no cambia nada');
  });

  it('activa el perfil con el motivo vacío, porque el panel lo declara opcional', async () => {
    const fixture = await montar();

    abrir(fixture, 'Activar perfil de paciente');
    enviar(fixture);

    // El motivo es opcional en el contrato y la pantalla lo rotula asi. Si el envio no sale,
    // el operador queda mirando un panel que no hace nada y RF-M07-008 no se puede ejecutar.
    const peticion = httpMock.expectOne(
      (candidata: HttpRequest<unknown>) =>
        candidata.method === 'POST' && candidata.url === `${PERSONAS}/10/perfil-paciente`,
    );
    expect((peticion.request.body as { motivo?: string }).motivo).toBeUndefined();

    peticion.flush({ ...SIN_PERFIL, esPaciente: true, perfilPacienteId: 9 });
    await fixture.whenStable();
    fixture.detectChanges();
    httpMock.expectOne(esListado()).flush(PAGINA);
    await fixture.whenStable();
    fixture.detectChanges();

    // El resultado va al aviso global, no al cuerpo de la pantalla.
    expect(
      TestBed.inject(AvisosStore)
        .avisos()
        .map((aviso) => aviso.titulo),
    ).toEqual(['Perez, Ana Maria ya es paciente']);
  });

  it(
    'no tiene violaciones de accesibilidad',
    async () => {
      const fixture = await montar();
      await esperarSinViolaciones(fixture.nativeElement);
    },
    TIMEOUT_AXE,
  );

  // -------------------------------------------------------------------------------------
  // Mis pacientes
  // -------------------------------------------------------------------------------------

  const MIA = { ...PACIENTE, esMiPaciente: true };

  it('quien no atiende no ve "Mis pacientes", ni la marca, ni manda mios', async () => {
    const fixture = await montar();
    const raiz = fixture.nativeElement as HTMLElement;

    expect(botonPorTexto(fixture, 'Mis pacientes')).toBeNull();
    expect(raiz.querySelector('.padron-persona__avatar--mio')).toBeNull();
    expect(raiz.textContent).not.toContain('Mis pacientes');
  });

  it('espera a saber el rol antes de leer, para abrir en el filtro que corresponde', async () => {
    perfilResuelto.set(false);
    const fixture = crear();
    httpMock.expectNone(esListado());

    atender();
    perfilResuelto.set(true);
    await responder(fixture, [MIA]);
  });

  it('quien atiende abre en "Mis pacientes", primero, con su cantidad y sin marcas', async () => {
    atender();
    const fixture = crear();

    const listado = httpMock.expectOne(esListado());
    expect(listado.request.params.get('mios')).toBe('true');
    listado.flush({ ...PAGINA, content: [MIA], totalElements: 1 });
    const cantidad = httpMock.expectOne(
      (p: HttpRequest<unknown>) =>
        esConteo()(p) && p.params.get('mios') === 'true' && !p.params.has('historia'),
    );
    cantidad.flush({ content: [], page: 0, size: 1, totalElements: 6, totalPages: 6 });
    await fixture.whenStable();
    fixture.detectChanges();

    const raiz = fixture.nativeElement as HTMLElement;
    const primero = raiz.querySelector('.padron-rapido') as HTMLButtonElement;
    expect(primero.textContent?.replace(/\s+/g, ' ').trim()).toBe('✓ Mis pacientes 6');
    expect(primero.getAttribute('aria-pressed')).toBe('true');
    expect(primero.querySelector('.padron-tilde')?.getAttribute('aria-hidden')).toBe('true');
    expect(raiz.querySelector('.padron-persona__avatar--mio')).toBeNull();
  });

  it('en "Todas" marca solo a los propios, con un globo que lo explica', async () => {
    atender();
    const fixture = await montarConMios();

    abrir(fixture, 'Todas');
    const todas = httpMock.expectOne(esListado());
    expect(todas.request.params.has('mios')).toBe(false);
    todas.flush({ ...PAGINA, content: [MIA, SIN_PERFIL] });
    await fixture.whenStable();
    fixture.detectChanges();

    const raiz = fixture.nativeElement as HTMLElement;
    const marcados = raiz.querySelectorAll<HTMLElement>('.padron-persona__avatar--mio');
    expect(marcados.length).toBe(1);
    expect(marcados[0].getAttribute('tabindex')).toBe('0');
    expect(marcados[0].getAttribute('aria-describedby')).toBe('mi-paciente-11');
    const globo = raiz.querySelector('#mi-paciente-11');
    expect(globo?.getAttribute('role')).toBe('tooltip');
    expect(globo?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Mi paciente. Atendiste a esta persona en esta sede o tenés un turno con ella.',
    );
  });

  it('"Limpiar filtros" deja "Todas"', async () => {
    atender();
    const fixture = await montarConMios();
    escribirYCambiar(fixture, '#padron-busqueda', 'Nadie');
    const busqueda = httpMock.expectOne(esListado());
    expect(busqueda.request.params.get('mios')).toBe('true');
    busqueda.flush({ content: [], page: 0, size: 10, totalElements: 0, totalPages: 0 });
    await fixture.whenStable();
    fixture.detectChanges();

    // Con búsqueda no es "todavía no tenés": es que no coincide.
    const raiz = fixture.nativeElement as HTMLElement;
    expect(raiz.textContent).toContain('No hay personas que coincidan');
    abrir(fixture, 'Limpiar filtros');
    const limpia = httpMock.expectOne(esListado());
    expect(limpia.request.params.has('mios')).toBe(false);
    limpia.flush(PAGINA);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(botonPorTexto(fixture, 'Todas')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('sin pacientes propios lo dice y ofrece ver a todas las personas', async () => {
    atender();
    const fixture = crear();
    await responder(fixture, []);

    const raiz = fixture.nativeElement as HTMLElement;
    const vacio = raiz.querySelector('app-estado-vacio');
    expect(vacio?.textContent).toContain('Todavía no tenés pacientes en esta sede');
    expect(vacio?.textContent).toContain(
      'Aparecen acá cuando tenés un turno con alguien o lo atendés.',
    );

    abrir(fixture, 'Ver todas las personas');
    const todas = httpMock.expectOne(esListado());
    expect(todas.request.params.has('mios')).toBe(false);
    todas.flush(PAGINA);
  });

  it(
    'con la marca en el avatar no tiene violaciones de accesibilidad',
    async () => {
      atender();
      const fixture = await montarConMios();
      abrir(fixture, 'Todas');
      await responder(fixture, [MIA]);
      await esperarSinViolaciones(fixture.nativeElement);
    },
    TIMEOUT_AXE,
  );

  // -------------------------------------------------------------------------------------
  // Apoyo
  // -------------------------------------------------------------------------------------

  function atender(): void {
    perfil.set({ context: { roleCode: 'PROFESIONAL' } });
  }

  function crear(): ComponentFixture<PadronDePersonasPage> {
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: 3,
      consultorioName: 'Sede Centro',
    });
    permisos.cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: [PERMISO_PACIENTE_MANAGE] });
    const fixture = TestBed.createComponent(PadronDePersonasPage);
    fixture.detectChanges();
    return fixture;
  }

  async function responder(
    fixture: ComponentFixture<PadronDePersonasPage>,
    content: object[],
  ): Promise<void> {
    fixture.detectChanges();
    httpMock.expectOne(esListado()).flush({ ...PAGINA, content, totalElements: content.length });
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function montarConMios(): Promise<ComponentFixture<PadronDePersonasPage>> {
    const fixture = crear();
    await responder(fixture, [MIA]);
    return fixture;
  }

  async function montar(): Promise<ComponentFixture<PadronDePersonasPage>> {
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: 3,
      consultorioName: 'Sede Centro',
    });

    permisos.cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({
      permissions: [PERMISO_PACIENTE_MANAGE],
    });

    const fixture = TestBed.createComponent(PadronDePersonasPage);
    fixture.detectChanges();

    httpMock.expectOne(esListado()).flush(PAGINA);
    await fixture.whenStable();
    fixture.detectChanges();

    return fixture;
  }

  /** El listado de la tabla: excluye los dos conteos del filtro de historia (`size=1`). */
  /** Todo alta activa el perfil de paciente en un segundo pedido (05/12/2026). */
  function activacionDelAlta(id: number): void {
    httpMock
      .expectOne((r) => r.method === 'POST' && r.url === `${PERSONAS}/${id}/perfil-paciente`)
      .flush({ ...SIN_PERFIL, id, esPaciente: true });
  }

  function esListado() {
    return (peticion: HttpRequest<unknown>) =>
      peticion.method === 'GET' && peticion.url === PERSONAS && !esConteo()(peticion);
  }

  /** Los pedidos de una fila que cuentan: con y sin historia clinica, y "Mis pacientes". */
  function esConteo() {
    return (peticion: HttpRequest<unknown>) =>
      peticion.method === 'GET' &&
      peticion.url === PERSONAS &&
      peticion.params.get('size') === '1' &&
      (peticion.params.has('historia') || peticion.params.has('mios'));
  }

  function esAlta() {
    return (peticion: HttpRequest<unknown>) =>
      peticion.method === 'POST' && peticion.url === PERSONAS;
  }

  /** El enlace "Ver ficha" de la primera fila, o `null`. */
  function enlaceAFicha(fixture: ComponentFixture<PadronDePersonasPage>): HTMLAnchorElement | null {
    const enlaces = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('a'),
    ) as HTMLAnchorElement[];
    // El nombre de la persona es el enlace a la ficha (05/12/2026); toda la fila la abre.
    return enlaces.find((enlace) => enlace.classList.contains('padron-persona__nombre')) ?? null;
  }

  function botonPorTexto(
    fixture: ComponentFixture<PadronDePersonasPage>,
    texto: string,
  ): HTMLButtonElement | null {
    const botones = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button'),
    ) as HTMLButtonElement[];
    return botones.find((boton) => boton.textContent?.trim().includes(texto)) ?? null;
  }

  function abrir(fixture: ComponentFixture<PadronDePersonasPage>, texto: string): void {
    botonPorTexto(fixture, texto)?.click();
    fixture.detectChanges();
  }

  function escribir(
    fixture: ComponentFixture<PadronDePersonasPage>,
    selector: string,
    valor: string,
  ): void {
    const campo = (fixture.nativeElement as HTMLElement).querySelector(
      selector,
    ) as HTMLInputElement;
    campo.value = valor;
    campo.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  /** Escribe y dispara `change`: el buscador reacciona al cambio, no a cada tecla. */
  function escribirYCambiar(
    fixture: ComponentFixture<PadronDePersonasPage>,
    selector: string,
    valor: string,
  ): void {
    const campo = (fixture.nativeElement as HTMLElement).querySelector(
      selector,
    ) as HTMLInputElement;
    campo.value = valor;
    campo.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  function elegir(
    fixture: ComponentFixture<PadronDePersonasPage>,
    selector: string,
    valor: string,
  ): void {
    const campo = (fixture.nativeElement as HTMLElement).querySelector(
      selector,
    ) as HTMLSelectElement;
    campo.value = valor;
    campo.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  function enviar(fixture: ComponentFixture<PadronDePersonasPage>): void {
    const formulario = (fixture.nativeElement as HTMLElement).querySelector(
      'form[novalidate]',
    ) as HTMLFormElement;
    formulario.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  }
});
