import { AvisosStore } from '../../../../core/services/avisos.store';
import { HttpRequest, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { FinanciadoresPage } from './financiadores-page';
import { PERMISO_CONVENIO_MANAGE } from '../../../../core/models/permisos';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { RUTA_FINANCIADORES, RUTA_PERMISOS_EFECTIVOS } from '../../../../core/testing/rutas-api';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { provideApi } from '../../../../api/generated/provide-api';

const SEDE = 3;

const OSDE = {
  id: 10,
  codigo: '410',
  nombre: 'OSDE',
  tipo: 'PREPAGA',
  cuit: '30123456789',
  emailContacto: 'convenios@osde.test',
  telefonoContacto: '011-5555-0000',
  estado: 'ACTIVO',
  version: 4,
};

/** Dado de baja: sigue en el listado, con su motivo, y sus planes se siguen pudiendo mirar. */
const DE_BAJA = {
  id: 11,
  codigo: 'ART-01',
  nombre: 'Aseguradora del Sur',
  tipo: 'ART',
  estado: 'INACTIVO',
  deactivationReason: 'Dejamos de trabajar con ellos',
  version: 2,
};

/**
 * Spec del catalogo de financiadores (M15, AKINE-03.03).
 *
 * <p>Cubre lo que el criterio de aceptacion exige y nada mas. Los casos elegidos tienen algo en
 * comun: <b>cuando estan mal, el sintoma no es un error</b>.
 *
 * <ol>
 *   <li>El codigo tiene que quedar <b>fuera</b> del cuerpo de la edicion. Mandarlo no falla en el
 *       cliente —es un campo mas de un objeto— y el backend lo ignora o lo rechaza segun el dia;
 *       lo que la pantalla tiene que garantizar es que ni siquiera se pueda tipear.</li>
 *   <li>La baja tiene que <b>decir que no cascadea</b> antes de ejecutarse. Si no lo dice, la
 *       operacion sale igual y el malentendido aparece meses despues.</li>
 *   <li>Una ficha dada de baja tiene que seguir mostrando sus planes. Esconderlos no da ningun
 *       error: simplemente deja sin explicar una cobertura vieja.</li>
 *   <li>El `409 conflict` tiene que frenar. Reintentar en silencio pisa el cambio de otro y
 *       responde `200`.</li>
 * </ol>
 */
describe('FinanciadoresPage', () => {
  let httpMock: HttpTestingController;
  let tenantContext: TenantContextStore;
  let permisos: PermissionsStore;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FinanciadoresPage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
      ],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    tenantContext = TestBed.inject(TenantContextStore);
    permisos = TestBed.inject(PermissionsStore);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('declara que PARTICULAR no es una ficha y que la baja no cascadea', async () => {
    const fixture = await montar();
    const texto = (fixture.nativeElement as HTMLElement).textContent ?? '';

    // Las dos notas van arriba de la tabla porque son las causas de los dos malentendidos mas
    // caros del modulo. Si desaparecen, nada falla: alguien carga "Particular" como financiador.
    expect(texto).toContain('no es un financiador');
    expect(texto).toContain('Dar de baja no cascadea');
    expect(texto).toContain('siguen resolviendo');
  });

  it('el alta manda los obligatorios y omite los opcionales vacios', async () => {
    const fixture = await montar();

    abrir(fixture, 'Dar de alta una obra social');
    escribir(fixture, '#alta-financiador-codigo', '410');
    escribir(fixture, '#alta-financiador-nombre', 'OSDE');
    elegir(fixture, '#alta-financiador-tipo', 'PREPAGA');
    // El alta va en el panel lateral, en dos pasos: la obra social y, opcional, su primer plan.
    enviar(fixture, '.panel-lateral form');
    abrir(fixture, 'Dar de alta sin plan');

    const alta = httpMock.expectOne(
      (peticion: HttpRequest<unknown>) =>
        peticion.method === 'POST' && peticion.url === RUTA_FINANCIADORES,
    );
    expect(alta.request.body).toEqual({ codigo: '410', nombre: 'OSDE', tipo: 'PREPAGA' });

    alta.flush({ ...OSDE, id: 12 });
    httpMock.expectOne(esListado()).flush([OSDE, DE_BAJA]);
    await fixture.whenStable();
    fixture.detectChanges();

    // El aviso de exito explica el paso siguiente: sin plan no se puede firmar ningun convenio.
    // El panel se cerro: no queda abierto solo para el mensaje.
    const [aviso] = TestBed.inject(AvisosStore).avisos();
    expect(aviso?.titulo).toBe('Obra social dada de alta');
    expect(aviso?.descripcion).toContain('Todavía no tiene planes');
    expect((fixture.nativeElement as HTMLElement).querySelector('app-panel-lateral')).toBeNull();
  });

  it('el alta con primer plan crea la obra social y despues el plan bajo ella', async () => {
    const fixture = await montar();

    abrir(fixture, 'Dar de alta una obra social');
    escribir(fixture, '#alta-financiador-codigo', '410');
    escribir(fixture, '#alta-financiador-nombre', 'OSDE');
    elegir(fixture, '#alta-financiador-tipo', 'PREPAGA');
    enviar(fixture, '.panel-lateral form');
    // Segundo paso: el plan, con la vigencia desde hoy ya cargada.
    escribir(fixture, '#alta-financiador-plan-codigo', '210');
    escribir(fixture, '#alta-financiador-plan-nombre', 'Plan 210');
    enviar(fixture, '.panel-lateral form');

    httpMock
      .expectOne(
        (peticion: HttpRequest<unknown>) =>
          peticion.method === 'POST' && peticion.url === RUTA_FINANCIADORES,
      )
      .flush({ ...OSDE, id: 12 });
    const plan = httpMock.expectOne(
      (peticion: HttpRequest<unknown>) =>
        peticion.method === 'POST' && peticion.url === `${RUTA_FINANCIADORES}/12/planes`,
    );
    expect(plan.request.body).toEqual(
      expect.objectContaining({ codigo: '210', nombre: 'Plan 210' }),
    );
    plan.flush({ id: 5, codigo: '210', nombre: 'Plan 210' });
    httpMock.expectOne(esListado()).flush([OSDE, DE_BAJA]);
    await fixture.whenStable();

    const [aviso] = TestBed.inject(AvisosStore).avisos();
    expect(aviso?.descripcion).toContain('con el plan Plan 210');
  });

  it('la edicion NO manda el código, y el campo ni siquiera se puede tipear', async () => {
    const fixture = await montar();

    abrir(fixture, 'Editar');

    const campoCodigo = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
      '#editar-financiador-codigo',
    );
    expect(campoCodigo?.disabled).toBe(true);
    expect(campoCodigo?.value).toBe('410');

    escribir(fixture, '#editar-financiador-nombre', 'OSDE Binario');
    enviar(fixture, '.panel-lateral form');

    const edicion = httpMock.expectOne(
      (peticion: HttpRequest<unknown>) =>
        peticion.method === 'PUT' && peticion.url === `${RUTA_FINANCIADORES}/10`,
    );
    // Solo lo que cambio, mas la version. El codigo es lo que los historicos guardan: mandarlo
    // reescribiria el significado de filas que no participan de esta llamada.
    expect(edicion.request.body).toEqual({ expectedVersion: 4, nombre: 'OSDE Binario' });

    edicion.flush({ ...OSDE, nombre: 'OSDE Binario', version: 5 });
    httpMock.expectOne(esListado()).flush([OSDE, DE_BAJA]);
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('el panel de baja advierte que no cascadea ANTES de ejecutarla', async () => {
    const fixture = await montar();

    abrir(fixture, 'Dar de baja');
    const panel = (fixture.nativeElement as HTMLElement).querySelector('.panel-lateral');
    expect(panel?.textContent).toContain('NO cascadea');
    expect(panel?.textContent).toContain('No hay reactivación');

    escribir(fixture, '#baja-financiador-motivo', 'Dejamos de trabajar con ellos');
    const confirmar = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll('.panel-lateral button'),
    ].find((boton) => (boton.textContent ?? '').trim() === 'Dar de baja');
    (confirmar as HTMLButtonElement).click();
    fixture.detectChanges();

    const baja = httpMock.expectOne(
      (peticion: HttpRequest<unknown>) =>
        peticion.method === 'DELETE' && peticion.url === `${RUTA_FINANCIADORES}/10`,
    );
    // El motivo viaja en el CUERPO y no en la query: no tiene por que quedar en los logs de
    // acceso de ningun proxy.
    expect(baja.request.body).toEqual({ reason: 'Dejamos de trabajar con ellos' });

    baja.flush(null, { status: 204, statusText: 'No Content' });
    httpMock.expectOne(esListado()).flush([DE_BAJA]);
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('un financiador dado de baja no ofrece editar ni dar de baja, pero si ver sus planes', async () => {
    const fixture = await montar();
    filtrarPorEstado(fixture, 'Dados de baja');
    const filas = (fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr');
    const inactivo = filas[0] as HTMLElement;

    expect(inactivo.className).toContain('fila--revocada');
    expect(inactivo.textContent).toContain('Dejamos de trabajar con ellos');
    // Sus planes conservan sus filas y hay que poder consultarlos para explicar una cobertura
    // vieja. Esconderlos no daria ningun error: dejaria un historico sin explicacion.
    expect(
      inactivo.querySelector('a[href="/contratacion/financiadores/11/planes"]'),
    ).not.toBeNull();
    expect(
      [...inactivo.querySelectorAll('button')].map((boton) => boton.textContent?.trim()),
    ).toEqual([]);
  });

  it('el 409 conflict no pisa nada: relee, deja el panel abierto y explica', async () => {
    const fixture = await montar();
    const anfitrion = fixture.nativeElement as HTMLElement;

    abrir(fixture, 'Editar');
    escribir(fixture, '#editar-financiador-nombre', 'OSDE Binario');
    enviar(fixture, '.panel-lateral form');

    httpMock
      .expectOne(
        (peticion: HttpRequest<unknown>) =>
          peticion.method === 'PUT' && peticion.url === `${RUTA_FINANCIADORES}/10`,
      )
      // `concurrent-modification` (DP-21): es lo que emite el backend para el bloqueo optimista.
      // Ver `contracting-errors.ts`.
      .flush(
        {
          type: 'https://akine.app/problems/concurrent-modification',
          detail: 'la versión quedo vieja',
        },
        { status: 409, statusText: 'Conflict' },
      );
    fixture.detectChanges();

    httpMock.expectOne(esListado()).flush([{ ...OSDE, version: 9 }, DE_BAJA]);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(anfitrion.textContent).toContain('no guardamos tus cambios para no pisar los suyos');
    expect(anfitrion.querySelector<HTMLInputElement>('#editar-financiador-nombre')?.value).toBe(
      'OSDE Binario',
    );
  });

  it('el alta manda los opcionales que si tienen contenido, ya recortados', async () => {
    // La contracara del caso de arriba. Cada opcional tiene sus dos ramas —viaja o no viaja— y
    // solo una se ejercitaba: un `agregarSiTiene` que se olvidara de un campo pasaba igual.
    const fixture = await montar();

    abrir(fixture, 'Dar de alta una obra social');
    escribir(fixture, '#alta-financiador-codigo', '  410  ');
    escribir(fixture, '#alta-financiador-nombre', 'OSDE');
    elegir(fixture, '#alta-financiador-tipo', 'PREPAGA');
    escribir(fixture, '#alta-financiador-cuit', '30-12345678-9');
    escribir(fixture, '#alta-financiador-email', 'convenios@osde.test');
    escribir(fixture, '#alta-financiador-telefono', '011-5555-0000');
    escribir(fixture, '#alta-financiador-observaciones', 'Contacto: Marta');
    enviar(fixture, '.panel-lateral form');
    abrir(fixture, 'Dar de alta sin plan');

    const alta = httpMock.expectOne(
      (peticion: HttpRequest<unknown>) =>
        peticion.method === 'POST' && peticion.url === RUTA_FINANCIADORES,
    );
    expect(alta.request.body).toEqual({
      codigo: '410',
      nombre: 'OSDE',
      tipo: 'PREPAGA',
      // El CUIT viaja TAL COMO SE ESCRIBIO: lo normaliza el backend a 11 digitos. Limpiarlo aca
      // seria una segunda implementacion de esa regla, y es la leccion que 03.01 pago con el
      // documento de una persona.
      cuit: '30-12345678-9',
      emailContacto: 'convenios@osde.test',
      telefonoContacto: '011-5555-0000',
      observaciones: 'Contacto: Marta',
    });

    alta.flush({ ...OSDE, id: 12 });
    httpMock.expectOne(esListado()).flush([OSDE, DE_BAJA]);
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('el alta con los obligatorios vacios no manda nada y senala el campo', async () => {
    const fixture = await montar();

    abrir(fixture, 'Dar de alta una obra social');
    enviar(fixture, '.panel-lateral form');

    httpMock.expectNone((peticion: HttpRequest<unknown>) => peticion.method === 'POST');
    const texto = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(texto).toContain('El código es obligatorio');
    expect(texto).toContain('El nombre es obligatorio');
    expect(texto).toContain('Elegí qué tipo de financiador es');
  });

  it('la edicion manda todos los campos que cambiaron, y solo esos', async () => {
    const fixture = await montar();

    abrir(fixture, 'Editar');
    escribir(fixture, '#editar-financiador-nombre', 'OSDE Binario');
    elegir(fixture, '#editar-financiador-tipo', 'OBRA_SOCIAL');
    escribir(fixture, '#editar-financiador-cuit', '30999999997');
    escribir(fixture, '#editar-financiador-email', 'nuevo@osde.test');
    escribir(fixture, '#editar-financiador-telefono', '011-4444-1111');
    escribir(fixture, '#editar-financiador-observaciones', 'Cambio de contacto');
    enviar(fixture, '.panel-lateral form');

    const edicion = httpMock.expectOne(
      (peticion: HttpRequest<unknown>) =>
        peticion.method === 'PUT' && peticion.url === `${RUTA_FINANCIADORES}/10`,
    );
    expect(edicion.request.body).toEqual({
      expectedVersion: 4,
      nombre: 'OSDE Binario',
      tipo: 'OBRA_SOCIAL',
      cuit: '30999999997',
      emailContacto: 'nuevo@osde.test',
      telefonoContacto: '011-4444-1111',
      observaciones: 'Cambio de contacto',
    });

    edicion.flush({ ...OSDE, version: 5 });
    httpMock.expectOne(esListado()).flush([OSDE, DE_BAJA]);
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('un 403 no ofrece recargar: recargar no da permisos', async () => {
    const fixture = await montar();

    abrir(fixture, 'Editar');
    escribir(fixture, '#editar-financiador-nombre', 'OSDE Binario');
    enviar(fixture, '.panel-lateral form');

    httpMock
      .expectOne(
        (peticion: HttpRequest<unknown>) =>
          peticion.method === 'PUT' && peticion.url === `${RUTA_FINANCIADORES}/10`,
      )
      .flush(
        { type: 'https://akine.app/problems/forbidden' },
        { status: 403, statusText: 'Forbidden' },
      );
    await fixture.whenStable();
    fixture.detectChanges();

    const anfitrion = fixture.nativeElement as HTMLElement;
    expect(anfitrion.textContent).toContain('hace falta administrar convenios');
    expect(
      [...anfitrion.querySelectorAll('button')].some(
        (boton) => (boton.textContent ?? '').trim() === 'Recargar el listado',
      ),
    ).toBe(false);
  });

  it('un error del listado se puede reintentar, y el vacío filtrado ofrece limpiar', async () => {
    const fixture = await montar();

    elegir(fixture, '#filtro-tipo-financiador', 'ART');
    httpMock
      .expectOne(
        (peticion: HttpRequest<unknown>) =>
          peticion.url === RUTA_FINANCIADORES && peticion.params.get('tipo') === 'ART',
      )
      .flush(
        { type: 'https://akine.app/problems/internal-error' },
        { status: 500, statusText: 'Error' },
      );
    await fixture.whenStable();
    fixture.detectChanges();

    const anfitrion = fixture.nativeElement as HTMLElement;
    expect(anfitrion.querySelector('app-alerta')?.textContent).toContain(
      'No pudimos leer los financiadores',
    );

    const reintentar = [...anfitrion.querySelectorAll('button')].find(
      (boton) => (boton.textContent ?? '').trim() === 'Reintentar',
    );
    (reintentar as HTMLButtonElement).click();
    fixture.detectChanges();

    httpMock
      .expectOne(
        (peticion: HttpRequest<unknown>) =>
          peticion.url === RUTA_FINANCIADORES && peticion.params.get('tipo') === 'ART',
      )
      .flush([]);
    await fixture.whenStable();
    fixture.detectChanges();

    // Vacio con un filtro puesto: no es "todavia no hay", es "no hay con estos filtros" (UX-14).
    const vacio = anfitrion.querySelector('app-estado-vacio');
    expect(vacio?.textContent).toContain('No encontramos financiadores');
    const limpiar = [...(vacio?.querySelectorAll('button') ?? [])].find(
      (boton) => (boton.textContent ?? '').trim() === 'Limpiar filtros',
    );
    expect(limpiar).toBeDefined();

    (limpiar as HTMLButtonElement).click();
    fixture.detectChanges();
    httpMock.expectOne(esListado()).flush([OSDE, DE_BAJA]);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(anfitrion.querySelector<HTMLSelectElement>('#filtro-tipo-financiador')?.value).toBe('');
    expect(anfitrion.querySelector('app-estado-vacio')).toBeNull();
  });

  it('sin ningun financiador explica que solo se cobra particular y ofrece el alta', async () => {
    const fixture = await montar([]);
    const vacio = (fixture.nativeElement as HTMLElement).querySelector('app-estado-vacio');

    // El vacio no es un error: explica que sin financiadores solo se puede cobrar particular.
    expect(vacio?.textContent).toContain('Todavía no hay financiadores');
    expect(vacio?.textContent).toContain('solo puede cobrar de forma particular');
    expect(vacio?.textContent).toContain('Dar de alta el primero');
    expect((fixture.nativeElement as HTMLElement).querySelector('table')).toBeNull();
  });

  it('sigue el patron de listado: resultados en la toolbar, pie estandar y sin titulo repetido', async () => {
    const fixture = await montar();
    const anfitrion = fixture.nativeElement as HTMLElement;

    expect(anfitrion.querySelector('section.tarjeta h2')).toBeNull();
    expect(anfitrion.querySelector('section.tarjeta')?.getAttribute('aria-label')).toBe(
      'Financiadores de la organización',
    );
    expect(anfitrion.querySelector('.filtros-barra__resultados')?.textContent?.trim()).toBe(
      '1 financiador',
    );
    expect(anfitrion.querySelector('.paginacion-pie__resumen')?.textContent).toBe(
      'Mostrando 1–1 de 1',
    );

    filtrarPorEstado(fixture, 'Todos');
    expect(anfitrion.querySelector('.filtros-barra__resultados')?.textContent?.trim()).toBe(
      '2 financiadores',
    );
    // CUIT y contacto son columnas secundarias: se esconden en tablet.
    expect(anfitrion.querySelectorAll('th.tabla__col--secundaria').length).toBe(2);
  });

  it('el filtro por tipo y la búsqueda recargan con sus parametros', async () => {
    const fixture = await montar();

    elegir(fixture, '#filtro-tipo-financiador', 'ART');
    const filtrada = httpMock.expectOne(
      (peticion: HttpRequest<unknown>) =>
        peticion.url === RUTA_FINANCIADORES && peticion.params.get('tipo') === 'ART',
    );
    // El listado se pide entero: el estado se filtra en pantalla, con conteo.
    expect(filtrada.request.params.get('estado')).toBe('TODOS');
    filtrada.flush([DE_BAJA]);
    await fixture.whenStable();
    fixture.detectChanges();
    filtrarPorEstado(fixture, 'Todos');

    // La busqueda va con el submit del formulario, no con cada tecla: sin `[formGroup]` el
    // `(ngSubmit)` no lo emite nadie y el boton no haria nada, sin error en ningun lado.
    escribir(fixture, '#buscar-financiador', 'sur');
    enviar(fixture, 'form.campo');
    const buscada = httpMock.expectOne(
      (peticion: HttpRequest<unknown>) =>
        peticion.url === RUTA_FINANCIADORES && peticion.params.get('q') === 'sur',
    );
    buscada.flush([DE_BAJA]);
    await fixture.whenStable();
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Aseguradora del Sur');
  });

  it('los filtros rapidos cuentan la lista entera y filtran por estado sin pedir de nuevo', async () => {
    const fixture = await montar();
    const anfitrion = fixture.nativeElement as HTMLElement;

    const botones = () =>
      [...anfitrion.querySelectorAll<HTMLButtonElement>('.filtros-rapidos__opcion')].map((boton) =>
        (boton.textContent ?? '').replace(/\s+/g, ' ').trim(),
      );
    expect(botones()).toEqual(['Activos 1', 'Dados de baja 1', 'Todos 2']);

    // Por defecto se ven los activos.
    expect(anfitrion.textContent).toContain('OSDE');
    expect(anfitrion.textContent).not.toContain('Aseguradora del Sur');

    filtrarPorEstado(fixture, 'Dados de baja');
    expect(anfitrion.textContent).toContain('Aseguradora del Sur');
    expect(
      anfitrion.querySelector('.filtros-rapidos__opcion[aria-pressed="true"]')?.textContent,
    ).toContain('Dados de baja');

    filtrarPorEstado(fixture, 'Todos');
    expect(anfitrion.querySelectorAll('tbody tr').length).toBe(2);
    // Ningun filtro rapido dispara otra peticion: httpMock.verify() lo comprueba al terminar.
  });

  it('con tres acciones, Planes queda a la vista y Editar y Dar de baja van en el menu', async () => {
    const fixture = await montar();
    const fila = (fixture.nativeElement as HTMLElement).querySelector('tbody tr') as HTMLElement;

    const menu = fila.querySelector('app-acciones-de-fila') as HTMLElement;
    expect(menu).not.toBeNull();
    expect(menu.querySelector('.acciones-de-fila__panel')?.textContent).toContain('Editar');
    expect(menu.querySelector('.acciones-de-fila__panel')?.textContent).toContain('Dar de baja');
    expect(menu.querySelector('.acciones-de-fila__panel')?.textContent).not.toContain('Planes');
    expect(menu.textContent).toContain('Más acciones de OSDE');
  });

  it(
    'la pantalla no tiene violaciones de accesibilidad',
    async () => {
      const fixture = await montar();
      await esperarSinViolaciones(fixture.nativeElement);
    },
    TIMEOUT_AXE,
  );

  async function montar(
    lista: readonly unknown[] = [OSDE, DE_BAJA],
  ): Promise<ComponentFixture<FinanciadoresPage>> {
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: SEDE,
      consultorioName: 'Sede Centro',
    });

    permisos.cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: [PERMISO_CONVENIO_MANAGE] });

    const fixture = TestBed.createComponent(FinanciadoresPage);
    fixture.detectChanges();

    httpMock.expectOne(esListado()).flush(lista);
    await fixture.whenStable();
    fixture.detectChanges();

    return fixture;
  }

  /**
   * El listado sin filtros extra, matcheado por ruta y no por URL completa.
   *
   * <p>El cliente generado agrega el `estado` por defecto, asi que la URL real lleva query string
   * y un `expectOne(RUTA_FINANCIADORES)` con string no la encuentra: compara contra
   * `urlWithParams`.
   */
  function esListado() {
    return (peticion: HttpRequest<unknown>) =>
      peticion.method === 'GET' &&
      peticion.url === RUTA_FINANCIADORES &&
      !peticion.params.has('tipo') &&
      !peticion.params.has('q');
  }
});

function elegir(
  fixture: { nativeElement: HTMLElement; detectChanges(): void },
  selector: string,
  valor: string,
) {
  const campo = fixture.nativeElement.querySelector(selector) as HTMLSelectElement | null;
  if (campo === null) {
    throw new Error(`No existe el selector ${selector}`);
  }
  campo.value = valor;
  campo.dispatchEvent(new Event('change'));
  fixture.detectChanges();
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
  fixture.detectChanges();
}

function enviar(fixture: { nativeElement: HTMLElement; detectChanges(): void }, selector: string) {
  const formulario = fixture.nativeElement.querySelector<HTMLFormElement>(selector);
  if (formulario === null) {
    throw new Error(`No existe el formulario ${selector}`);
  }
  formulario.dispatchEvent(new Event('submit'));
  fixture.detectChanges();
}

/** Elige un filtro rapido de estado por su rotulo ("Activos", "Dados de baja", "Todos"). */
function filtrarPorEstado(
  fixture: { nativeElement: HTMLElement; detectChanges(): void },
  etiqueta: string,
) {
  const boton = [
    ...fixture.nativeElement.querySelectorAll<HTMLButtonElement>('.filtros-rapidos__opcion'),
  ].find((candidato) => (candidato.textContent ?? '').trim().startsWith(etiqueta));
  if (boton === undefined) {
    throw new Error(`No existe el filtro rapido ${etiqueta}`);
  }
  boton.click();
  fixture.detectChanges();
}
