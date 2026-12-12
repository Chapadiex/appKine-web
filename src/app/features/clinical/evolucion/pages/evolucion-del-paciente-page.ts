import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

import { HistoriaClinicaResponse } from '../../../../api/generated/model/historia-clinica-response';
import { cabeceraDePersona } from '../../../../core/services/cabecera-de-persona';
import { PERMISO_HC_WRITE } from '../../../../core/models/permisos';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { CabeceraDeFicha } from '../../../../shared/components/cabecera-de-ficha/cabecera-de-ficha';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { PedidoDeMotivo } from '../../components/pedido-de-motivo';
import { ErrorHistoria, errorDeCausa, traducirErrorHistoria } from '../../models/historia-errors';
import { HistoriaClinicaApi } from '../../services/historia-clinica-api';
import { VisitaClinica } from '../../services/visita-clinica';
import { CompararEpisodios } from '../components/comparar-episodios/comparar-episodios';
import { ComoViene } from '../components/como-viene/como-viene';
import { DesdeLaUltimaSesion } from '../components/desde-la-ultima-sesion/desde-la-ultima-sesion';
import { EncabezadoDelCaso } from '../components/encabezado-del-caso/encabezado-del-caso';
import { SesionPorSesion } from '../components/graficos/sesion-por-sesion/sesion-por-sesion';
import {
  TablaDeMedidas,
  coincideLaMedida,
} from '../components/graficos/tabla-de-medidas/tabla-de-medidas';
import { HistorialCompleto } from '../components/historial-completo/historial-completo';
import { ParaHoy } from '../components/para-hoy/para-hoy';
import { ProblemasDelPaciente } from '../components/problemas-del-paciente/problemas-del-paciente';
import { EvolucionDelPacienteApi } from '../evolucion-del-paciente-api';
import {
  CODIGO_LEFS,
  eventosDelGrafico,
  huecosDelGrafico,
  medidasDeLaTabla,
  sesionesDelGrafico,
  tratamientosDelGrafico,
} from '../modelos/adaptadores-de-graficos';
import { EvolucionDeEpisodiosResponse } from '../../../../api/generated/model/evolucion-de-episodios-response';
import { EvolucionDeLaPersonaCaso } from '../../../../api/generated/model/evolucion-de-la-persona-caso';
import { EvolucionDelCasoResponse } from '../../../../api/generated/model/evolucion-del-caso-response';
import {
  HISTORIAL,
  anio,
  casoDelProblema,
  hoyIso,
  problemasDelPaciente,
  tituloDelCaso,
} from '../modelos/evolucion-vista';
import { VolverAlOrigen } from '../../../../shared/components/volver-al-origen/volver-al-origen';
import { conOrigen } from '../../../../shared/navegacion/origen';

type Estado =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'requiere-justificacion' }
  | { readonly tipo: 'sin-historia' }
  | { readonly tipo: 'deshabilitada' }
  | { readonly tipo: 'error'; readonly error: ErrorHistoria }
  | {
      readonly tipo: 'lista';
      readonly historia: HistoriaClinicaResponse;
      readonly casos: readonly EvolucionDeLaPersonaCaso[];
    };

/** Lo que se sabe de la evolución de un caso: se pide una vez por visita y se recuerda. */
type EstadoDelCaso =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'lista'; readonly evolucion: EvolucionDelCasoResponse }
  | { readonly tipo: 'error'; readonly error: ErrorHistoria };

type EstadoDeComparacion =
  | { readonly tipo: 'cargando'; readonly clave: string }
  | { readonly tipo: 'lista'; readonly clave: string; readonly datos: EvolucionDeEpisodiosResponse }
  | { readonly tipo: 'error'; readonly clave: string; readonly error: ErrorHistoria };

/**
 * La pestaña «Evolución» de la ficha del paciente (maqueta aprobada del 10/12/2026): cómo viene el
 * problema que se está tratando, ordenado por cuánto se usa cada cosa. Arriba lo que se mira en
 * cada sesión; plegado lo que se consulta al reevaluar; en el historial lo que se mira pocas veces.
 *
 * <h2>El servidor calcula, la pantalla dibuja</h2>
 *
 * <p>Tres lecturas (contrato 0.238.0): los casos de la historia con su resumen, la evolución del
 * caso elegido y la comparación con el episodio anterior. Los juicios —el cambio del dolor, la
 * lectura de cada medida, «Para hoy»— llegan escritos; acá solo se ordenan.
 *
 * <h2>Misma visita que la historia</h2>
 *
 * <p>Cuelga de {@link VisitaClinica}: el motivo de acceso declarado en la historia vale acá, y uno
 * declarado acá vale en la historia. Primero se lee la historia por persona —la evolución se pide
 * por historia— y sin relación asistencial el servidor pide el motivo. Con la pestaña apagada en el
 * despliegue la lectura de los casos responde 404: «La evolución no está habilitada en este centro».
 */
@Component({
  selector: 'app-evolucion-del-paciente-page',
  imports: [
    VolverAlOrigen,
    Alerta,
    Ayuda,
    CabeceraDeFicha,
    CompararEpisodios,
    ComoViene,
    DesdeLaUltimaSesion,
    EncabezadoDelCaso,
    EstadoVacio,
    HistorialCompleto,
    ParaHoy,
    PedidoDeMotivo,
    ProblemasDelPaciente,
    RouterLink,
    SesionPorSesion,
    TablaDeMedidas,
  ],
  templateUrl: './evolucion-del-paciente-page.html',
  styleUrl: './evolucion-del-paciente-page.css',
})
export class EvolucionDelPacientePage {
  private readonly historias = inject(HistoriaClinicaApi);
  private readonly api = inject(EvolucionDelPacienteApi);
  private readonly contexto = inject(TenantContextStore);
  private readonly visita = inject(VisitaClinica);
  private readonly permisos = inject(PermissionsStore);
  private readonly ruta = inject(ActivatedRoute);
  private readonly anfitrion = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  // --- Enlaces profundos (`?seccion=sesiones`, `?medida=<clave>`) -----------------------------
  private readonly parametros = toSignal(this.ruta.queryParamMap, {
    initialValue: this.ruta.snapshot.queryParamMap,
  });
  /** La medida pedida por el enlace: se abre su fila en «Todas las medidas». */
  protected readonly medidaPedida = computed(() => this.parametros().get('medida'));
  private readonly seccionPedida = computed(() => this.parametros().get('seccion'));
  /** «Todas las medidas» está plegado salvo que un enlace pida una medida o la abra la persona. */
  protected readonly todasAbiertas = signal(false);
  /** El enlace ya atendido: no se vuelve a llevar el foco si cambia otra cosa de la pantalla. */
  private enlaceAtendido: string | null = null;

  protected readonly HISTORIAL = HISTORIAL;
  protected readonly hoy = hoyIso();
  protected readonly rutaHistoria = this.visita.rutaHistoria;
  protected readonly origenEvolucion = computed(() =>
    conOrigen(
      'Volver a Evolución',
      `/historia-clinica/personas/${this.visita.personaId() ?? ''}/evolucion`,
    ),
  );

  protected readonly estado = signal<Estado>({ tipo: 'cargando' });
  /** La clave del problema elegido, o `HISTORIAL`. `null`: el primero de la lista. */
  protected readonly elegido = signal<string | null>(null);
  protected readonly comparando = signal(false);
  private readonly evoluciones = signal<ReadonlyMap<number, EstadoDelCaso>>(new Map());
  protected readonly comparacion = signal<EstadoDeComparacion | null>(null);
  /** Cuántas actividades vivas tiene cada caso; se pide solo si la evolución no trae función. */
  private readonly actividades = signal<ReadonlyMap<number, number>>(new Map());

  private readonly historia = computed(() => {
    const estado = this.estado();
    return estado.tipo === 'lista' ? estado.historia : null;
  });

  protected readonly cabecera = cabeceraDePersona(() => ({
    personaId: String(this.visita.personaId() ?? ''),
    persona: null,
    actual: 'evolucion',
    nombreAlternativo: this.historia()?.personaNombreCompleto || 'Evolución',
    documentoAlternativo: this.historia()?.personaDocumento || null,
    esPaciente: true,
  }));

  protected readonly error = computed(() => {
    const estado = this.estado();
    return estado.tipo === 'error' ? estado.error : null;
  });

  protected readonly casos = computed(() => {
    const estado = this.estado();
    return estado.tipo === 'lista' ? estado.casos : [];
  });

  protected readonly problemas = computed(() => problemasDelPaciente(this.casos(), this.hoy));

  /** El chip elegido; sin elección, el primer problema (el que se está tratando). */
  protected readonly clave = computed(
    () => this.elegido() ?? this.problemas()[0]?.clave ?? HISTORIAL,
  );

  protected readonly problema = computed(
    () => this.problemas().find((p) => p.clave === this.clave()) ?? null,
  );

  /** El caso que se muestra: el abierto del problema, o el más reciente. */
  protected readonly caso = computed(() => {
    const problema = this.problema();
    return problema ? casoDelProblema(problema) : null;
  });

  protected readonly estadoDelCaso = computed((): EstadoDelCaso | null => {
    const caso = this.caso();
    return caso?.casoId === undefined ? null : (this.evoluciones().get(caso.casoId) ?? null);
  });

  protected readonly evolucion = computed(() => {
    const estado = this.estadoDelCaso();
    return estado?.tipo === 'lista' ? estado.evolucion : null;
  });

  /** El episodio anterior del mismo problema, si el servidor dice que es comparable. */
  protected readonly casoAnterior = computed(() => {
    const con = this.caso()?.comparableCon;
    return con === null || con === undefined
      ? null
      : (this.casos().find((c) => c.casoId === con) ?? null);
  });

  /**
   * Dónde se cargan la función y las metas que faltan: el detalle del caso. Solo si el usuario puede
   * escribir en la historia y el caso sigue abierto (uno cerrado no se edita).
   */
  protected readonly cargarEn = computed(() => {
    const caso = this.caso();
    const personaId = this.visita.personaId();
    if (
      !this.permisos.tiene(PERMISO_HC_WRITE) ||
      caso?.estado !== 'ACTIVO' ||
      caso.casoId === undefined ||
      personaId === null
    ) {
      return null;
    }
    return `/historia-clinica/personas/${personaId}/casos/${caso.casoId}`;
  });

  protected readonly anioComparable = computed(() => {
    const anterior = this.casoAnterior();
    return anterior ? anio(anterior.abiertoEn) || null : null;
  });

  /**
   * «Para hoy» es del paciente, no del chip: sale del primer caso en tratamiento, y se sigue viendo
   * en el historial.
   */
  protected readonly paraHoy = computed(() => {
    const principal = this.problemas().find((p) => p.abierto);
    const caso = principal ? casoDelProblema(principal) : null;
    const estado = caso?.casoId === undefined ? undefined : this.evoluciones().get(caso.casoId);
    return estado?.tipo === 'lista' ? (estado.evolucion.paraHoy?.items ?? []) : [];
  });

  protected readonly tituloDelCaso = computed(() => {
    const caso = this.caso();
    return caso ? tituloDelCaso(caso) : '';
  });

  // --- Lo que reciben los gráficos ------------------------------------------------------------
  protected readonly medidas = computed(() => {
    const evolucion = this.evolucion();
    return evolucion ? medidasDeLaTabla(evolucion) : [];
  });
  protected readonly sesionesDelGrafico = computed(() => {
    const evolucion = this.evolucion();
    return evolucion ? sesionesDelGrafico(evolucion) : [];
  });
  protected readonly tratamientos = computed(() => {
    const evolucion = this.evolucion();
    return evolucion ? tratamientosDelGrafico(evolucion) : [];
  });
  protected readonly huecos = computed(() => {
    const evolucion = this.evolucion();
    return evolucion ? huecosDelGrafico(evolucion) : [];
  });
  protected readonly eventos = computed(() => {
    const evolucion = this.evolucion();
    return evolucion ? eventosDelGrafico(evolucion) : [];
  });
  protected readonly primeraSesion = computed(() => this.evolucion()?.sesiones?.[0]?.fecha ?? null);
  protected readonly ultimaSesion = computed(
    () => this.evolucion()?.sesiones?.at(-1)?.fecha ?? null,
  );
  protected readonly alEmpezar = computed(
    () => this.evolucion()?.cambioDelDolor?.promedioInicial ?? undefined,
  );
  protected readonly referencia = computed(
    () => this.evolucion()?.cambioDelDolor?.referencia ?? undefined,
  );

  /** La evolución del caso no trae función: ni LEFS ni actividades con valores. */
  private readonly sinFuncion = computed(
    () =>
      this.evolucion() !== null &&
      !this.medidas().some((m) => m.codigo === CODIGO_LEFS || m.esActividad),
  );

  /**
   * El caso tiene actividades cargadas, pero ninguna con valores en sesiones cerradas: «Cómo viene»
   * no ofrece cargarlas otra vez (la evolución solo trae las actividades con valores).
   */
  protected readonly actividadesSinValores = computed(() => {
    const id = this.caso()?.casoId;
    return this.sinFuncion() && id !== undefined && (this.actividades().get(id) ?? 0) > 0;
  });

  /** La comparación del par que se está mirando; la de otro par no se muestra. */
  protected readonly comparacionActual = computed(() => {
    const comparacion = this.comparacion();
    const clave = `${this.caso()?.casoId}-${this.casoAnterior()?.casoId}`;
    return comparacion?.clave === clave ? comparacion : null;
  });

  protected readonly datosDeComparacion = computed(() => {
    const comparacion = this.comparacionActual();
    return comparacion?.tipo === 'lista' ? comparacion.datos : null;
  });

  protected readonly errorDeComparacion = computed(() => {
    const comparacion = this.comparacionActual();
    return comparacion?.tipo === 'error' ? comparacion.error : null;
  });

  protected readonly errorDelCaso = computed(() => {
    const estado = this.estadoDelCaso();
    return estado?.tipo === 'error' ? estado.error : null;
  });

  /** «Desde la última sesión» es para atender: solo en el caso en tratamiento. */
  protected readonly desdeLaUltima = computed(() =>
    this.caso()?.estado === 'ACTIVO' ? (this.evolucion()?.desdeLaUltimaSesion ?? null) : null,
  );

  private pedido: Subscription | null = null;
  private readonly pedidosDeCasos = new Map<number, Subscription>();
  private pedidoDeComparacion: Subscription | null = null;
  private readonly pedidosDeActividades = new Map<number, Subscription>();

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.pedido?.unsubscribe();
      this.pedidoDeComparacion?.unsubscribe();
      this.pedidosDeCasos.forEach((p) => p.unsubscribe());
      this.pedidosDeActividades.forEach((p) => p.unsubscribe());
    });

    // Enlace profundo: cuando la evolución del caso está en pantalla, se lleva a la sección o a la
    // medida pedida (scroll y foco). Una vez por enlace.
    effect(() => {
      const medida = this.medidaPedida();
      const seccion = this.seccionPedida();
      const hay = this.evolucion() !== null && this.clave() !== HISTORIAL && !this.comparando();
      const enlace = medida
        ? `medida:${medida}`
        : seccion === 'sesiones'
          ? 'seccion:sesiones'
          : null;
      if (!hay || enlace === null || enlace === this.enlaceAtendido) {
        return;
      }
      this.enlaceAtendido = enlace;
      untracked(() => {
        if (medida) {
          this.todasAbiertas.set(true);
        }
        afterNextRender(() => this.llevarA(medida, seccion), { injector: this.injector });
      });
    });

    // Otra persona, otro contexto o un motivo recién declarado: se relee todo desde cero.
    effect(() => {
      this.visita.personaId();
      this.visita.motivo();
      this.contexto.contextEpoch();
      untracked(() => this.cargar());
    });

    // El caso del chip elegido y el de «Para hoy»: se piden la primera vez que hacen falta.
    effect(() => {
      const ids = [
        this.caso(),
        ...this.problemas()
          .filter((p) => p.abierto)
          .slice(0, 1)
          .map(casoDelProblema),
      ]
        .map((c) => c?.casoId)
        .filter((id): id is number => id !== undefined);
      untracked(() => ids.forEach((id) => this.cargarCaso(id)));
    });

    // Las actividades del caso, solo cuando la evolución no trae función: una vez por caso.
    effect(() => {
      const id = this.caso()?.casoId;
      if (!this.sinFuncion() || id === undefined) {
        return;
      }
      untracked(() => this.cargarActividades(id));
    });

    // Comparar: se pide al elegirlo, una vez por par de casos.
    effect(() => {
      const caso = this.caso()?.casoId;
      const con = this.casoAnterior()?.casoId;
      if (!this.comparando() || caso === undefined || con === undefined) {
        return;
      }
      untracked(() => this.cargarComparacion(caso, con));
    });
  }

  /** Scroll y foco al destino de un enlace profundo: la fila de la medida o «Sesión por sesión». */
  private llevarA(medida: string | null, seccion: string | null): void {
    const raiz = this.anfitrion.nativeElement;
    let destino: HTMLElement | null = null;
    if (medida) {
      const botones = Array.from(raiz.querySelectorAll<HTMLElement>('[data-medida]'));
      destino = botones.find((b) => coincideLaMedida(b.dataset['medida'] ?? '', medida)) ?? null;
      destino ??= raiz.querySelector<HTMLElement>('.evolucion__todas > summary');
    } else if (seccion === 'sesiones') {
      destino = raiz.querySelector<HTMLElement>('#sesion-por-sesion-titulo');
    }
    destino?.focus({ preventScroll: true });
    destino?.scrollIntoView?.({ block: 'center' });
  }

  protected elegirProblema(clave: string | null): void {
    this.elegido.set(clave);
    this.comparando.set(false);
  }

  protected reintentar(): void {
    this.cargar();
  }

  protected reintentarCaso(): void {
    const id = this.caso()?.casoId;
    if (id === undefined) {
      return;
    }
    const sinEste = new Map(this.evoluciones());
    sinEste.delete(id);
    this.evoluciones.set(sinEste);
    this.cargarCaso(id);
  }

  protected reintentarComparacion(): void {
    const caso = this.caso()?.casoId;
    const con = this.casoAnterior()?.casoId;
    this.comparacion.set(null);
    if (caso !== undefined && con !== undefined) {
      this.cargarComparacion(caso, con);
    }
  }

  private cargar(): void {
    this.pedido?.unsubscribe();
    this.pedidosDeCasos.forEach((p) => p.unsubscribe());
    this.pedidosDeCasos.clear();
    this.pedidoDeComparacion?.unsubscribe();
    this.pedidosDeActividades.forEach((p) => p.unsubscribe());
    this.pedidosDeActividades.clear();
    this.actividades.set(new Map());
    this.evoluciones.set(new Map());
    this.comparacion.set(null);
    this.comparando.set(false);
    this.elegido.set(null);

    const personaId = this.visita.personaId();
    if (personaId === null) {
      return; // El marco todavía no leyó la URL: se sigue en «cargando».
    }
    if (!Number.isSafeInteger(personaId) || personaId <= 0) {
      this.estado.set({ tipo: 'error', error: errorDeCausa('no-encontrado') });
      return;
    }
    const consultorioId = this.contexto.consultorioId();
    if (consultorioId === null) {
      this.estado.set({ tipo: 'error', error: errorDeCausa('sin-contexto') });
      return;
    }
    this.estado.set({ tipo: 'cargando' });
    const motivo = this.visita.motivo();
    this.pedido = this.historias.ver(personaId, motivo).subscribe({
      next: (historia) => {
        if (historia.id === undefined) {
          this.estado.set({ tipo: 'sin-historia' });
          return;
        }
        this.pedido = this.api.deLaPersona(consultorioId, historia.id, motivo).subscribe({
          next: (respuesta) =>
            this.estado.set({ tipo: 'lista', historia, casos: respuesta.casos ?? [] }),
          error: (error: unknown) => this.estado.set(this.estadoDeError(error, 'evolucion')),
        });
      },
      error: (error: unknown) => this.estado.set(this.estadoDeError(error, 'historia')),
    });
  }

  private estadoDeError(error: unknown, que: 'historia' | 'evolucion'): Estado {
    // La historia ya se leyó: un 404 de la evolución es la pestaña apagada en el despliegue.
    if (que === 'evolucion' && error instanceof AkineHttpError && error.status === 404) {
      return { tipo: 'deshabilitada' };
    }
    const traducido = traducirErrorHistoria(error, que === 'historia' ? 'historia' : 'otro');
    switch (traducido.causa) {
      case 'requiere-justificacion':
        return { tipo: 'requiere-justificacion' };
      case 'sin-historia':
        return { tipo: 'sin-historia' };
      default:
        return { tipo: 'error', error: traducido };
    }
  }

  private cargarCaso(casoId: number): void {
    const consultorioId = this.contexto.consultorioId();
    if (consultorioId === null || this.evoluciones().has(casoId)) {
      return;
    }
    this.ponerCaso(casoId, { tipo: 'cargando' });
    this.pedidosDeCasos.set(
      casoId,
      this.api.delCaso(consultorioId, casoId, this.visita.motivo()).subscribe({
        next: (evolucion) => this.ponerCaso(casoId, { tipo: 'lista', evolucion }),
        error: (error: unknown) =>
          this.ponerCaso(casoId, { tipo: 'error', error: traducirErrorHistoria(error) }),
      }),
    );
  }

  private ponerCaso(casoId: number, estado: EstadoDelCaso): void {
    const nuevo = new Map(this.evoluciones());
    nuevo.set(casoId, estado);
    this.evoluciones.set(nuevo);
  }

  /** Cuenta las actividades del caso. Si la lectura falla, «Cómo viene» queda como sin función. */
  private cargarActividades(casoId: number): void {
    const consultorioId = this.contexto.consultorioId();
    if (consultorioId === null || this.pedidosDeActividades.has(casoId)) {
      return;
    }
    this.pedidosDeActividades.set(
      casoId,
      this.api.actividadesDelCaso(consultorioId, casoId, this.visita.motivo()).subscribe({
        next: (lista) => {
          const nuevo = new Map(this.actividades());
          nuevo.set(casoId, lista.length);
          this.actividades.set(nuevo);
        },
        error: () => undefined,
      }),
    );
  }

  private cargarComparacion(casoId: number, con: number): void {
    const clave = `${casoId}-${con}`;
    const consultorioId = this.contexto.consultorioId();
    if (consultorioId === null || this.comparacion()?.clave === clave) {
      return;
    }
    this.pedidoDeComparacion?.unsubscribe();
    this.comparacion.set({ tipo: 'cargando', clave });
    this.pedidoDeComparacion = this.api
      .comparar(consultorioId, casoId, con, this.visita.motivo())
      .subscribe({
        next: (datos) => this.comparacion.set({ tipo: 'lista', clave, datos }),
        error: (error: unknown) =>
          this.comparacion.set({ tipo: 'error', clave, error: traducirErrorHistoria(error) }),
      });
  }
}
