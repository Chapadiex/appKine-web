import { Component, ElementRef, afterRenderEffect, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, of } from 'rxjs';

import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import {
  AuthorizedContextResponse,
  AuthorizedContextResponseMotivoSinAccesoEnum,
} from '../../../../api/generated/model/authorized-context-response';
import {
  PARAM_VOLVER_A,
  RUTA_SELECTOR_CONTEXTO,
  destinoInterno,
} from '../../../../core/models/rutas';
import { PARAM_MOTIVO, avisoDelMotivo } from '../../models/motivo-de-seleccion';
import { SessionService } from '../../../../core/services/session.service';
import { TenantContext } from '../../../../core/services/tenant-context.store';
import { RUTA_LOGIN, RUTA_PORTAL } from '../../../../core/models/rutas';
import { Alerta } from '../../../../shared/components/alerta/alerta';

/** Destino cuando nadie pidio volver a ningun lado. */
const DESTINO_POR_DEFECTO = '/organizacion';

/**
 * Estado de la pantalla de seleccion de contexto (ADR-0005).
 *
 * <p>`vacio` es un estado propio y no un caso del exito: "no tenes donde trabajar" y
 * "todavia no elegiste" exigen mensajes y salidas distintas, y el backend los distingue
 * devolviendo lista vacia en lugar de un error.
 *
 * <p>`entrando` lleva `automatico` porque se llega por dos caminos que se le explican
 * distinto al usuario: la auto-seleccion cuando hay un unico contexto, y el clic sobre una
 * de varias opciones. Sin ese dato la pantalla afirmaba "tenes un solo contexto" tambien a
 * quien acababa de elegir entre dos, que es informacion falsa sobre sus propios permisos.
 */
type EstadoContextos =
  | { readonly tipo: 'cargando' }
  | {
      readonly tipo: 'eligiendo';
      readonly contextos: readonly TenantContext[];
      /** El ultimo que la cuenta eligio (`lastSelected`), si sigue habilitado. Va primero. */
      readonly preseleccionado: TenantContext | null;
    }
  | { readonly tipo: 'vacio' }
  | { readonly tipo: 'entrando'; readonly contexto: TenantContext; readonly automatico: boolean }
  | { readonly tipo: 'error'; readonly mensaje: string; readonly esDeRed: boolean };

/**
 * Seleccion del contexto de trabajo: Organizacion + Consultorio (M01, AKINE-01.01/01.02).
 *
 * <p>Consume `GET /api/v1/me/contexts`, el unico endpoint del modulo que <b>no</b> exige
 * contexto de tenant: es con el que se averigua que contextos hay. Elegir uno canjea el
 * token contra `POST /api/v1/auth/context` a traves de {@link SessionService}: hasta que
 * ese canje ocurre el token sigue con scope `pre_context`, ningun endpoint de negocio
 * responde y el `contextGuard` rebota cualquier navegacion al destino.
 *
 * <p><b>Se entra solo, sin tarjeta, cuando la eleccion es obvia</b> (23/11/2026): el ultimo
 * contexto elegido (`lastSelected`), o la primera sede cuando todos los contextos son de un
 * mismo centro. Mientras tanto la pantalla es un spinner. La sede se cambia despues desde el
 * selector de la barra superior; la lista solo aparece con varios centros y ninguno elegido
 * antes, o cuando la aplicacion trae al usuario con un motivo.
 *
 * <p><b>Invalidacion del estado de features (AGENT.md 6).</b> El canje exitoso termina en
 * `TenantContextStore.select`, que incrementa `contextEpoch`. Las pantallas de feature
 * dependen de ese contador -no del id- para recargar, de modo que al pasar de la
 * Organizacion A a la B ningun dato de A sobrevive en pantalla. Esta pantalla no toca el
 * store por su cuenta: escribirlo antes del canje dejaria un contexto "elegido" con un
 * token que todavia no lo acompania.
 */
@Component({
  imports: [Alerta],
  selector: 'app-context-selector-page',
  templateUrl: './context-selector-page.html',
  styleUrls: [
    '../../organization.css',
    '../../../../shared/styles/acceso.css',
    './context-selector-page.css',
  ],
})
export class ContextSelectorPage {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly ruta = inject(ActivatedRoute);

  protected readonly estado = signal<EstadoContextos>({ tipo: 'cargando' });

  /**
   * Aviso que sobrevive a una recarga de la lista, o `null`.
   *
   * <p>Va aparte de `estado` justamente porque tiene que seguir visible mientras el estado
   * vuelve a `cargando` y despues a `eligiendo`: es el unico rastro de por que la lista se
   * recargo sola.
   */
  protected readonly aviso = signal<string | null>(null);

  /**
   * `true` cuando se llego aca por un motivo declarado en la URL y no por el flujo normal.
   *
   * <p><b>Con motivo NO se auto-selecciona</b>, ni siquiera habiendo un solo contexto. La
   * auto-seleccion existe para ahorrarle un clic de tramite a quien tiene una sola sede,
   * pero aca el usuario no venia a elegir: lo trajo la aplicacion porque la sede en la que
   * estaba trabajando se dio de baja. Entrar solo y volver a la pantalla anterior lo dejaria
   * sin enterarse de por que cambio su contexto, que es exactamente lo que hay que evitar.
   */
  private readonly hayMotivo = signal(false);

  /**
   * Contextos a elegir, o `null` en cualquier otro estado.
   *
   * El estrechamiento se hace aca, en TypeScript, no en la plantilla con `$any` (ADR-0005).
   */
  protected readonly contextos = computed(() => {
    const estado = this.estado();
    return estado.tipo === 'eligiendo' ? estado.contextos : null;
  });

  /**
   * El contexto que la cuenta eligio la ultima vez (`GET /me/contexts` → `lastSelected`, desde
   * `appKine-api` #133), o `null`. Se ofrece primero, marcado y con el foco: entrar al de siempre
   * es un Enter. No se entra solo: con varios contextos elegir sigue siendo del usuario, y el
   * puntero puede ser de otra pestaña o de hace meses. Sin motivo no se llega a mostrar: se entra
   * directo a ese contexto (ver `eleccionObvia`).
   */
  protected readonly preseleccionado = computed(() => {
    const estado = this.estado();
    return estado.tipo === 'eligiendo' ? estado.preseleccionado : null;
  });

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /**
   * Los contextos agrupados por centro (diseño del canvas, 22/10/2026): una tarjeta por
   * organizacion con sus sedes debajo. El orden de llegada se respeta: el ultimo elegido sigue
   * primero.
   */
  protected readonly centros = computed(() => {
    const lista = this.contextos();
    if (lista === null) return [];
    const grupos = new Map<number, { nombre: string; sedes: TenantContext[] }>();
    for (const contexto of lista) {
      const grupo = grupos.get(contexto.organizationId) ?? {
        nombre: contexto.organizationName,
        sedes: [],
      };
      grupo.sedes.push(contexto);
      grupos.set(contexto.organizationId, grupo);
    }
    return [...grupos.entries()].map(([id, grupo]) => ({ id, ...grupo }));
  });

  protected readonly saliendo = signal(false);
  /** Hay un canje para pagar en curso: evita dos clics seguidos en "Pagar". */
  private pagando = false;

  /**
   * Centros sin acceso (`sinAcceso`): por falta de pago o con la suscripción cancelada (contrato
   * 0.236.0, `motivoSinAcceso`). Se muestran con el motivo, sin elegirse.
   */
  protected readonly sinAcceso = signal<
    readonly { id: number; nombre: string; cancelado: boolean; contexto: TenantContext | null }[]
  >([]);
  protected readonly motivoSinAcceso = 'Sin acceso: suscripción cerrada por falta de pago';

  /** Dos letras para el cuadrado del centro: "Consultorio Centro" → "CC". */
  protected iniciales(nombre: string): string {
    return nombre
      .split(/\s+/)
      .filter((palabra) => palabra.length > 0)
      .slice(0, 2)
      .map((palabra) => palabra[0]!.toUpperCase())
      .join('');
  }

  /** Salir sin elegir: la sesion se cierra y se vuelve al login. */
  protected cerrarSesion(): void {
    this.saliendo.set(true);
    this.session.logout().subscribe({
      complete: () => this.router.navigateByUrl(RUTA_LOGIN).catch(() => undefined),
    });
  }

  /**
   * Texto bajo el spinner mientras se busca o se entra, o `null` cuando hay que mostrar la
   * tarjeta (lista, vacio o error).
   */
  protected readonly esperando = computed(() => {
    const estado = this.estado();
    if (estado.tipo === 'cargando') return 'Buscando tus centros…';
    if (estado.tipo === 'entrando') return `Entrando a ${estado.contexto.organizationName}…`;
    return null;
  });

  /** Mensaje de error mostrable, o `null` si el estado no es de error. */
  protected readonly mensajeError = computed(() => {
    const estado = this.estado();
    return estado.tipo === 'error' ? estado.mensaje : null;
  });

  constructor() {
    // El motivo se lee del snapshot: se entra a esta pantalla, no se navega dentro de ella.
    // `avisoDelMotivo` devuelve `null` ante cualquier valor que no reconozca, asi que un
    // query param escrito a mano no puede pintar texto propio con la firma de AKINE.
    const explicacion = avisoDelMotivo(this.ruta.snapshot.queryParamMap.get(PARAM_MOTIVO));
    if (explicacion !== null) {
      this.hayMotivo.set(true);
      this.aviso.set(explicacion);
    }

    this.cargar();

    // Despues de pintar: el boton no existe hasta que la lista se renderiza.
    afterRenderEffect(() => {
      if (this.preseleccionado() !== null) {
        this.host.nativeElement.querySelector<HTMLButtonElement>('.opcion--ultima')?.focus();
      }
    });
  }

  protected cargar(): void {
    this.estado.set({ tipo: 'cargando' });

    this.session
      .cargarContextos()
      .pipe(catchError((error: unknown) => of(error instanceof Error ? error : new Error(''))))
      .subscribe((respuesta) => {
        if (respuesta instanceof Error) {
          this.estado.set(this.aEstadoDeError(respuesta));
          return;
        }

        this.resolver(respuesta);
      });
  }

  /**
   * Canjea el token por uno acotado al contexto elegido y sigue viaje al destino.
   *
   * <p>El estado `entrando` es tambien el indicador de "llamada en curso": reemplaza a la
   * lista en pantalla, asi que no hay forma de disparar dos canjes con dos clics seguidos.
   */
  protected seleccionar(contexto: TenantContext, automatico = false): void {
    // Los contextos sin consultorio ya se filtraron en `resolver`: el contrato exige los dos
    // ids. La guarda esta para que el tipo cierre, no porque el caso pueda llegar aca.
    const consultorioId = contexto.consultorioId;
    if (consultorioId === undefined) {
      return;
    }

    this.aviso.set(null);
    this.estado.set({ tipo: 'entrando', contexto, automatico });

    this.session.seleccionarContexto(contexto.organizationId, consultorioId).subscribe({
      next: () => this.irAlDestino(),
      error: (error: unknown) => this.fallarSeleccion(error, automatico),
    });
  }

  /**
   * Entra a un centro sin acceso solo para pagar (27/11/2026): el contexto alcanza unicamente las
   * operaciones de pago y el `contextGuard` lo confina a Suscripcion. Si la cuenta no administra el
   * centro, el servidor responde 404 y se explica quien puede pagar.
   */
  protected pagar(contexto: TenantContext): void {
    const consultorioId = contexto.consultorioId;
    if (consultorioId === undefined || this.pagando) return;
    this.pagando = true;
    this.aviso.set(null);
    this.session.seleccionarContexto(contexto.organizationId, consultorioId).subscribe({
      next: () => {
        this.router
          .navigateByUrl('/organizacion/suscripcion')
          .catch(() => undefined)
          .finally(() => (this.pagando = false));
      },
      error: (error: unknown) => {
        this.pagando = false;
        const es404 = error instanceof AkineHttpError && !error.esDeRed && error.status === 404;
        this.aviso.set(
          es404
            ? 'Solo el administrador del centro puede pagar la suscripción.'
            : 'No pudimos abrir el pago. Probá de nuevo.',
        );
      },
    });
  }

  /**
   * Camino de vuelta, saneado para que la pantalla no sirva de redireccion abierta.
   *
   * <p>El nombre del parametro y el sanitizado salen de `core/`: quien escribe el destino es
   * el `contextGuard`, y leerlo con otro nombre equivale a ignorarlo siempre.
   *
   * <p>Un destino que apunta a esta misma pantalla se descarta: seria un rebote infinito
   * entre el selector y si mismo.
   */
  private destino(): string {
    const solicitado = destinoInterno(this.ruta.snapshot.queryParamMap.get(PARAM_VOLVER_A));
    // Un paciente entra al portal: las pantallas del equipo no son para él.
    if (this.session.esPaciente()) {
      return solicitado?.startsWith(RUTA_PORTAL) ? solicitado : RUTA_PORTAL;
    }
    if (solicitado === null || solicitado.startsWith(RUTA_SELECTOR_CONTEXTO)) {
      return DESTINO_POR_DEFECTO;
    }
    return solicitado;
  }

  private irAlDestino(): void {
    // La promesa se maneja: una navegacion fallida en silencio deja al usuario mirando el
    // "Entrando a..." para siempre, sin saber que paso.
    this.router.navigateByUrl(this.destino()).catch((error: unknown) => {
      console.error('No se pudo navegar al destino tras elegir el contexto', error);
      this.estado.set({
        tipo: 'error',
        mensaje: 'El contexto quedo elegido pero no pudimos abrir la pantalla siguiente.',
        esDeRed: false,
      });
    });
  }

  /**
   * Traduce el fallo del canje de token.
   *
   * <p>Un par que ya no es accesible responde `404 not-found`, nunca `403`: un 403
   * confirmaria que ese consultorio existe. La salida correcta es volver al selector con la
   * lista <b>recargada</b>, porque la que se estaba mirando quedo vieja.
   *
   * <p>Cuando el contexto lo habia elegido la propia pantalla -habia uno solo- no se
   * recarga: la recarga devolveria ese mismo unico contexto, que se auto-seleccionaria y
   * volveria a fallar, en un bucle. Ahi el 404 se muestra como error con reintento manual.
   */
  private fallarSeleccion(error: unknown, automatico: boolean): void {
    const es404 = error instanceof AkineHttpError && !error.esDeRed && error.status === 404;

    if (es404 && !automatico) {
      this.aviso.set('Ese contexto ya no esta disponible. Elegí otro de la lista actualizada.');
      this.cargar();
      return;
    }

    if (es404) {
      this.estado.set({
        tipo: 'error',
        mensaje: 'Ese contexto ya no esta disponible.',
        esDeRed: false,
      });
      return;
    }

    this.estado.set(this.aEstadoDeError(error instanceof Error ? error : new Error('')));
  }

  /** Convierte un elemento de la respuesta en el contexto del store, o `null` si no es elegible. */
  private aContexto(elemento: AuthorizedContextResponse): TenantContext | null {
    const { organizationId, organizationName, consultorioId } = elemento;
    if (organizationId === undefined || organizationName === undefined) {
      return null;
    }

    // Sin consultorio no hay canje posible: `SelectContextRequest` exige los dos ids, asi
    // que ofrecer la opcion terminaria en un rechazo recien al hacer clic.
    if (consultorioId === undefined) {
      return null;
    }

    return {
      organizationId,
      organizationName,
      consultorioId,
      consultorioName: elemento.consultorioName,
    };
  }

  private resolver(respuesta: readonly AuthorizedContextResponse[]): void {
    // Todos los campos vienen opcionales del generador porque el contrato no los marca
    // required. Un elemento incompleto no es elegible: seleccionarlo produciria un contexto
    // invalido que fallaria recien en la pantalla siguiente.
    let preseleccionado: TenantContext | null = null;
    const utilizables: TenantContext[] = [];
    // Cobro mensual (contrato 0.191.0): un centro cerrado por falta de pago llega marcado
    // `sinAcceso` para explicar el motivo. No se puede elegir —el canje lo rechazaria—, asi que va
    // aparte, una vez por centro aunque tenga varias sedes.
    const cerrados = new Map<
      number,
      { nombre: string; cancelado: boolean; contexto: TenantContext | null }
    >();
    for (const elemento of respuesta) {
      if (elemento.sinAcceso === true) {
        if (elemento.organizationId !== undefined && !cerrados.has(elemento.organizationId)) {
          // Un centro con la suscripcion cancelada no se elige ni para pagar: el canje da 404 y no
          // hay pago que lo reabra. Sin contexto no hay boton "Pagar". Una API sin el campo es la
          // de antes: falta de pago.
          const cancelado = elemento.motivoSinAcceso === AuthorizedContextResponseMotivoSinAccesoEnum.CANCELADA;
          cerrados.set(elemento.organizationId, {
            nombre: elemento.organizationName ?? 'Centro',
            cancelado,
            contexto: cancelado ? null : this.aContexto(elemento),
          });
        }
        continue;
      }
      const contexto = this.aContexto(elemento);
      if (contexto === null) continue;
      if (elemento.lastSelected === true && preseleccionado === null) {
        preseleccionado = contexto;
      } else {
        utilizables.push(contexto);
      }
    }
    if (preseleccionado !== null) utilizables.unshift(preseleccionado);
    this.sinAcceso.set(
      [...cerrados.entries()].map(([id, centro]) => ({ id, ...centro })),
    );

    if (utilizables.length === 0) {
      this.estado.set({ tipo: 'vacio' });
      return;
    }

    // Con un centro cerrado tampoco se entra solo: esta pantalla es donde se entera del motivo.
    const obvio =
      this.hayMotivo() || cerrados.size > 0
        ? null
        : this.eleccionObvia(utilizables, preseleccionado);
    if (obvio !== null) {
      this.seleccionar(obvio, true);
      return;
    }

    this.estado.set({ tipo: 'eligiendo', contextos: utilizables, preseleccionado });
  }

  /**
   * El contexto al que se entra sin preguntar, o `null` si elegir es del usuario: el ultimo que
   * eligio, o la primera sede si todos son del mismo centro.
   */
  private eleccionObvia(
    contextos: readonly TenantContext[],
    preseleccionado: TenantContext | null,
  ): TenantContext | null {
    if (preseleccionado !== null) return preseleccionado;
    const organizacion = contextos[0].organizationId;
    return contextos.every((c) => c.organizationId === organizacion) ? contextos[0] : null;
  }

  private aEstadoDeError(error: Error): EstadoContextos {
    if (!(error instanceof AkineHttpError)) {
      return { tipo: 'error', mensaje: 'Error inesperado al pedir tus contextos.', esDeRed: false };
    }

    if (error.esDeRed) {
      return {
        tipo: 'error',
        mensaje: 'No se pudo contactar al servidor.',
        esDeRed: true,
      };
    }

    // 403 y no 401: el backend nunca emite 401 desde endpoints de negocio, justamente para
    // que el cliente no descarte el token y entre en un bucle de login.
    if (error.status === 403) {
      return {
        tipo: 'error',
        mensaje: 'Tu sesión no esta activa. Volvé a iniciar sesión.',
        esDeRed: false,
      };
    }

    return { tipo: 'error', mensaje: error.message, esDeRed: false };
  }
}
