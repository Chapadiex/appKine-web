import { FranjaDePrueba } from './layout/franja-de-prueba/franja-de-prueba';
import { FranjaDeSoloLectura } from './layout/franja-de-solo-lectura/franja-de-solo-lectura';
import { DOCUMENT } from '@angular/common';
import {
  Component,
  DestroyRef,
  HostListener,
  Injector,
  ViewContainerRef,
  afterNextRender,
  computed,
  effect,
  inject,
  inputBinding,
  outputBinding,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  ActivatedRoute,
  ActivatedRouteSnapshot,
  NavigationEnd,
  Router,
  RouterLink,
  RouterOutlet,
} from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map, startWith } from 'rxjs';

import { AnchoDeContenido, DATA_ANCHO } from './core/models/ancho-de-contenido';
import { AvisosStore } from './core/services/avisos.store';
import { ManualStore } from './core/services/manual.store';
import { FlujoDeTurnosStore, REGRESO_AL_TURNO } from './core/services/flujo-de-turnos.store';
import { RegresoStore } from './core/services/regreso.store';
import { BarraSuperiorDiferida } from './layout/barra-superior/barra-superior-diferida';
import { CambioDeSede } from './layout/selector-de-sede/cambio-de-sede';
import { PermissionsStore } from './core/services/permissions.store';
import { PlatformRoleStore } from './core/services/platform-role.store';
import { PrimerosPasosStore } from './core/guards/primeros-pasos.guard';
import { PreferenciasStore } from './core/services/preferencias.store';
import { ServicioNoDisponibleStore } from './core/services/servicio-no-disponible.store';
import { SessionService } from './core/services/session.service';
import { TenantContextStore } from './core/services/tenant-context.store';
import { RUTA_INICIO_DE_PLATAFORMA } from './features/platform/models/rutas-de-plataforma';

/**
 * Lo que una cuenta de plataforma puede abrir (01/12/2026): su consola, su cuenta personal, el
 * catalogo global de servicios (lo administra ella), el ingreso y las paginas publicas.
 */
const PERMITIDAS_A_LA_PLATAFORMA =
  /^\/(plataforma|mi-cuenta|servicios\/catalogo|auth|terminos|privacidad|estado|sin-permiso)(\/|\?|#|$)/;

/**
 * Shell de la aplicacion (AKINE-00.02, rehecho en UX-01).
 *
 * <p>Layout puro: barra lateral, barra superior y `main`. No sabe de pantallas.
 *
 * <p><b>El ancho del contenido lo decide la ruta.</b> Es la unica decision de pantalla que
 * vive aca, y vive aca porque el `main` es del shell. Una ruta que muestra una tabla declara
 * `data: { ancho: 'amplio' }` y el shell le da 76rem; el resto se queda en los 46rem de
 * lectura. Un unico ancho para todo no sirve: con 46rem la tabla de colaboradores desborda
 * y con 76rem los parrafos del login miden 150 caracteres por renglon.
 *
 * <p>Se lee del <b>ultimo</b> `ActivatedRouteSnapshot` de la cadena en cada `NavigationEnd`:
 * la ruta hoja es la que sabe si es una tabla, no el `loadChildren` que la monta.
 *
 * <p><b>El menu de tablet lo gobierna el shell.</b> La barra superior tiene el boton y la
 * barra lateral el panel; el estado es uno solo y vive aca. Se cierra al navegar, con Escape
 * y tocando el fondo. Al abrir, el foco entra al panel; al cerrar con Escape, vuelve al
 * boton: sin eso el teclado queda parado en un panel que ya no esta.
 *
 * <p><b>Las dos barras llegan despues de la primera pintura</b> (07/11/2026), cada una en su chunk:
 * la carga inicial esta al borde de su presupuesto y entre las dos, con el icono, pesan mas de
 * 25 kB. La lateral no se dibuja hasta que la sesion termina de restaurarse, que tarda mas que bajar
 * el chunk; la superior deja en su lugar a {@link BarraSuperiorDiferida}, con el mismo alto y la
 * marca. No van en `@defer`, que suma su runtime (~7 kB) a la carga inicial.
 */
@Component({
  selector: 'app-root',
  imports: [BarraSuperiorDiferida, FranjaDePrueba, FranjaDeSoloLectura, RouterLink, RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  private readonly router = inject(Router);
  private readonly raiz = inject(ActivatedRoute);
  private readonly documento = inject(DOCUMENT);
  private readonly servicio = inject(ServicioNoDisponibleStore);
  private readonly session = inject(SessionService);
  private readonly tenant = inject(TenantContextStore);
  private readonly rolDePlataforma = inject(PlatformRoleStore);
  private readonly injector = inject(Injector);

  private readonly anclaNavegacion = viewChild.required('navegacion', { read: ViewContainerRef });
  private readonly anclaAvisos = viewChild.required('avisos', { read: ViewContainerRef });
  private readonly anclaFlujo = viewChild.required('flujoDeTurnos', { read: ViewContainerRef });
  private readonly anclaPie = viewChild.required('pie', { read: ViewContainerRef });
  private readonly anclaAsistente = viewChild.required('asistente', { read: ViewContainerRef });
  private readonly anclaRecorrido = viewChild.required('recorrido', { read: ViewContainerRef });
  private readonly anclaManual = viewChild.required('manual', { read: ViewContainerRef });
  private readonly anclaCabeceraDeFicha = viewChild.required('cabeceraDeFicha', {
    read: ViewContainerRef,
  });
  private readonly manual = inject(ManualStore);

  constructor() {
    // El tema elegido en Preferencias se aplica al arrancar, antes de la primera pantalla. Las
    // pantallas de acceso y la landing pública van siempre en claro.
    const preferencias = inject(PreferenciasStore);
    effect(() => preferencias.forzarClaro(this.esAcceso() || this.esLanding()));

    // Avisos globales: el contenedor llega en su propio chunk despues de la primera pintura (la
    // carga inicial esta al borde de su presupuesto), y antes de cualquier accion del usuario,
    // asi su region viva ya existe cuando llega el primer aviso.
    const avisos = inject(AvisosStore);
    let destruido = false;
    inject(DestroyRef).onDestroy(() => (destruido = true));
    afterNextRender(() => {
      // La banda de la ficha de una persona, fija entre sus pestañas (09/12/2026). Baja ya, sin
      // esperar a la ficha: si no, la primera ficha se dibujaria sin banda un momento.
      import('./layout/cabecera-de-ficha-fija/cabecera-de-ficha-fija').then(
        (m) => {
          if (!destruido) {
            this.anclaCabeceraDeFicha().createComponent(m.CabeceraDeFichaFija);
          }
        },
        () => undefined,
      );
      // La barra lateral: hasta que llega, el shell se dibuja sin su columna (`conBarraLateral`).
      import('./layout/navegacion-principal/navegacion-principal').then(
        (m) => {
          if (!destruido) {
            this.anclaNavegacion().createComponent(m.NavegacionPrincipal, {
              bindings: [
                inputBinding('abierto', this.menuAbierto),
                outputBinding('cerrar', () => this.cerrarMenu()),
              ],
            });
            this.navegacionMontada.set(true);
          }
        },
        // Sin el chunk no hay barra lateral, pero la pantalla sigue.
        () => undefined,
      );
      import('./layout/avisos/avisos').then(
        (m) => {
          if (!destruido) {
            this.anclaAvisos().createComponent(m.Avisos);
          }
        },
        // Sin el chunk (red caida, despliegue nuevo) no hay avisos, pero la pantalla sigue.
        () => undefined,
      );
      // Asistente de datos flotante: decide solo si se dibuja (sesión, sede y permiso).
      import('./features/asistente/components/asistente-flotante/asistente-flotante').then(
        (m) => {
          if (!destruido) {
            this.anclaAsistente().createComponent(m.AsistenteFlotante, {
              bindings: [inputBinding('menuAbierto', this.menuAbierto)],
            });
          }
        },
        () => undefined,
      );
      // Globos de ayuda con estilo en lugar del title nativo, para toda la app. Van en su chunk: no
      // hacen falta para la primera pantalla y con ellos la carga inicial pasaba el tope.
      import('./core/services/globos-de-ayuda').then(
        (m) => {
          if (!destruido) {
            this.injector.get(m.GlobosDeAyuda).iniciar();
          }
        },
        // Sin el chunk quedan los title nativos del navegador.
        () => undefined,
      );
      // Pie institucional del centro: decide solo si se dibuja (contexto y datos cargados).
      import('./layout/pie-institucional/pie-institucional').then(
        (m) => {
          if (!destruido) {
            this.anclaPie().createComponent(m.PieInstitucional);
          }
        },
        () => undefined,
      );
    });

    // El recorrido por la app, al terminar la configuración inicial: su chunk sólo cuando hace falta.
    const primerosPasos = inject(PrimerosPasosStore);
    let recorridoMontado = false;
    effect(() => {
      if (!primerosPasos.recorrido() || recorridoMontado) {
        return;
      }
      recorridoMontado = true;
      import('./layout/recorrido-inicial/recorrido-inicial').then(
        (m) => {
          if (!destruido) {
            this.anclaRecorrido().createComponent(m.RecorridoInicial);
          }
        },
        () => undefined,
      );
    });

    // El flujo de turnos llega en su propio chunk la primera vez que alguien lo pide, desde cualquier
    // feature: pedirlo por el store es lo que evita importar `scheduling` desde afuera (ADR-0004).
    const flujo = inject(FlujoDeTurnosStore);
    let flujoMontado = false;
    effect(() => {
      if (flujo.solicitud() === null || flujoMontado) {
        return;
      }
      flujoMontado = true;
      import('./features/scheduling/flujo/flujo-de-turnos').then(
        (m) => {
          if (!destruido) {
            this.anclaFlujo().createComponent(m.FlujoDeTurnos);
          }
        },
        () => {
          flujoMontado = false;
          flujo.cerrar();
          avisos.error('No pudimos abrir el panel de turnos', {
            descripcion: 'Revisá tu conexión y volvé a intentar.',
          });
        },
      );
    });

    // El manual de usuario llega en su chunk la primera vez que se abre (entrada «Ayuda», F1 o el
    // asistente): nada de su contenido entra al bundle inicial.
    let manualMontado = false;
    effect(() => {
      if (!this.manual.abierto() || manualMontado) {
        return;
      }
      manualMontado = true;
      import('./features/manual/panel/panel-de-ayuda').then(
        (m) => {
          if (!destruido) {
            this.anclaManual().createComponent(m.PanelDeAyuda);
          }
        },
        () => {
          manualMontado = false;
          this.manual.cerrar();
          avisos.error('No pudimos abrir la ayuda', {
            descripcion: 'Revisá tu conexión y volvé a intentar.',
          });
        },
      );
    });

    // Los permisos y el rol de plataforma deciden que enlaces muestra la barra lateral, y se piden
    // apenas hay contexto. Lo hace ella tambien, pero llega en su chunk y no tiene que demorarlos:
    // los dos stores ignoran el pedido repetido.
    const permisos = inject(PermissionsStore);
    const rolDePlataforma = inject(PlatformRoleStore);
    effect(() => {
      if (
        this.session.estado() === 'activa' &&
        this.tenant.context() !== null &&
        !permisos.cargados()
      ) {
        permisos.asegurarCargados();
      }
    });
    effect(() => {
      if (this.session.estado() !== 'anonimo') {
        rolDePlataforma.asegurarCargado();
      }
    });

    // La cuenta de plataforma no trabaja en ningun centro (01/12/2026): una pantalla de centro la
    // devuelve a su consola. Es UX: el backend ya le niega todo dentro de una organizacion.
    effect(() => {
      const url = this.url();
      // Antes de la primera navegación la URL todavía es "/": decidir ahí mandaba a Inicio a
      // quien recargaba o abría un enlace directo a una pantalla de la consola.
      if (
        this.router.navigated &&
        this.session.estado() !== 'anonimo' &&
        rolDePlataforma.esAdminDePlataforma() &&
        !PERMITIDAS_A_LA_PLATAFORMA.test(url)
      ) {
        untracked(() => {
          this.router.navigateByUrl(RUTA_INICIO_DE_PLATAFORMA).catch(() => undefined);
        });
      }
    });

    // Al cerrar sesion nada de lo que decian los avisos sigue siendo cierto.
    effect(() => {
      if (this.session.estado() === 'anonimo') {
        avisos.vaciar();
        flujo.cerrar();
      }
    });
  }

  protected readonly avisoDeServicio = this.servicio.aviso;
  protected readonly flujoTurnos = inject(FlujoDeTurnosStore);
  protected readonly regresos = inject(RegresoStore);

  /** «Volver…»: el turno lo reabre el shell; el resto lo toma la pantalla de origen al montarse. */
  protected volver(): void {
    this.regresos.volver(() => {
      const turnoId = this.regresos.tomar<number>(REGRESO_AL_TURNO);
      if (turnoId !== null) {
        this.flujoTurnos.verTurno(turnoId);
      }
    });
  }

  protected readonly cambiandoDeSede = inject(CambioDeSede).cambiandoA;

  protected readonly menuAbierto = signal(false);

  /** Ya llego el chunk de la barra lateral. */
  private readonly navegacionMontada = signal(false);

  /**
   * Hay barra lateral cuando hay contexto: es la misma condicion con la que ella se dibuja. Y
   * cuando ya llego: sin ella su columna quedaria vacia y la pagina caeria adentro.
   */
  protected readonly conBarraLateral = computed(
    () =>
      this.navegacionMontada() &&
      !this.esPortal() &&
      !this.session.restaurando() &&
      ((this.session.estado() === 'activa' && this.tenant.context() !== null) ||
        (this.session.estado() !== 'anonimo' &&
          this.tenant.context() === null &&
          this.rolDePlataforma.esAdminDePlataforma())),
  );

  protected cerrarAvisoDeServicio(): void {
    this.servicio.descartar();
  }

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((evento) => evento instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );

  /** Pantallas de acceso: tarjeta centrada, sin barra superior ni lateral. */
  protected readonly esAcceso = computed(() =>
    /^\/(auth|seleccionar-contexto)(\/|\?|$)/.test(this.url()),
  );

  /**
   * Iniciar sesión (19/11/2026): la marca va dentro de su escena y el ingreso se centra en la
   * altura, así entra entero. En pantallas angostas, sin escena, la marca vuelve arriba. La
   * invitación hace lo mismo: su marca va arriba a la izquierda dentro de la tarjeta.
   */
  protected readonly esIngreso = computed(() =>
    /^\/auth\/(ingresar|invitacion)(\?|$)/.test(this.url()),
  );

  /**
   * La landing pública (`/`, con o sin ancla), sus textos legales (`/terminos`, `/privacidad`) y el
   * pedido de prueba (`/prueba`) y la compra directa (`/comprar`, `/compra/resultado`): sin barra
   * superior ni lateral, a todo el ancho y siempre en claro. Traen su propia cabecera y su pie.
   */
  /** Portal del paciente: trae su propio shell (cabecera con la marca y navegación inferior). */
  protected readonly esPortal = computed(() => /^\/portal(\/|\?|$)/.test(this.url()));

  protected readonly esLanding = computed(() =>
    /^\/(terminos|privacidad|prueba|comprar|compra\/resultado)?(#|\?|$)/.test(this.url()),
  );

  protected readonly ancho = toSignal(
    this.router.events.pipe(
      filter((evento) => evento instanceof NavigationEnd),
      startWith(null),
      map(() => {
        this.menuAbierto.set(false);
        return anchoDe(this.raiz.snapshot);
      }),
    ),
    { initialValue: 'lectura' as AnchoDeContenido },
  );

  protected saltarAlContenido(evento: Event): void {
    evento.preventDefault();
    this.documento.getElementById('contenido')?.focus();
  }

  protected alternarMenu(): void {
    if (this.menuAbierto()) {
      this.cerrarMenu();
      return;
    }
    this.menuAbierto.set(true);
    // El panel recien se vuelve visible despues del proximo render: enfocar antes no hace nada.
    afterNextRender(
      () => this.documento.querySelector<HTMLElement>('#navegacion-principal a')?.focus(),
      { injector: this.injector },
    );
  }

  protected cerrarMenu(): void {
    this.menuAbierto.set(false);
  }

  /** F1 abre o cierra el manual, salvo en las pantallas de acceso (sin sesión no hay ficha). */
  @HostListener('document:keydown.f1', ['$event'])
  protected alternarManual(evento: Event): void {
    if (this.esAcceso() || this.esLanding() || this.esPortal() || this.tenant.context() === null) {
      return;
    }
    evento.preventDefault();
    this.manual.alternar();
  }

  @HostListener('document:keydown.escape')
  protected cerrarMenuConEscape(): void {
    if (!this.menuAbierto()) {
      return;
    }
    this.cerrarMenu();
    this.documento
      .querySelector<HTMLElement>('button[aria-controls="navegacion-principal"]')
      ?.focus();
  }
}

function anchoDe(snapshot: ActivatedRouteSnapshot): AnchoDeContenido {
  let actual = snapshot;
  while (actual.firstChild !== null) {
    actual = actual.firstChild;
  }
  return actual.data[DATA_ANCHO] === 'amplio' ? 'amplio' : 'lectura';
}
