import {
  Component,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

import { ContratacionService } from '../../../../api/generated/api/contratacion.service';
import { PagosService } from '../../../../api/generated/api/pagos.service';
import { DebitoAutomaticoResponse } from '../../../../api/generated/model/debito-automatico-response';
import { PlanesService } from '../../../../api/generated/api/planes.service';
import { PlataformaService } from '../../../../api/generated/api/plataforma.service';
import { ListPlatformOrganizationsRequestParams } from '../../../../api/generated/api/plataforma.serviceInterface';
import { AjustesDeContratacionResponse } from '../../../../api/generated/model/ajustes-de-contratacion-response';
import { CargoDeSuscripcionResponse } from '../../../../api/generated/model/cargo-de-suscripcion-response';
import { CobroDeSuscripcionResponse } from '../../../../api/generated/model/cobro-de-suscripcion-response';
import { PreciosVigentesResponse } from '../../../../api/generated/model/precios-vigentes-response';
import { ContratacionResponse } from '../../../../api/generated/model/contratacion-response';
import { PlanResponse } from '../../../../api/generated/model/plan-response';
import { PlatformOrganizationResponse } from '../../../../api/generated/model/platform-organization-response';
import {
  UpdateContratacionRequestAdicionalesEnum,
  UpdateContratacionRequestServiciosEnum,
} from '../../../../api/generated/model/update-contratacion-request';
import {
  FILAS_POR_PAGINA_INICIAL,
  Paginacion,
} from '../../../../shared/components/paginacion/paginacion';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { formatearImporte } from '../../../../shared/utils/importe-en-texto';
import { formatearFecha } from '../../../../shared/utils/instantes';
import { PanelLateral } from '../../../../shared/components/panel-lateral/panel-lateral';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { Icono } from '../../../../shared/components/icono/icono';
import { Contratado } from '../../components/contratado/contratado';
import { Pestanas } from '../../../../shared/components/pestanas/pestanas';
import { ColumnaOrdenable } from '../../../../shared/components/tabla/columna-ordenable';
import {
  CamposDeSort,
  ordenDeServidor,
} from '../../../../shared/components/tabla/orden-de-servidor';
import {
  ETIQUETA_PESTANAS_DE_PLATAFORMA,
  PESTANAS_DE_CENTROS,
} from '../../models/pestanas-de-plataforma';
import { ErrorSuscripcion, traducirErrorSuscripcion } from '../../models/suscripcion-errors';
import { ErrorContratacion, traducirErrorContratacion } from '../../models/contratacion-errors';
import {
  SERVICIOS,
  Servicio,
  MarcaDeEstado,
  MarcaDePlan,
  SIGLAS_DE_PLAN,
  diasRestantes,
  DETALLE_DE_SERVICIO,
  marcaDePlan,
  marcaDeCobro,
  marcaDeSuscripcion,
  marcasDeServicios,
  nombreVisibleDePlan,
  planEquivalente,
  planesOfrecidos,
  rotuloDeTope,
  serviciosEnTexto,
  tieneIa,
  topesDelPlan,
  NIVELES_DE_IA,
  NivelDeIa,
  TEXTO_NIVEL_DE_IA,
  adicionalesDeNivel,
  nivelDeIa,
  rotuloDePacientes,
  rotuloDeProfesionales,
} from '../../models/contratacion';
import {
  RUTA_ALTA_DE_CENTRO_DE_PLATAFORMA,
  rutaIaDeCentro,
} from '../../models/rutas-de-plataforma';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { DatosDeCentro } from '../../components/datos-de-centro/datos-de-centro';
import { ResumenDeCentro } from '../../components/resumen-de-centro/resumen-de-centro';
import { SeccionDelPanel } from '../../components/resumen-de-centro/resumen-de-centro.model';
import { ConfiguracionArcaComponent } from '../../../../shared/components/configuracion-arca/configuracion-arca';

type Estado =
  | { readonly tipo: 'inicial' }
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'listo'; readonly contratacion: ContratacionResponse }
  | { readonly tipo: 'error'; readonly error: ErrorContratacion };

type EstadoDeSuscripcion = NonNullable<ListPlatformOrganizationsRequestParams['status']>;

const ESTADOS_DE_SUSCRIPCION: readonly EstadoDeSuscripcion[] = [
  'PRUEBA',
  'ACTIVA',
  'SUSPENDIDA',
  'CANCELADA',
];

/** Lo que el panel necesita del centro elegido: viene del listado o de la vuelta del alta. */
type CentroElegido = Pick<PlatformOrganizationResponse, 'id' | 'name' | 'slug'>;

interface PaginaDeCentros {
  readonly centros: readonly PlatformOrganizationResponse[];
  readonly pagina: number;
  readonly totalPaginas: number;
  readonly total: number;
}

type Listado =
  | { readonly tipo: 'cargando' }
  | ({ readonly tipo: 'listo' } & PaginaDeCentros)
  | { readonly tipo: 'error'; readonly error: ErrorSuscripcion };

/**
 * La suscripcion y la contratacion de un centro, para la administracion de plataforma (PLA-06 y
 * landing con prueba gratis, 18/11/2026).
 *
 * <p><b>Una sola lectura, una sola version.</b> El panel lee la contratacion de plataforma
 * (`getContratacionDeCentroEnPlataforma`): plan, servicios, adicionales, estado, fin de la prueba y
 * la version de la suscripcion. El cambio (`updateContratacionDeCentro`) es un reemplazo completo
 * con esa version; si otro cambio llego antes, 409 y la pantalla relee. Reemplaza al viejo "Cambiar
 * el plan", que ofrecia todos los planes: ahora solo se contratan los que se ofrecen.
 *
 * <p><b>La prueba.</b> `PRUEBA` muestra los dias que quedan; vencida, el centro esta en solo lectura
 * (`soloLectura`) aunque el estado guardado siga en `PRUEBA`. "Pasar a contrato" manda
 * `contratar: true` y la deja `ACTIVA`, vencida o no.
 *
 * <p><b>El centro se elige, no se tipea (RNF-M01-005).</b> El listado de plataforma busca por
 * nombre o slug y filtra por el estado de la suscripcion. Tambien se abre con `?org=<id>`, que es
 * a donde vuelve el alta de un centro.
 *
 * <p><b>Sin contexto de tenant</b>: quien la usa administra la plataforma y no es miembro del centro.
 */
/** Una opción de los combos de filtro del listado. */
interface OpcionDeFiltro {
  readonly valor: string;
  readonly etiqueta: string;
}

@Component({
  selector: 'app-suscripcion-de-centro-page',
  imports: [
    Contratado,
    CabeceraDePagina,
    Ayuda,
    ColumnaOrdenable,
    Icono,
    PanelLateral,
    Pestanas,
    Paginacion,
    EstadoVacio,
    Alerta,
    RouterLink,
    DatosDeCentro,
    ResumenDeCentro,
    ConfiguracionArcaComponent,
  ],
  templateUrl: './suscripcion-de-centro-page.html',
  styleUrl: './suscripcion-de-centro-page.css',
})
export class SuscripcionDeCentroPage implements OnInit {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly plataforma = inject(PlataformaService);
  private readonly contratacionDeCentro = inject(ContratacionService);
  private readonly avisos = inject(AvisosStore);
  private readonly catalogoDePlanes = inject(PlanesService);

  /** `?org=<id>&nombre=<nombre>`: abre el panel de ese centro (vuelta del alta). */
  readonly org = input<string | undefined>(undefined);
  readonly nombre = input<string | undefined>(undefined);
  /** `?situacion=PRUEBA`: abre el listado ya filtrado (lo usan los indicadores del Inicio). */
  readonly situacion = input<string | undefined>(undefined);
  // Estado del listado en la URL (09/12/2026): "Volver", atrás del navegador o un link compartido
  // restauran el mismo lugar. Los valores por defecto no se escriben.
  readonly q = input<string | undefined>(undefined);
  readonly plan = input<string | undefined>(undefined);
  readonly servicio = input<string | undefined>(undefined);
  readonly ia = input<string | undefined>(undefined);
  readonly ordenar = input<string | undefined>(undefined);
  /** Página, de 1 en adelante. */
  readonly pagina = input<string | undefined>(undefined);
  readonly filas = input<string | undefined>(undefined);
  /** Centro con el acordeón abierto. */
  readonly abierto = input<string | undefined>(undefined);

  protected readonly pestanasDePlataforma = PESTANAS_DE_CENTROS;
  protected readonly etiquetaDePestanas = ETIQUETA_PESTANAS_DE_PLATAFORMA;
  protected readonly rutaAlta = RUTA_ALTA_DE_CENTRO_DE_PLATAFORMA;
  protected readonly rutaIa = (orgId: number | undefined) =>
    orgId === undefined ? '' : rutaIaDeCentro(orgId);
  protected readonly servicios = SERVICIOS;
  protected readonly marcaDeSuscripcion = marcaDeSuscripcion;
  protected readonly topesDelPlan = topesDelPlan;
  protected readonly rotuloDeProfesionales = rotuloDeProfesionales;
  protected readonly rotuloDePacientes = rotuloDePacientes;
  protected readonly tieneIa = tieneIa;
  protected readonly nivelDeIa = nivelDeIa;
  protected readonly nivelesDeIa = NIVELES_DE_IA;
  protected readonly textoNivelDeIa = TEXTO_NIVEL_DE_IA;
  protected readonly rotuloDeTope = rotuloDeTope;
  protected readonly marcasDeServicios = marcasDeServicios;
  protected readonly marcaDePlan = marcaDePlan;
  protected readonly detalleDeServicio = DETALLE_DE_SERVICIO;

  /** El globo del plan de una fila: los topes salen del catálogo de planes. */
  protected globoDePlanDeFila(centro: PlatformOrganizationResponse): string {
    const plan = this.planes().find((p) => p.code === centro.planCode);
    const nombre = this.planDeFila(centro).texto;
    return plan ? this.globoDePlan(nombre, topesDelPlan(plan)) : nombre;
  }

  /** El globo de un plan: el nombre en mayúsculas y cada tope en su renglón. */
  protected globoDePlan(nombre: string, ...topes: string[]): string {
    return [nombre.toUpperCase(), ...topes.flatMap((t) => t.split(' · '))].join('\n');
  }
  protected readonly nombreVisibleDePlan = nombreVisibleDePlan;
  protected readonly siglasDePlan = SIGLAS_DE_PLAN;
  protected readonly serviciosEnTexto = serviciosEnTexto;

  protected readonly busqueda = signal('');
  /** Arranca en ACTIVA (19/11/2026): lo que se administra a diario; "Todos" sigue a un clic. */
  protected readonly filtroDeEstado = signal<EstadoDeSuscripcion | ''>('ACTIVA');
  protected readonly listado = signal<Listado>({ tipo: 'cargando' });

  /** Filas por pagina (UX-14): viaja como `size`; el usuario lo cambia desde el pie. */
  protected readonly porPagina = signal<number>(FILAS_POR_PAGINA_INICIAL);

  /** La ultima busqueda enviada tenia texto o estado: decide cual de los dos vacios es. */
  protected readonly hayFiltros = signal(false);

  /**
   * Orden del listado de centros, pedido al servidor (DP-45): vuelve a la primera pagina con el
   * filtro ya aplicado, igual que paginar.
   */
  protected readonly orden = ordenDeServidor<
    CamposDeSort<ListPlatformOrganizationsRequestParams['sort']>
  >(() => {
    if (!this.restaurando) this.listar(0);
  });
  /** Mientras se restaura el orden desde la URL, ordenar no recarga ni vuelve a la página 0. */
  private restaurando = false;
  /** El centro elegido del listado: su nombre encabeza la contratacion. */
  protected readonly centro = signal<CentroElegido | null>(null);
  protected readonly estado = signal<Estado>({ tipo: 'inicial' });
  /** Solo los planes que se ofrecen. */
  protected readonly planes = signal<readonly PlanResponse[]>([]);
  protected readonly planesNoDisponibles = signal(false);

  // Lo que se esta editando en el panel, inicializado con la ultima lectura.
  protected readonly planElegido = signal('');
  protected readonly serviciosElegidos = signal<readonly Servicio[]>([]);
  protected readonly iaElegida = signal<NivelDeIa>('no');

  protected readonly enviando = signal(false);
  /** Rechazo del ultimo cambio: va arriba del formulario, dentro del panel (UX-12). */
  protected readonly errorCambio = signal<string | null>(null);

  // Cobro mensual (contrato 0.191.0): historial del centro elegido y el registro de un pago.
  protected readonly marcaDeCobro = marcaDeCobro;
  protected readonly opcionesDeMeses = Array.from({ length: 12 }, (_, i) => i + 1);
  /** Historial de cobros, el mas nuevo primero; `null` mientras se lee o si fallo. */
  protected readonly cobros = signal<readonly CobroDeSuscripcionResponse[] | null>(null);
  private readonly pagos = inject(PagosService);
  /** Precios vigentes: de ahí sale el costo sugerido de un cambio (01/12/2026). */
  protected readonly precios = signal<PreciosVigentesResponse | null>(null);
  /** Cambio programado y cargos de ajuste del centro elegido. */
  protected readonly ajustes = signal<AjustesDeContratacionResponse | null>(null);
  protected readonly resolviendoCargo = signal<number | null>(null);
  protected readonly cancelandoProgramado = signal(false);
  /** Lo que la plataforma escribió; null = el valor sugerido. */
  protected readonly rigeDesdeElegido = signal<string | null>(null);
  protected readonly costoElegido = signal<string | null>(null);

  /** Precio mensual en dólares de un plan, sus servicios y la IA; null si falta algún precio. */
  protected precioMensual(
    plan: string,
    servicios: readonly string[],
    ia: NivelDeIa,
  ): number | null {
    const tanda = this.precios();
    if (!tanda || servicios.length === 0) return null;
    const clave =
      servicios.includes('KINESIOLOGIA') && servicios.includes('ACTIVIDADES')
        ? 'AMBOS'
        : servicios.includes('KINESIOLOGIA')
          ? 'KINESIOLOGIA'
          : 'ACTIVIDADES';
    const base = tanda.precios?.find(
      (p) => p.concepto === 'PLAN' && p.codigo === plan && p.servicios === clave,
    )?.montoMensual;
    if (base === undefined || base === null) return null;
    if (ia === 'no') return base;
    const codigo = ia === 'propia' ? 'IA_PROPIA' : 'IA';
    const adicional = tanda.precios?.find(
      (p) => p.concepto === 'ADICIONAL' && p.codigo === codigo,
    )?.montoMensual;
    return adicional === undefined || adicional === null ? null : base + adicional;
  }

  /** Precio de hoy y precio con lo elegido: decide si el cambio sube o baja. */
  protected readonly preciosDelCambio = computed(() => {
    const c = this.contratacion();
    if (!c) return null;
    return {
      actual: this.precioMensual(
        planEquivalente(c.planCode),
        c.servicios ?? [],
        nivelDeIa(c.adicionales),
      ),
      nuevo: this.precioMensual(this.planElegido(), this.serviciosElegidos(), this.iaElegida()),
    };
  });

  /** Sube si cuesta más, o si no hay precios y se agrega algo. */
  protected readonly esSubida = computed(() => {
    const p = this.preciosDelCambio();
    if (
      p?.actual !== null &&
      p?.actual !== undefined &&
      p.nuevo !== null &&
      p.nuevo !== undefined
    ) {
      return p.nuevo > p.actual;
    }
    return this.cambiosPendientes().some((cambio) => cambio.startsWith('Se agrega'));
  });

  private readonly hoyIso = new Date().toISOString().slice(0, 10);
  protected readonly hoyIsoDeHoy = this.hoyIso;
  protected readonly textoSubida =
    'Sugerido: sube de plan, rige hoy y cobra la diferencia por los días que quedan.';
  protected readonly textoBajada = 'Sugerido: baja de plan, rige al vencimiento y sin costo.';
  protected readonly textoDeCargos = computed(() => {
    const n = this.cargosPendientes();
    return n === 1 ? '1 cargo' : n + ' cargos';
  });

  /**
   * Política (decisión del usuario, 01/12/2026): subir o agregar rige hoy; bajar o quitar, al
   * vencimiento del período pagado (o hoy si no hay período).
   */
  protected readonly rigeDesdeSugerido = computed(() => {
    const pagadoHasta = this.contratacion()?.pagadoHasta?.slice(0, 10);
    if (this.esSubida() || !pagadoHasta || pagadoHasta <= this.hoyIso) return this.hoyIso;
    return pagadoHasta;
  });

  /** Subir a mitad de período: la diferencia por los días que quedan, sobre meses de 30 días. */
  protected readonly costoSugerido = computed(() => {
    const p = this.preciosDelCambio();
    if (!this.esSubida() || !p || p.actual === null || p.nuevo === null) return 0;
    const desde = new Date(`${this.rigeDesde()}T00:00:00`).getTime();
    const hasta = this.contratacion()?.pagadoHasta;
    if (!hasta) return 0;
    const dias = Math.ceil((new Date(hasta).getTime() - desde) / 86_400_000);
    if (dias <= 0) return 0;
    return Math.round((p.nuevo - p.actual) * (dias / 30) * 100) / 100;
  });

  protected readonly rigeDesde = computed(
    () => this.rigeDesdeElegido() ?? this.rigeDesdeSugerido(),
  );
  protected readonly costo = computed(() => this.costoElegido() ?? String(this.costoSugerido()));
  protected readonly costoNumero = computed(() => {
    const n = Number(this.costo().replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
  });
  protected readonly rigeHoy = computed(() => this.rigeDesde() <= this.hoyIso);
  protected readonly fechaDeRige = computed(() =>
    formatearFecha(new Date(`${this.rigeDesde()}T12:00:00`).toISOString()),
  );

  protected leerAjustes(orgId: number): void {
    this.contratacionDeCentro.getAjustesDeContratacion({ orgId }).subscribe({
      next: (ajustes) => this.ajustes.set(ajustes),
      error: () => this.ajustes.set(null),
    });
  }

  protected cancelarProgramado(): void {
    const orgId = this.centro()?.id;
    if (orgId === undefined || this.cancelandoProgramado()) return;
    this.cancelandoProgramado.set(true);
    this.contratacionDeCentro.cancelarCambioProgramado({ orgId }).subscribe({
      next: () => {
        this.cancelandoProgramado.set(false);
        this.avisos.exito('Cambio programado cancelado');
        this.leerAjustes(orgId);
      },
      error: () => {
        this.cancelandoProgramado.set(false);
        this.avisos.error('No pudimos cancelar el cambio programado');
        this.leerAjustes(orgId);
      },
    });
  }

  protected resolverCargo(cargo: CargoDeSuscripcionResponse, pagado: boolean): void {
    const orgId = this.centro()?.id;
    if (orgId === undefined || cargo.id === undefined || this.resolviendoCargo() !== null) return;
    this.resolviendoCargo.set(cargo.id);
    this.contratacionDeCentro
      .resolverCargoDeSuscripcion({ orgId, cargoId: cargo.id, resolverCargoRequest: { pagado } })
      .subscribe({
        next: () => {
          this.resolviendoCargo.set(null);
          this.avisos.exito(pagado ? 'Cargo registrado como pagado' : 'Cargo anulado');
          this.leerAjustes(orgId);
        },
        error: () => {
          this.resolviendoCargo.set(null);
          this.avisos.error('No pudimos actualizar el cargo');
          this.leerAjustes(orgId);
        },
      });
  }

  protected dolares(valor: number | undefined | null): string {
    if (valor === undefined || valor === null) return '—';
    return `US$ ${valor.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  /** "Cambio de contratación: Inicial → Centro" → las insignias de los dos planes, si se reconocen. */
  protected planesDelCargo(concepto: string | undefined) {
    const partes = concepto?.split(': ')[1]?.split(' → ');
    if (!partes || partes.length !== 2) return null;
    const marca = (nombre: string) => {
      const plan = this.planes().find((p) => nombreVisibleDePlan(p.code, p.name) === nombre);
      return marcaDePlan(plan?.code, nombre);
    };
    return { antes: marca(partes[0]), despues: marca(partes[1]) };
  }

  protected readonly cargosPendientes = computed(
    () => (this.ajustes()?.cargos ?? []).filter((c) => c.estado === 'PENDIENTE').length,
  );

  /** Pestaña del panel: la suscripción, o el historial de cobros en tabla. */
  protected readonly pestanaDelPanel = signal<
    'suscripcion' | 'cobros' | 'datos' | 'administradores' | 'sedes' | 'arca'
  >('suscripcion');
  protected readonly COBROS_POR_PAGINA = 10;
  protected readonly paginaDeCobros = signal(0);
  protected readonly totalPaginasDeCobros = computed(() =>
    Math.max(1, Math.ceil((this.cobros()?.length ?? 0) / this.COBROS_POR_PAGINA)),
  );
  protected readonly cobrosDeLaPagina = computed(() => {
    const desde = this.paginaDeCobros() * this.COBROS_POR_PAGINA;
    return (this.cobros() ?? []).slice(desde, desde + this.COBROS_POR_PAGINA);
  });

  /** Datos (06/12/2026): un cambio de nombre se refleja en la cabecera del panel y en la fila. */
  protected alRenombrar(nombre: string): void {
    const actual = this.centro();
    if (actual) this.centro.set({ ...actual, name: nombre });
    const listado = this.listado();
    this.listar(listado.tipo === 'listo' ? listado.pagina : 0);
  }

  protected verCobros(): void {
    this.paginaDeCobros.set(0);
    this.pestanaDelPanel.set('cobros');
  }

  /** Descuento e importe del cobro manual (01/12/2026): null = el sugerido. */
  protected readonly descuentoElegido = signal<string | null>(null);
  protected readonly importeElegido = signal<string | null>(null);

  /** Precio mensual de lo contratado hoy, de los precios vigentes. */
  protected readonly precioMensualVigente = computed(() => {
    const c = this.contratacion();
    return c
      ? this.precioMensual(planEquivalente(c.planCode), c.servicios ?? [], nivelDeIa(c.adicionales))
      : null;
  });

  /** El escalón de descuento que corresponde a los meses elegidos (el de más meses que entra). */
  protected readonly descuentoSugerido = computed(() => {
    const meses = this.mesesACobrar();
    const escalones = this.precios()?.escalones ?? [];
    return escalones
      .filter((e) => (e.mesesDesde ?? 99) <= meses)
      .reduce((max, e) => Math.max(max, e.porcentaje ?? 0), 0);
  });

  protected readonly descuentoDelCobro = computed(() => {
    const elegido = this.descuentoElegido();
    if (elegido === null) return this.descuentoSugerido();
    const n = Number(elegido.replace(',', '.'));
    return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 0;
  });

  protected readonly importeSugerido = computed(() => {
    const mensual = this.precioMensualVigente();
    if (mensual === null) return null;
    const bruto = mensual * this.mesesACobrar();
    return Math.round(bruto * (1 - this.descuentoDelCobro() / 100) * 100) / 100;
  });

  protected readonly importeDelCobro = computed(() => {
    const elegido = this.importeElegido();
    if (elegido === null) return this.importeSugerido();
    const n = Number(elegido.replace(',', '.'));
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
  });

  /** Cambiar los meses vuelve a sugerir descuento e importe. */
  protected cambiarMesesACobrar(meses: number): void {
    this.mesesACobrar.set(meses);
    this.descuentoElegido.set(null);
    this.importeElegido.set(null);
  }

  /** El último cobro: de él salen el inicio y los meses del período vigente. */
  protected readonly ultimoCobro = computed(
    () => this.cobros()?.find((cobro) => !cobro.anuladoEn) ?? null,
  );
  /**
   * El período pagado vigente: el tramo continuo de cobros que termina en el último (un cobro que
   * arranca donde terminó el anterior lo extiende). Desde el primero del tramo, con la suma de meses.
   */
  protected readonly tramoVigente = computed(() => {
    const vigentes = (this.cobros() ?? []).filter((cobro) => !cobro.anuladoEn);
    if (vigentes.length === 0) return null;
    let desde = vigentes[0].periodoDesde;
    let meses = vigentes[0].meses ?? 0;
    for (const anterior of vigentes.slice(1)) {
      if (anterior.periodoHasta !== desde) break;
      desde = anterior.periodoDesde;
      meses += anterior.meses ?? 0;
    }
    return { desde, meses };
  });

  /** Si el cobro trae importe: en pesos (Mercado Pago) o en dólares (manual). */
  protected tieneImporte(cobro: CobroDeSuscripcionResponse): boolean {
    return (
      (cobro.total !== null && cobro.total !== undefined) ||
      (cobro.totalUsd !== null && cobro.totalUsd !== undefined)
    );
  }

  /** El único que se puede anular: el último vigente y cargado a mano (01/12/2026). */
  protected readonly cobroAnulable = computed(() => {
    const ultimo = this.ultimoCobro();
    return ultimo && ultimo.origen !== 'MERCADO_PAGO' && ultimo.origen !== 'DEBITO_AUTOMATICO'
      ? ultimo.id
      : null;
  });
  protected readonly anulandoCobro = signal<number | null>(null);
  protected readonly motivoDeAnulacion = signal('');
  protected readonly enviandoAnulacion = signal(false);

  protected anularCobro(): void {
    const orgId = this.centro()?.id;
    const cobroId = this.anulandoCobro();
    const motivo = this.motivoDeAnulacion().trim();
    if (orgId === undefined || cobroId === null || !motivo || this.enviandoAnulacion()) return;
    this.enviandoAnulacion.set(true);
    this.plataforma
      .anularCobroDeSuscripcion({ orgId, cobroId, anularCobroRequest: { motivo } })
      .subscribe({
        next: () => {
          this.enviandoAnulacion.set(false);
          this.anulandoCobro.set(null);
          this.motivoDeAnulacion.set('');
          this.avisos.exito('Cobro anulado', {
            descripcion: 'El período pagado volvió al cobro anterior.',
          });
          this.leer();
          this.listar(this.paginaDeCentros()?.pagina ?? 0);
        },
        error: () => {
          this.enviandoAnulacion.set(false);
          this.avisos.error('No pudimos anular el cobro');
          this.leer();
        },
      });
  }
  /** El mismo semáforo de la tabla, para el dato "Vence" del panel. */
  protected readonly urgenciaDelPanel = computed<'pronto' | 'cerca' | 'bien' | null>(() => {
    const c = this.contratacion();
    if (!c || this.enPrueba()) return null;
    const dias = diasRestantes(c.pagadoHasta);
    if (dias === null) return null;
    return dias <= 31 ? 'pronto' : dias <= 62 ? 'cerca' : 'bien';
  });
  /**
   * La situación de cobro del panel con el semáforo: al día pero con un mes o menos, en rojo; con
   * dos meses o menos, en amarillo. Las demás situaciones quedan como las rotula el servidor.
   */
  protected readonly marcaDeCobroDelPanel = computed(() => {
    const situacion = this.contratacion()?.situacionDeCobro;
    const urgencia = this.urgenciaDelPanel();
    if (situacion === 'AL_DIA' || situacion === 'POR_VENCER') {
      if (urgencia === 'pronto')
        return { clase: 'marca-estado--revocada', texto: 'Vence en un mes' };
      if (urgencia === 'cerca')
        return { clase: 'marca-estado--suspendida', texto: 'Vence en dos meses' };
    }
    return marcaDeCobro(situacion);
  });
  /** "Faltan 12 días", "Vence mañana", "Vencido hace 2 días": cuánto le queda al período pagado. */
  protected readonly diasParaVencer = computed(() => {
    const dias = diasRestantes(this.contratacion()?.pagadoHasta);
    if (dias === null) return null;
    if (dias > 1) return `Faltan ${dias} días`;
    if (dias === 1) return 'Vence mañana';
    if (dias === 0) return 'Vence hoy';
    return `Vencido hace ${-dias} ${dias === -1 ? 'día' : 'días'}`;
  });
  protected readonly errorDeHistorial = signal(false);
  protected readonly mesesACobrar = signal(1);
  protected readonly notaDeCobro = signal('');
  protected readonly registrandoCobro = signal(false);
  /** Debito automatico vivo del centro elegido (contrato 0.211.0), o `null`. */
  protected readonly debito = signal<DebitoAutomaticoResponse | null>(null);
  protected readonly cancelandoDebito = signal(false);
  protected readonly confirmandoCancelacionDebito = signal(false);
  protected readonly errorDeDebito = signal<string | null>(null);
  protected readonly errorDeCobro = signal<string | null>(null);
  private pedidoDeCobros: Subscription | null = null;

  /** El filtro de la ultima busqueda enviada: paginar no toma lo que se esta escribiendo. */
  private filtroAplicado: Pick<
    ListPlatformOrganizationsRequestParams,
    'q' | 'status' | 'plan' | 'servicio' | 'ia' | 'nivelIa'
  > = {};

  /** Filtros (01/12/2026): plan, servicio, IA y estado, como combos en la fila del buscador. */
  protected readonly filtroDePlan = signal('');
  protected readonly filtroDeServicio = signal('');
  protected readonly filtroDeIa = signal('');
  protected readonly opcionesDePlan = computed<readonly OpcionDeFiltro[]>(() => [
    { valor: '', etiqueta: 'Todos' },
    ...this.planes().map((p) => ({ valor: p.code ?? '', etiqueta: p.name ?? p.code ?? '' })),
  ]);
  protected readonly opcionesDeServicio: readonly OpcionDeFiltro[] = [
    { valor: '', etiqueta: 'Todos' },
    { valor: 'KINESIOLOGIA', etiqueta: 'Kinesiología' },
    { valor: 'ACTIVIDADES', etiqueta: 'Actividades' },
  ];
  protected readonly opcionesDeIa: readonly OpcionDeFiltro[] = [
    { valor: '', etiqueta: 'Todos' },
    { valor: 'si', etiqueta: 'Con IA' },
    { valor: 'INTEGRADA', etiqueta: 'IA integrada' },
    { valor: 'PROPIA', etiqueta: 'IA con su key' },
    { valor: 'no', etiqueta: 'Sin IA' },
  ];
  protected readonly opcionesDeEstado: readonly OpcionDeFiltro[] = [
    { valor: '', etiqueta: 'Todos' },
    { valor: 'ACTIVA', etiqueta: 'Activa' },
    { valor: 'PRUEBA', etiqueta: 'En prueba' },
    { valor: 'SUSPENDIDA', etiqueta: 'Suspendida' },
    { valor: 'CANCELADA', etiqueta: 'Cancelada' },
  ];
  private pedidoDeListado: Subscription | null = null;
  private pedido: Subscription | null = null;

  protected readonly paginaDeCentros = computed<PaginaDeCentros | null>(() => {
    const listado = this.listado();
    return listado.tipo === 'listo' ? listado : null;
  });
  /** Centros de la página con IA integrada y sin clave cargada (`iaFaltaClave`). */
  protected readonly centrosQueRequierenAtencion = computed(
    () => this.paginaDeCentros()?.centros.filter((c) => c.iaFaltaClave === true).length ?? 0,
  );
  protected readonly errorDeListado = computed(() => {
    const listado = this.listado();
    return listado.tipo === 'error' ? listado.error : null;
  });
  protected readonly contratacion = computed(() => {
    const estado = this.estado();
    return estado.tipo === 'listo' ? estado.contratacion : null;
  });
  protected readonly error = computed(() => {
    const estado = this.estado();
    return estado.tipo === 'error' ? estado.error : null;
  });
  protected readonly enPrueba = computed(() => this.contratacion()?.estado === 'PRUEBA');
  /** Suspendida o cancelada: la contratacion no se cambia desde aca. */
  protected readonly editable = computed(() => {
    const estado = this.contratacion()?.estado;
    return estado === 'PRUEBA' || estado === 'ACTIVA';
  });
  protected readonly dias = computed(() => diasRestantes(this.contratacion()?.pruebaHasta));
  protected readonly pruebaVencida = computed(() => {
    const dias = this.dias();
    return this.enPrueba() && dias !== null && dias <= 0;
  });
  /** El plan vigente no esta entre los ofrecidos del catalogo: hay que elegir uno ofrecido. */
  protected readonly planNoOfrecido = computed(() => {
    const actual = this.contratacion()?.planCode;
    if (actual === undefined) return false;
    const equivalente = planEquivalente(actual);
    return !this.planes().some((p) => p.code === equivalente);
  });
  protected readonly planElegidoOfrecido = computed(() =>
    this.planes().some((p) => p.code === this.planElegido()),
  );
  protected readonly sinServicios = computed(() => this.serviciosElegidos().length === 0);
  /** Lo editado es igual a lo leido: guardar no cambiaria nada. */
  protected readonly sinCambios = computed(() => {
    const c = this.contratacion();
    if (c === null) return true;
    const leidos = [...(c.servicios ?? [])].sort().join();
    const elegidos = [...this.serviciosElegidos()].sort().join();
    return (
      this.planElegido() === planEquivalente(c.planCode) &&
      leidos === elegidos &&
      this.iaElegida() === nivelDeIa(c.adicionales)
    );
  });

  /** Lo que cambia si se guarda, en palabras (01/12/2026): para el aviso antes de guardar. */
  protected readonly cambiosPendientes = computed<readonly string[]>(() => {
    const c = this.contratacion();
    if (c === null || this.sinCambios()) return [];
    const cambios: string[] = [];
    if (this.planElegido() !== planEquivalente(c.planCode)) {
      const nuevo = this.planes().find((p) => p.code === this.planElegido());
      cambios.push(
        `Plan: ${nombreVisibleDePlan(c.planCode, c.planNombre)} → ${nombreVisibleDePlan(nuevo?.code, nuevo?.name)}`,
      );
    }
    const antes = new Set<string>(c.servicios ?? []);
    const despues = new Set<string>(this.serviciosElegidos());
    for (const s of this.servicios) {
      if (!antes.has(s.valor) && despues.has(s.valor)) cambios.push(`Se agrega ${s.etiqueta}`);
      if (antes.has(s.valor) && !despues.has(s.valor)) cambios.push(`Se quita ${s.etiqueta}`);
    }
    const iaAntes = nivelDeIa(c.adicionales);
    if (iaAntes !== this.iaElegida()) {
      cambios.push(`IA: ${TEXTO_NIVEL_DE_IA[iaAntes]} → ${TEXTO_NIVEL_DE_IA[this.iaElegida()]}`);
    }
    return cambios;
  });
  protected readonly hoy = formatearFecha(new Date().toISOString());

  constructor() {
    this.pagos.getPreciosDePlataforma().subscribe({
      next: (precios) => this.precios.set(precios),
      error: () => this.precios.set(null),
    });
    this.catalogoDePlanes.listPlans().subscribe({
      next: (planes) => this.planes.set(planesOfrecidos(planes)),
      error: () => this.planesNoDisponibles.set(true),
    });
  }

  ngOnInit(): void {
    const estado = this.situacion();
    if (estado !== undefined && (ESTADOS_DE_SUSCRIPCION as readonly string[]).includes(estado)) {
      this.filtroDeEstado.set(estado as EstadoDeSuscripcion);
    }
    this.restaurarDesdeUrl();
    const abierto = Number(this.abierto());
    if (this.abierto() && Number.isInteger(abierto) && abierto > 0) {
      this.resumenAbierto.set(abierto);
      this.restaurarFoco = abierto;
    }
    const pagina = Number(this.pagina());
    this.buscar(Number.isInteger(pagina) && pagina > 1 ? pagina - 1 : 0);
    const id = Number(this.org());
    if (this.org() && Number.isInteger(id) && id > 0) {
      this.elegir({ id, name: this.nombre() ?? 'Centro nuevo' });
    }
  }

  /** Centro cuya fila hay que llevar a la vista y enfocar cuando cargue el listado. */
  private restaurarFoco: number | null = null;
  /** Página (desde 0) del último pedido: va a la URL junto con lo demás. */
  private paginaPedida = 0;

  /** Lee de la URL búsqueda, filtros, orden y filas por página (lo que no venga, queda por defecto). */
  private restaurarDesdeUrl(): void {
    if (this.situacion() === 'todos') this.filtroDeEstado.set('');
    this.busqueda.set(this.q() ?? '');
    this.filtroDePlan.set(this.plan() ?? '');
    this.filtroDeServicio.set(this.servicio() ?? '');
    this.filtroDeIa.set(this.ia() ?? '');
    const filas = Number(this.filas());
    if (Number.isInteger(filas) && filas > 0) this.porPagina.set(filas);
    const [columna, direccion] = (this.ordenar() ?? '').split(',');
    if (columna && (direccion === 'asc' || direccion === 'desc')) {
      this.restaurando = true;
      this.orden.ordenarPor(columna);
      if (direccion === 'desc') this.orden.ordenarPor(columna);
      this.restaurando = false;
    }
  }

  /** Escribe en la URL el estado del listado y del panel; lo que vale lo por defecto se borra. */
  private escribirUrl(): void {
    this.urlConEstado().catch(() => undefined);
  }

  private urlConEstado(): Promise<boolean> {
    const estado = this.filtroDeEstado();
    const sort = this.orden.sort();
    const vacioONull = (valor: string) => (valor === '' ? null : valor);
    const queryParams: Record<string, string | number | null> = {
      q: vacioONull(this.filtroAplicado.q ?? ''),
      situacion: estado === 'ACTIVA' ? null : estado === '' ? 'todos' : estado,
      plan: vacioONull(this.filtroDePlan()),
      servicio: vacioONull(this.filtroDeServicio()),
      ia: vacioONull(this.filtroDeIa()),
      ordenar: sort ?? null,
      filas: this.porPagina() === FILAS_POR_PAGINA_INICIAL ? null : this.porPagina(),
      abierto: this.resumenAbierto(),
      pagina: this.paginaPedida > 0 ? this.paginaPedida + 1 : null,
      org: this.centro()?.id ?? null,
      nombre: this.centro()?.name ?? null,
    };
    return this.router.navigate([], {
      queryParams,
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected buscar(pagina = 0): void {
    const q = this.busqueda().trim();
    const status = this.filtroDeEstado();
    const plan = this.filtroDePlan();
    const servicio = this.filtroDeServicio();
    const ia = this.filtroDeIa();
    this.filtroAplicado = {
      ...(q === '' ? {} : { q }),
      ...(status === '' ? {} : { status }),
      ...(plan === '' ? {} : { plan }),
      ...(servicio === 'KINESIOLOGIA' || servicio === 'ACTIVIDADES' ? { servicio } : {}),
      ...(ia === 'si' || ia === 'no' ? { ia: ia === 'si' } : {}),
      // El nivel lo filtra el servidor, para que paginado y total sean los reales.
      ...(ia === 'INTEGRADA' || ia === 'PROPIA' ? { nivelIa: ia } : {}),
    };
    this.hayFiltros.set(q !== '' || status !== '' || plan !== '' || servicio !== '' || ia !== '');
    this.listar(pagina);
  }

  /** El estado esta a la vista y es el unico filtro: aplica apenas cambia, con el texto escrito. */
  protected cambiarEstado(valor: string): void {
    this.filtroDeEstado.set(
      (ESTADOS_DE_SUSCRIPCION as readonly string[]).includes(valor)
        ? (valor as EstadoDeSuscripcion)
        : '',
    );
    this.buscar();
  }

  /** Un filtro cambió: aplica enseguida, con el texto escrito. */
  protected filtrar(filtro: 'plan' | 'servicio' | 'ia', valor: string): void {
    ({ plan: this.filtroDePlan, servicio: this.filtroDeServicio, ia: this.filtroDeIa })[filtro].set(
      valor,
    );
    this.buscar();
  }

  /** "Limpiar filtros": sin texto ni estado, todos los centros desde la primera pagina. */
  protected limpiarFiltros(): void {
    this.busqueda.set('');
    this.filtroDeEstado.set('');
    this.filtroDePlan.set('');
    this.filtroDeServicio.set('');
    this.filtroDeIa.set('');
    this.buscar();
  }

  /** Otro tamaño de pagina: vuelve a la primera con el filtro ya aplicado. */
  protected cambiarPorPagina(cantidad: number): void {
    this.porPagina.set(cantidad);
    this.listar(0);
  }

  protected irAPagina(pagina: number): void {
    this.listar(pagina);
  }

  protected elegir(centro: CentroElegido): void {
    if (centro.id === undefined) return;
    this.centro.set(centro);
    this.pestanaDelPanel.set('suscripcion');
    this.errorCambio.set(null);
    this.limpiarCobro();
    this.escribirUrl();
    this.leer();
    this.leerDebito(centro.id);
  }

  /** Organización con el resumen desplegado debajo de su fila (una a la vez). */
  protected readonly resumenAbierto = signal<number | null>(null);

  protected alternarResumen(orgId: number | undefined): void {
    if (orgId === undefined) return;
    this.resumenAbierto.update((actual) => (actual === orgId ? null : orgId));
    this.escribirUrl();
  }

  /** Clic en cualquier parte de la fila: despliega o cierra, salvo en otro botón o enlace. */
  protected clicEnFila(evento: MouseEvent, orgId: number | undefined): void {
    if ((evento.target as Element | null)?.closest('button, a')) return;
    this.alternarResumen(orgId);
  }

  /** Esc con el foco en la fila desplegada: la cierra y devuelve el foco al botón del nombre. */
  protected cerrarResumen(evento: Event, orgId: number | undefined): void {
    if (orgId === undefined || this.resumenAbierto() !== orgId) return;
    evento.stopPropagation();
    this.resumenAbierto.set(null);
    this.escribirUrl();
    this.host.nativeElement
      .querySelector<HTMLButtonElement>(`button[data-resumen-de="${orgId}"]`)
      ?.focus();
  }

  /** Atajo de un bloque del resumen: abre "Gestionar" de ese centro en la pestaña pedida. */
  protected abrirGestion(centro: CentroElegido, seccion: SeccionDelPanel): void {
    if (seccion === 'ia') {
      this.irALaIa(centro);
      return;
    }
    this.elegir(centro);
    if (seccion === 'cobros') this.verCobros();
    else this.pestanaDelPanel.set(seccion);
  }

  /**
   * La IA tiene pantalla propia. Antes de salir, la URL del listado queda con `abierto=<id>`: así
   * "Volver" (o el botón atrás) regresa con el acordeón de ese centro desplegado.
   */
  private irALaIa(centro: CentroElegido): void {
    if (centro.id === undefined) return;
    const orgId = centro.id;
    this.resumenAbierto.set(orgId);
    this.urlConEstado().then(() =>
      this.router.navigate([rutaIaDeCentro(orgId)], {
        queryParams: { nombre: centro.name ?? null },
      }),
    );
  }

  protected importe(monto: number | undefined): string {
    return `$ ${formatearImporte(monto ?? 0)}`;
  }

  private leerDebito(orgId: number): void {
    this.debito.set(null);
    this.errorDeDebito.set(null);
    this.confirmandoCancelacionDebito.set(false);
    this.pagos.verDebitoAutomaticoDePlataforma({ orgId }).subscribe({
      next: (d) => {
        if (this.centro()?.id === orgId) this.debito.set(d);
      },
      error: () => undefined, // 404: sin debito vivo
    });
  }

  protected cancelarDebito(): void {
    const orgId = this.centro()?.id;
    if (orgId === undefined || this.cancelandoDebito()) return;
    this.cancelandoDebito.set(true);
    this.errorDeDebito.set(null);
    this.pagos.cancelarDebitoAutomaticoDePlataforma({ orgId }).subscribe({
      next: () => {
        this.cancelandoDebito.set(false);
        this.confirmandoCancelacionDebito.set(false);
        this.debito.set(null);
      },
      error: (e: unknown) => {
        this.cancelandoDebito.set(false);
        this.errorDeDebito.set(e instanceof Error ? e.message : 'No pudimos cancelar el débito.');
      },
    });
  }

  /** Cierra el panel: descarta la lectura en vuelo y el resultado. */
  protected cerrarSuscripcion(): void {
    this.pedido?.unsubscribe();
    this.pedidoDeCobros?.unsubscribe();
    this.centro.set(null);
    this.estado.set({ tipo: 'inicial' });
    this.errorCambio.set(null);
    this.limpiarCobro();
    this.escribirUrl();
  }

  protected esElegido(centro: PlatformOrganizationResponse): boolean {
    return centro.id !== undefined && centro.id === this.centro()?.id;
  }

  /** Estado de la fila: una prueba con el plazo cumplido se rotula vencida (solo lectura). */
  protected marcaDeFila(centro: PlatformOrganizationResponse): MarcaDeEstado {
    const dias = diasRestantes(centro.pruebaHasta);
    return marcaDeSuscripcion(
      centro.status,
      centro.status === 'PRUEBA' && dias !== null && dias <= 0,
    );
  }

  /**
   * El plazo que corre para el centro: el de la prueba gratis o, fuera de prueba, el del periodo
   * pagado (cobro mensual). Sin control de cobro, una raya.
   */
  protected plazoDeFila(centro: PlatformOrganizationResponse): string {
    if (centro.status === 'PRUEBA') {
      const dias = diasRestantes(centro.pruebaHasta);
      if (dias === null) return '—';
      if (dias <= 0) return 'Prueba vencida';
      return dias === 1 ? 'Prueba: termina mañana' : `Prueba: quedan ${dias} días`;
    }
    switch (centro.situacionDeCobro) {
      case 'AL_DIA': {
        const dias = Math.max(0, diasRestantes(centro.pagadoHasta) ?? 0);
        return `Faltan ${dias} días`;
      }
      case 'POR_VENCER': {
        const dias = Math.max(0, diasRestantes(centro.pagadoHasta) ?? 0);
        return dias <= 1 ? 'Vence mañana' : `Vence en ${dias} días`;
      }
      case 'SIN_CONTROL':
      case undefined:
        return '—';
      default:
        return marcaDeCobro(centro.situacionDeCobro).texto;
    }
  }

  /**
   * Cuánto apura el vencimiento (01/12/2026): falta un mes o menos → 'pronto' (fila roja), dos meses
   * o menos → 'cerca' (fila amarilla). Mira el fin del período pagado.
   */
  protected urgenciaDeFila(centro: PlatformOrganizationResponse): 'pronto' | 'cerca' | null {
    // La prueba dura 30 días: pintarla siempre de rojo no diría nada. Sólo el período pagado.
    if (centro.status === 'PRUEBA') return null;
    const dias = diasRestantes(centro.pagadoHasta);
    if (dias === null) return null;
    if (dias <= 31) return 'pronto';
    if (dias <= 62) return 'cerca';
    return null;
  }

  /**
   * El período de la fila, para leer de un vistazo cuánto dura y entre qué fechas (01/12/2026): la
   * prueba gratis desde el alta, o el período pagado del último cobro con sus meses.
   */
  protected periodoDeFila(
    centro: PlatformOrganizationResponse,
  ): { meses: string; desde: string; hasta: string } | null {
    if (centro.status === 'PRUEBA' && centro.pruebaHasta) {
      return {
        meses: 'Prueba',
        desde: this.fechaDeFin(centro.createdAt),
        hasta: this.fechaDeFin(centro.pruebaHasta),
      };
    }
    if (!centro.pagadoHasta) return null;
    return {
      meses: centro.mesesDelPeriodo ? String(centro.mesesDelPeriodo) : '—',
      desde: centro.periodoDesde ? this.fechaDeFin(centro.periodoDesde) : '—',
      hasta: this.fechaDeFin(centro.pagadoHasta),
    };
  }

  /** "Faltan 90 días" → el número aparte, para destacarlo; sin número, todo en `antes`. */
  protected partesDelPlazo(texto: string): { antes: string; numero: string; despues: string } {
    const partes = /^(\D*)(\d+)(.*)$/.exec(texto);
    return partes
      ? { antes: partes[1], numero: partes[2], despues: partes[3] }
      : { antes: texto, numero: '', despues: '' };
  }

  /** Insignia del plan de la fila: PB, PI o PP, con el nombre en el globo. */
  protected planDeFila(centro: PlatformOrganizationResponse): MarcaDePlan {
    const delCatalogo = this.planes().find((p) => p.code === centro.planCode)?.name;
    return marcaDePlan(centro.planCode, centro.planName ?? delCatalogo);
  }

  protected fechaDeFin(instante: string | undefined): string {
    return formatearFecha(instante) || '—';
  }

  protected alternarServicio(servicio: Servicio, elegido: boolean): void {
    this.serviciosElegidos.update((actuales) =>
      elegido
        ? [...actuales.filter((s) => s !== servicio), servicio]
        : actuales.filter((s) => s !== servicio),
    );
  }

  protected servicioElegido(servicio: Servicio): boolean {
    return this.serviciosElegidos().includes(servicio);
  }

  /** Guarda lo editado; con `contratar`, ademas pasa la prueba a contrato. */
  protected guardar(contratar: boolean): void {
    const orgId = this.centro()?.id;
    const c = this.contratacion();
    const planCode = this.planElegido();
    if (
      orgId === undefined ||
      c?.version === undefined ||
      !this.planElegidoOfrecido() ||
      this.sinServicios() ||
      this.enviando() ||
      (!contratar && this.sinCambios())
    ) {
      return;
    }
    this.enviando.set(true);
    this.errorCambio.set(null);
    const nombre = this.centro()?.name ?? 'El centro';
    this.contratacionDeCentro
      .updateContratacionDeCentro({
        orgId,
        updateContratacionRequest: {
          planCode,
          servicios: SERVICIOS.filter((s) => this.servicioElegido(s.valor)).map(
            (s) => s.valor as UpdateContratacionRequestServiciosEnum,
          ),
          adicionales: adicionalesDeNivel(
            this.iaElegida(),
          ) as UpdateContratacionRequestAdicionalesEnum[],
          contratar,
          version: c.version,
          ...(this.rigeHoy()
            ? {}
            : { rigeDesde: new Date(`${this.rigeDesde()}T00:00:00`).toISOString() }),
          ...(this.costoNumero() > 0 ? { costo: this.costoNumero() } : {}),
        },
      })
      .subscribe({
        next: (actualizada) => {
          this.enviando.set(false);
          const programado = !this.rigeHoy() && !contratar;
          this.avisos.exito(
            contratar
              ? 'Pasó a contrato'
              : programado
                ? 'Cambio programado'
                : 'Contratación guardada',
            {
              descripcion: contratar
                ? `${nombre} dejó la prueba: la suscripción está activa.`
                : programado
                  ? `${nombre}: rige desde el ${this.fechaDeRige()}.`
                  : `${nombre}: plan ${nombreVisibleDePlan(actualizada.planCode, actualizada.planNombre)}, ${serviciosEnTexto(
                      actualizada.servicios,
                    )}.`,
            },
          );
          this.mostrar(actualizada);
          // El listado muestra plan y estado: se relee la pagina en la que estaba.
          this.listar(this.paginaDeCentros()?.pagina ?? 0);
        },
        error: (error: unknown) => {
          this.enviando.set(false);
          const traducido = traducirErrorContratacion(error, 'contratacion');
          this.errorCambio.set(traducido.mensaje);
          if (traducido.causa === 'conflicto') this.leer();
        },
      });
  }

  /**
   * Registra el pago de `mesesACobrar` meses. No lleva clave de idempotencia: el boton se apaga
   * mientras viaja, y despues se relee la contratacion para mostrar el nuevo `pagadoHasta`.
   */
  protected registrarCobro(): void {
    const orgId = this.centro()?.id;
    const meses = this.mesesACobrar();
    if (orgId === undefined || this.registrandoCobro() || meses < 1 || meses > 12) return;
    const nota = this.notaDeCobro().trim();
    this.registrandoCobro.set(true);
    this.errorDeCobro.set(null);
    const nombre = this.centro()?.name ?? 'El centro';
    this.plataforma
      .registrarCobroDeSuscripcion({
        orgId,
        registrarCobroRequest: {
          meses,
          ...(nota === '' ? {} : { nota }),
          ...(this.importeDelCobro() === null ? {} : { totalUsd: this.importeDelCobro() ?? 0 }),
          descuentoPorcentaje: this.descuentoDelCobro(),
        },
      })
      .subscribe({
        next: (cobro) => {
          this.registrandoCobro.set(false);
          this.avisos.exito('Cobro registrado', {
            descripcion: `${nombre} queda pagado hasta el ${this.fechaDeFin(cobro.periodoHasta)}.`,
          });
          this.limpiarCobro();
          this.leer();
          this.listar(this.paginaDeCentros()?.pagina ?? 0);
        },
        error: (error: unknown) => {
          this.registrandoCobro.set(false);
          const traducido = traducirErrorSuscripcion(error);
          this.errorDeCobro.set(
            traducido.causa === 'suspendida'
              ? 'La suscripción está suspendida o cancelada: reactivala antes de registrar el cobro.'
              : traducido.mensaje,
          );
        },
      });
  }

  /** "3 meses · del 01/11/2026 al 01/02/2027". */
  protected periodoDeCobro(cobro: CobroDeSuscripcionResponse): string {
    const meses = cobro.meses === 1 ? '1 mes' : `${cobro.meses ?? '?'} meses`;
    return `${meses} · del ${this.fechaDeFin(cobro.periodoDesde)} al ${this.fechaDeFin(cobro.periodoHasta)}`;
  }

  /** "Mercado Pago", "Débito automático" o "Manual": de dónde vino el cobro. */
  protected origenDeCobro(cobro: CobroDeSuscripcionResponse): string {
    if (cobro.origen === 'DEBITO_AUTOMATICO') return 'Débito automático';
    return cobro.origen === 'MERCADO_PAGO' ? 'Mercado Pago' : 'Manual';
  }

  /** "$ 30.000,00 IVA incluido" cuando el cobro lo informa (los manuales no tienen total). */
  protected totalDeCobro(cobro: CobroDeSuscripcionResponse): string {
    if ((cobro.total === null || cobro.total === undefined) && cobro.totalUsd !== undefined) {
      const descuento = cobro.descuentoPorcentaje ? ` (−${cobro.descuentoPorcentaje} %)` : '';
      return this.dolares(cobro.totalUsd) + descuento;
    }
    return `$ ${formatearImporte(cobro.total)} IVA incluido`;
  }

  private leerCobros(orgId: number): void {
    this.cobros.set(null);
    this.errorDeHistorial.set(false);
    this.pedidoDeCobros?.unsubscribe();
    this.pedidoDeCobros = this.plataforma.listCobrosDeSuscripcion({ orgId }).subscribe({
      next: (cobros) => this.cobros.set(cobros),
      error: () => this.errorDeHistorial.set(true),
    });
  }

  private limpiarCobro(): void {
    this.mesesACobrar.set(1);
    this.notaDeCobro.set('');
    this.errorDeCobro.set(null);
  }

  protected nombreDePlan(codigo: string | undefined): string {
    if (!codigo) return 'sin plan';
    return this.planes().find((p) => p.code === codigo)?.name ?? codigo;
  }

  private listar(pagina: number): void {
    this.paginaPedida = pagina;
    this.escribirUrl();
    this.listado.set({ tipo: 'cargando' });
    this.pedidoDeListado?.unsubscribe();
    this.pedidoDeListado = this.plataforma
      .listPlatformOrganizations({
        ...this.filtroAplicado,
        sort: this.orden.sort(),
        page: pagina,
        size: this.porPagina(),
      })
      .subscribe({
        next: (respuesta) => {
          const centros = respuesta.content ?? [];
          this.listado.set({
            tipo: 'listo',
            centros,
            pagina: respuesta.page ?? pagina,
            totalPaginas: respuesta.totalPages ?? 1,
            total: respuesta.totalElements ?? centros.length,
          });
          this.llevarAlCentroRestaurado(centros);
        },
        error: (error: unknown) =>
          this.listado.set({ tipo: 'error', error: traducirErrorSuscripcion(error) }),
      });
  }

  /** Vuelta a un listado con `abierto`: lleva su fila a la vista y enfoca el botón de su nombre (una sola vez). */
  private llevarAlCentroRestaurado(centros: readonly PlatformOrganizationResponse[]): void {
    const id = this.restaurarFoco;
    if (id === null) return;
    this.restaurarFoco = null;
    if (!centros.some((c) => c.id === id)) return;
    afterNextRender(
      () => {
        const boton = this.host.nativeElement.querySelector<HTMLButtonElement>(
          `button[data-resumen-de="${id}"]`,
        );
        boton?.closest('tr')?.scrollIntoView?.({ block: 'center' });
        boton?.focus();
      },
      { injector: this.injector },
    );
  }

  protected leer(): void {
    const orgId = this.centro()?.id;
    if (orgId === undefined) return;
    this.estado.set({ tipo: 'cargando' });
    this.leerCobros(orgId);
    this.pedido?.unsubscribe();
    this.pedido = this.contratacionDeCentro
      .getContratacionDeCentroEnPlataforma({ orgId })
      .subscribe({
        next: (contratacion) => this.mostrar(contratacion),
        error: (error: unknown) =>
          this.estado.set({
            tipo: 'error',
            error: traducirErrorContratacion(error, 'contratacion'),
          }),
      });
  }

  private mostrar(contratacion: ContratacionResponse): void {
    this.estado.set({ tipo: 'listo', contratacion });
    this.planElegido.set(planEquivalente(contratacion.planCode));
    this.serviciosElegidos.set([...(contratacion.servicios ?? [])]);
    this.iaElegida.set(nivelDeIa(contratacion.adicionales));
    this.rigeDesdeElegido.set(null);
    this.costoElegido.set(null);
    const orgId = this.centro()?.id;
    if (orgId !== undefined) this.leerAjustes(orgId);
  }
}
