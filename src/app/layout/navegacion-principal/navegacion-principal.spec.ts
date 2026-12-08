import { DOCUMENT } from '@angular/common';
import { Component, WritableSignal, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';

import { FuncionesIaStore } from '../../core/services/funciones-ia.store';
import { ContratacionStore } from '../../core/services/contratacion.store';
import {
  ContadorDePlataforma,
  ContadoresDePlataformaStore,
} from '../../core/services/contadores-de-plataforma.store';
import { ContadoresDelCentroStore } from '../../core/services/contadores-del-centro.store';
import { MarcaStore } from '../../core/services/marca.store';
import { EstadoSesion, SessionService } from '../../core/services/session.service';
import { NavegacionPrincipal } from './navegacion-principal';
import {
  PERMISO_COLABORADOR_MANAGE,
  PERMISO_COLABORADOR_READ,
  PERMISO_PACIENTE_READ,
  PERMISO_TURNO_READ,
} from '../../core/models/permisos';
import { PermissionsStore } from '../../core/services/permissions.store';
import { PlatformRoleStore } from '../../core/services/platform-role.store';
import { RUTA_PERMISOS_EFECTIVOS } from '../../core/testing/rutas-api';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../core/testing/axe';
import { TenantContextStore } from '../../core/services/tenant-context.store';
import { provideApi } from '../../api/generated/provide-api';
import { seccionDe } from './secciones';

@Component({ template: 'pagina' })
class Pagina {}

/**
 * Barra lateral.
 *
 * <p>Se prueba <b>lo que decide que se ve</b> y nada mas: que un enlace sin permiso no se
 * rinde, que un grupo sin enlaces no se rinde, que sin contexto no hay barra, y que la seccion
 * actual queda marcada para un lector de pantalla y es una sola. Que un enlace muestre su
 * etiqueta no es comportamiento.
 *
 * <p>El router es real y no un doble: la seccion actual sale de la URL que el router navego.
 */
describe('NavegacionPrincipal', () => {
  let estado: WritableSignal<EstadoSesion>;
  let httpMock: HttpTestingController;
  let tenant: TenantContextStore;
  let router: Router;
  let adminDePlataforma: WritableSignal<boolean>;
  let restaurando: WritableSignal<boolean>;
  let contadores: WritableSignal<Partial<Record<ContadorDePlataforma, number>>>;
  let refrescos: number;

  beforeEach(async () => {
    estado = signal<EstadoSesion>('activa');
    adminDePlataforma = signal(false);
    restaurando = signal(false);
    contadores = signal({});
    refrescos = 0;

    await TestBed.configureTestingModule({
      imports: [NavegacionPrincipal],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideApi(''),
        // La marca del centro tiene su propio store: aca solo importa que sin logo se ve AKINE.
        { provide: MarcaStore, useValue: { logoUrl: signal<string | null>(null) } },
        { provide: FuncionesIaStore, useValue: { activa: () => true } },
        { provide: ContratacionStore, useValue: { tiene: () => true } },
        {
          provide: ContadoresDelCentroStore,
          useValue: {
            valor: () => null,
            sedes: () => null,
            cargados: () => true,
            refrescar: () => undefined,
          },
        },
        {
          provide: ContadoresDePlataformaStore,
          useValue: {
            valor: (c: ContadorDePlataforma) => contadores()[c] ?? null,
            asegurarCargados: () => undefined,
            refrescar: () => (refrescos += 1),
          },
        },
        provideRouter([
          { path: 'agenda', component: Pagina },
          { path: 'agenda/recepcion', component: Pagina },
          { path: 'agenda/ofertas/:id/reservar', component: Pagina },
          { path: 'pacientes', component: Pagina },
          { path: 'horarios', component: Pagina },
          { path: 'organizacion', component: Pagina },
          { path: 'organizacion/colaboradores/manual/nuevo', component: Pagina },
          { path: 'plataforma/solicitudes', component: Pagina },
        ]),
        { provide: SessionService, useValue: { estado, restaurando } },
        {
          provide: PlatformRoleStore,
          useValue: { esAdminDePlataforma: adminDePlataforma, asegurarCargado: () => undefined },
        },
      ],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    tenant = TestBed.inject(TenantContextStore);
    router = TestBed.inject(Router);
  });

  afterEach(() => httpMock.verify());

  /**
   * Sin contexto no hay ninguna seccion que funcione: con un token `pre_context` el backend
   * corta todo endpoint de negocio con `403 missing-tenant-context`. La salida (elegir donde
   * trabajar) vive en la barra superior.
   */
  it('sin contexto no dibuja la barra', () => {
    estado.set('sin-contexto');

    const fixture = montar();

    expect((fixture.nativeElement as HTMLElement).querySelector('nav')).toBeNull();
  });

  /**
   * AKINE-LCP: el shell se dibuja con la restauracion de la sesion en vuelo. La barra espera y
   * los permisos tambien (27/11/2026): hasta rehidratar el contexto no se sabe si el centro esta sin acceso.
   */
  it('con la restauracion en vuelo no dibuja la barra ni pide permisos hasta que termina', () => {
    restaurando.set(true);
    conContexto();
    const fixture = montar();
    const html = fixture.nativeElement as HTMLElement;

    expect(html.querySelector('nav')).toBeNull();
    // El contexto es provisorio: si el centro resulta sin acceso, los permisos darian 404.
    httpMock.expectNone(RUTA_PERMISOS_EFECTIVOS);

    restaurando.set(false);
    fixture.detectChanges();
    responderPermisos([]);
    fixture.detectChanges();
    expect(html.querySelector('nav')).not.toBeNull();
  });

  /** Un anonimo esta en el login: no tiene a donde navegar. */
  it('sin sesión no muestra nada', () => {
    estado.set('anonimo');

    const fixture = montar();

    expect((fixture.nativeElement as HTMLElement).querySelector('nav')).toBeNull();
    expect((fixture.nativeElement as HTMLElement).textContent?.trim()).toBe('');
  });

  it('contraída deja los íconos con su globo y tocar un grupo la vuelve a expandir', () => {
    conContexto();
    const fixture = montar();
    responderPermisos([]);
    fixture.detectChanges();
    const html = fixture.nativeElement as HTMLElement;

    (html.querySelector('.nav__colapsar') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(html.querySelector('nav')?.classList).toContain('barra-lateral--colapsada');
    const resumen = html.querySelector('summary') as HTMLElement;
    expect(resumen.getAttribute('data-globo')).toBeTruthy();
    expect(resumen.getAttribute('data-globo-lado')).toBe('derecha');

    resumen.click();
    fixture.detectChanges();
    expect(html.querySelector('nav')?.classList).not.toContain('barra-lateral--colapsada');
    expect(resumen.hasAttribute('data-globo')).toBe(false);
    TestBed.inject(DOCUMENT).defaultView?.localStorage.removeItem('akine.preferencias.barra');
  });

  it('esconde la sección cuyo permiso falta y la muestra cuando llega', async () => {
    conContexto();
    const fixture = montar();
    responderPermisos([]);
    fixture.detectChanges();

    expect(enlaces(fixture)).not.toContain('Horarios de profesionales');
    // DP-22: el padron exige `paciente:read`.
    expect(enlaces(fixture)).not.toContain('Pacientes');
    // Las que se autorizan por pertenencia no dependen de los permisos y se ven igual.
    expect(enlaces(fixture)).toContain('Agenda');

    // Mismo contexto, otro rol: el enlace aparece sin tocar nada mas.
    TestBed.inject(PermissionsStore).cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: [PERMISO_COLABORADOR_READ] });
    fixture.detectChanges();

    expect(enlaces(fixture)).toContain('Horarios de profesionales');
  });

  it('el alta manual no está en el menú: se entra desde Colaboradores, que queda marcado', async () => {
    conContexto();
    const fixture = montar();
    responderPermisos([PERMISO_COLABORADOR_READ, PERMISO_COLABORADOR_MANAGE]);
    fixture.detectChanges();
    expect(enlaces(fixture)).toContain('Colaboradores');
    expect(enlaces(fixture)).not.toContain('Alta manual de colaborador');

    await router.navigateByUrl('/organizacion/colaboradores/manual/nuevo');
    fixture.detectChanges();
    expect(desplegados(fixture)).toEqual(['Configuración']);
    expect(marcados(fixture)).toEqual(['Colaboradores']);
  });

  /**
   * Un grupo sin secciones visibles no deja una cabecera huerfana, y uno con una sola seccion no se
   * despliega: su enlace va directo. Atencion quedo con la Agenda sola (04/12/2026: lo demas son sus
   * pestañas), asi que va directo sin cabecera.
   */
  it('no dibuja un grupo vacío y no despliega uno de una sola sección', () => {
    conContexto();
    const fixture = montar();
    responderPermisos([]);
    fixture.detectChanges();

    // Prácticas y clases queda con Prácticas y Clases grupales (turno por práctica), y sin
    // catalogo:read Configuración no muestra el Catálogo clínico; Espacios y horarios, sin Espacios habilitados (04/12/2026), queda con
    // Espacios y boxes sola.
    expect(rotulos(fixture)).toEqual(['Prácticas y clases', 'Configuración']);
    expect(enlaces(fixture)).toContain('Prácticas');
    expect(enlaces(fixture)).not.toContain('Catálogo clínico');
    expect(enlaces(fixture)).toContain('Espacios y boxes');
    expect(enlaces(fixture)).not.toContain('Catálogo de servicios');
    expect(enlaces(fixture)).toContain('Clases grupales');
    expect(enlaces(fixture)).not.toContain('Espacios habilitados');
    expect(enlaces(fixture)).toContain('Agenda');
    expect(enlaces(fixture)).not.toContain('Buscar disponibilidad');
    expect(enlaces(fixture)).not.toContain('Pacientes');

    // Pacientes tiene una sola seccion: su enlace va directo, sin cabecera que desplegar.
    TestBed.inject(PermissionsStore).cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: [PERMISO_PACIENTE_READ] });
    fixture.detectChanges();
    expect(rotulos(fixture)).not.toContain('Pacientes');
    expect(enlaces(fixture)).toContain('Pacientes');

    TestBed.inject(PermissionsStore).cargar().subscribe();
    httpMock
      .expectOne(RUTA_PERMISOS_EFECTIVOS)
      .flush({ permissions: [PERMISO_TURNO_READ, 'clase:read', 'inscripcion:read'] });
    fixture.detectChanges();

    expect(rotulos(fixture)).toEqual(['Clases', 'Prácticas y clases', 'Configuración']);
  });

  /** Acordeon: llega desplegado el grupo de la pantalla actual, y solo ese. */
  it('despliega solo el grupo de la sección actual, y lo sigue al navegar', async () => {
    conContexto();
    const fixture = montar();
    responderPermisos([PERMISO_TURNO_READ]);

    // La Agenda va sola, sin grupo que desplegar (04/12/2026).
    await router.navigateByUrl('/agenda/recepcion');
    fixture.detectChanges();
    expect(desplegados(fixture)).toEqual([]);

    await router.navigateByUrl('/organizacion');
    fixture.detectChanges();
    expect(desplegados(fixture)).toEqual(['Configuración']);
  });

  /**
   * `aria-current="page"` y no solo la clase CSS: el color no existe para quien usa un lector de
   * pantalla, y "donde estoy" es la unica pregunta que un menu tiene que poder responder. Y es
   * UNA: en `/agenda/recepcion` gana la de ruta mas larga, no las dos.
   */
  it('marca la sección actual con aria-current y solo esa, por prefijo mas largo', async () => {
    conContexto();
    const fixture = montar();
    responderPermisos([PERMISO_TURNO_READ]);

    await router.navigateByUrl('/agenda');
    fixture.detectChanges();
    expect(marcados(fixture)).toEqual(['Agenda']);

    await router.navigateByUrl('/agenda/recepcion');
    fixture.detectChanges();
    expect(marcados(fixture)).toEqual(['Agenda']);

    await router.navigateByUrl('/agenda/ofertas/7/reservar');
    fixture.detectChanges();
    expect(marcados(fixture)).toEqual(['Agenda']);
  });

  /**
   * AKINE-A-7: con contexto, la consola del administrador de plataforma va al pie del menu. Adentro
   * de la consola la barra deja los grupos del centro y ofrece la vuelta (19/11/2026).
   */
  it('ofrece la consola solo a quien la administra, y adentro muestra solo la consola', async () => {
    conContexto();
    const fixture = montar();
    responderPermisos([]);
    fixture.detectChanges();
    expect(enlaces(fixture)).not.toContain('Plataforma');

    // 01/12/2026: la cuenta de plataforma no trabaja en ningun centro. Aunque tenga un contexto,
    // el menu es el de la consola en cualquier pantalla, sin "Elegir centro".
    adminDePlataforma.set(true);
    fixture.detectChanges();
    expect(enlaces(fixture)).not.toContain('Agenda');
    expect(enlaces(fixture)).not.toContain('Elegir centro');

    await router.navigateByUrl('/plataforma/solicitudes');
    fixture.detectChanges();
    expect(enlaces(fixture)).not.toContain('Elegir centro');
    expect(enlaces(fixture)).not.toContain('Agenda');
  });

  /** Consola sin centro: insignias con la cantidad, ninguna en cero, relectura al navegar. */
  it('en modo plataforma muestra los contadores mayores que cero y los relee al navegar', async () => {
    estado.set('sin-contexto');
    adminDePlataforma.set(true);
    contadores.set({ 'centros-activos': 12, 'pedidos-pendientes': 0, 'solicitudes-pendientes': 3 });
    const fixture = montar();
    const html = fixture.nativeElement as HTMLElement;

    const insignias = Array.from(html.querySelectorAll('.nav__insignia')).map((i) =>
      i.textContent?.trim(),
    );
    expect(insignias).toEqual(['12', '3']);
    expect(html.textContent).toContain('12 activos');
    expect(html.textContent).toContain('3 pendientes');

    const antes = refrescos;
    await router.navigateByUrl('/plataforma/solicitudes');
    fixture.detectChanges();
    expect(refrescos).toBe(antes + 1);
  });

  /**
   * Cabecera global (28/10/2026): la sede y la cuenta viven en la barra superior. La barra lateral
   * es solo navegacion: ni la sede bajo la marca, ni "Cambiar de sede", ni "Cerrar sesion".
   */
  it('no repite la sede ni la cuenta: solo navega', () => {
    conContexto();
    const fixture = montar();
    responderPermisos([]);
    fixture.detectChanges();
    const barra = fixture.nativeElement as HTMLElement;

    expect(barra.textContent).not.toContain('Centro Kine');
    expect(barra.textContent).not.toContain('Sede Centro');
    expect(barra.textContent).not.toContain('Cambiar de sede');
    expect(barra.textContent).not.toContain('Cerrar sesión');
  });

  /** Navegar desde el panel de tablet lo cierra: el shell escucha `cerrar`. */
  it('pide cerrar el panel al navegar', () => {
    conContexto();
    const fixture = montar();
    responderPermisos([]);
    fixture.detectChanges();

    let cerrado = 0;
    fixture.componentInstance.cerrar.subscribe(() => cerrado++);
    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLAnchorElement>('.nav__enlace')
      ?.click();

    expect(cerrado).toBe(1);
  });

  it(
    'no tiene violaciones de accesibilidad',
    async () => {
      conContexto();
      const fixture = montar();
      responderPermisos([PERMISO_COLABORADOR_READ]);
      fixture.detectChanges();

      await esperarSinViolaciones(fixture.nativeElement as HTMLElement);
    },
    TIMEOUT_AXE,
  );

  describe('seccionDe', () => {
    const secciones = [
      { etiqueta: 'Agenda', ruta: '/agenda' },
      { etiqueta: 'Recepcion', ruta: '/agenda/recepcion' },
    ];

    it('ignora la query y el fragmento, y no confunde prefijos de texto con segmentos', () => {
      expect(seccionDe('/agenda/recepcion?fecha=2026-10-21', secciones)?.etiqueta).toBe(
        'Recepcion',
      );
      expect(seccionDe('/agendas', secciones)).toBeNull();
      expect(seccionDe('/otra', secciones)).toBeNull();
    });
  });

  // --- Ayudantes ---------------------------------------------------------------------

  function montar(): ComponentFixture<NavegacionPrincipal> {
    const fixture = TestBed.createComponent(NavegacionPrincipal);
    fixture.detectChanges();
    return fixture;
  }

  function conContexto(): void {
    tenant.select({
      organizationId: 1,
      organizationName: 'Centro Kine',
      consultorioId: 2,
      consultorioName: 'Sede Centro',
    });
  }

  /** El menu pide los permisos solo: nadie mas lo hace en una pantalla sin `permissionGuard`. */
  function responderPermisos(permissions: readonly string[]): void {
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions });
  }

  function enlaces(fixture: ComponentFixture<NavegacionPrincipal>): (string | undefined)[] {
    return Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>('.nav__enlace'),
    ).map((enlace) => enlace.textContent?.trim());
  }

  function rotulos(fixture: ComponentFixture<NavegacionPrincipal>): (string | undefined)[] {
    return Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.nav__rotulo'),
    ).map((rotulo) => rotulo.textContent?.trim());
  }

  function desplegados(fixture: ComponentFixture<NavegacionPrincipal>): (string | undefined)[] {
    return Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLDetailsElement>('details[open]'),
    ).map((grupo) => grupo.querySelector('.nav__rotulo')?.textContent?.trim());
  }

  function marcados(fixture: ComponentFixture<NavegacionPrincipal>): (string | undefined)[] {
    return Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>(
        'a[aria-current="page"]',
      ),
    ).map((enlace) => enlace.textContent?.trim());
  }
});
