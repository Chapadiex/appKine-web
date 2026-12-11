import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

import { ReporteDisponible } from '../../../../api/generated/model/reporte-disponible';
import { ReporteResponse } from '../../../../api/generated/model/reporte-response';
import { SerieDeIndicadorDeReporte } from '../../../../api/generated/model/serie-de-indicador-de-reporte';
import { SerieDeReporte } from '../../../../api/generated/model/serie-de-reporte';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import { FiltrosRapidos } from '../../../../shared/components/filtros-rapidos/filtros-rapidos';
import {
  BarraDeGrafico,
  GraficoDeBarras,
} from '../../../../shared/components/grafico-de-barras/grafico-de-barras';
import { Pestanas } from '../../../../shared/components/pestanas/pestanas';
import {
  PestanaInterna,
  PestanasInternas,
} from '../../../../shared/components/pestanas-internas/pestanas-internas';
import { guardarComoArchivo, nombreDelEncabezado } from '../../../../shared/utils/descarga';
import { BarraApilada } from '../../components/barra-apilada/barra-apilada';
import { GraficoDeBarrasAgrupadas } from '../../components/grafico-de-barras-agrupadas/grafico-de-barras-agrupadas';
import { BarrasHorizontales } from '../../components/barras-horizontales/barras-horizontales';
import { TablaDeDetalle } from '../../components/tabla-de-detalle/tabla-de-detalle';
import { ReportesApi } from '../../services/reportes-api';
import {
  ETIQUETA_PESTANAS_DE_ECONOMIA,
  pestanasDeEconomia,
} from '../../models/pestanas-de-economia';
import { ErrorReporte, errorSinContexto, traducirErrorReporte } from '../../models/reporte-errors';
import {
  ADVERTENCIA_ACTIVIDAD_PROPIA,
  ATAJOS_DE_PERIODO,
  AtajoDePeriodo,
  CodigoDeReporte,
  MAXIMO_DIAS_DE_REPORTE,
  REPORTES,
  agruparReportes,
  agrupacionDeSerie,
  diaCorto,
  esCodigoDeReporte,
  faltaParaVer,
  fechaEnPalabras,
  nombreDeArchivo,
  nombreDeReporte,
  permisoQueFalta,
  problemaDelRango,
  rangoDelAtajo,
  reporteInicial,
  reportesAlAlcance,
  valorDeSerie,
} from '../../models/reportes';
import { etiquetaClara, tituloClaro } from '../../models/textos-claros';
import { Origen, armarVista, seccionesIgnoradas } from '../../models/vista-de-reporte';
import { combinarSeries } from '../../models/evolucion';

type EstadoReporte =
  | { readonly tipo: 'inicial' }
  | { readonly tipo: 'cargando' }
  /** Un reporte con datos clinicos espera el "Ver reporte": consultarlo queda auditado. */
  | { readonly tipo: 'clinico' }
  | { readonly tipo: 'listo'; readonly reporte: ReporteResponse }
  | { readonly tipo: 'error'; readonly error: ErrorReporte };

/** La serie del grafico (DP-45). Se pide despues del reporte y su fallo no lo tapa. */
type EstadoSerie =
  | { readonly tipo: 'nada' }
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'lista'; readonly serie: SerieDeReporte }
  | { readonly tipo: 'error'; readonly error: ErrorReporte };

/**
 * Los reportes con secciones clinicas segun la api (sesiones, casos y continuidad declaran
 * `esClinica()`): la respuesta de reserva mientras el catalogo de la sede no llego.
 */
const REPORTES_CLINICOS: ReadonlySet<string> = new Set(['OPERATIVO', 'CLINICO', 'CONTINUIDAD']);

/** Una pestaña que es solo el grafico de evolucion. */
function esDeEvolucion(pestana: { readonly bloques: readonly { readonly tipo: string }[] }) {
  return pestana.bloques.every((b) => b.tipo === 'evolucion');
}

/** Un grafico de la pestaña Evolucion, ya armado. */
interface GraficoDeEvolucion {
  readonly clave: string;
  readonly etiqueta: string;
  readonly total: string;
  readonly barras: readonly BarraDeGrafico[];
  readonly descripcion: string;
}

/**
 * Reportes de la sede (M23, RF-M23-001 a 010), rediseñada el 10/12/2026 sobre el mockup aprobado
 * (`local/rediseno-reportes/diseno-reportes.dc.html`).
 *
 * <p><b>Una sola pantalla, sin boton "Generar".</b> Se elige el reporte y un periodo (atajos o
 * "Otro…" con las dos fechas) y el reporte se pide solo. Un pedido se manda una vez por
 * combinacion de sede, reporte y periodo (`ultimoPedido`), nunca con un periodo invalido, y el que
 * queda en vuelo se cancela al pedir otro: la respuesta vieja no puede pisar a la nueva.
 *
 * <p><b>Arriba, cuatro numeros grandes; abajo, una pestaña por tema</b>, segun la configuracion por
 * clave de `vista-de-reporte.ts`. Lo que la configuracion no ubica cae en una pestaña con el titulo
 * de su seccion: ningun numero de la api se pierde.
 *
 * <p>Lo que la pantalla no puede callar, igual que antes: lo omitido por permiso (`omitidas` llega
 * en vez de un 403), el recorte a la actividad propia (DP-15) y de donde sale cada numero —en el
 * "?" para los cuatro grandes y en "¿De dónde sale cada número?" al pie de cada pestaña—.
 *
 * <p>No hay totales ni porcentajes armados aca: la pantalla no suma nada que el backend no haya
 * sumado. El grafico de evolucion dibuja cada indicador en su propio lienzo.
 */
@Component({
  selector: 'app-reportes-page',
  imports: [
    Pestanas,
    PestanasInternas,
    CabeceraDePagina,
    Ayuda,
    FiltrosRapidos,
    GraficoDeBarras,
    GraficoDeBarrasAgrupadas,
    BarraApilada,
    BarrasHorizontales,
    RouterLink,
    Alerta,
    TablaDeDetalle,
  ],
  templateUrl: './reportes-page.html',
  styleUrl: '../../reporting.css',
})
export class ReportesPage {
  protected readonly pestanasDeEconomia = pestanasDeEconomia(inject(PermissionsStore));
  protected readonly etiquetaDePestanas = ETIQUETA_PESTANAS_DE_ECONOMIA;

  private readonly api = inject(ReportesApi);
  private readonly avisos = inject(AvisosStore);
  private readonly diaDeLaSede = inject(DiaDeLaSede);
  private readonly tenantContext = inject(TenantContextStore);
  private readonly permisos = inject(PermissionsStore);
  /** Al salir de la pantalla no sigue nada en vuelo: ni un reporte clinico ni su serie. */
  private readonly destroyRef = inject(DestroyRef);

  protected readonly maximoDias = MAXIMO_DIAS_DE_REPORTE;
  protected readonly atajos = ATAJOS_DE_PERIODO;
  protected readonly fecha = fechaEnPalabras;
  protected readonly faltaParaVer = faltaParaVer;
  protected readonly nombreDeReporte = nombreDeReporte;
  protected readonly tituloDeSeccion = tituloClaro;

  // --- Lo elegido -----------------------------------------------------------------------------

  /** `?reporte=CLINICO`: el reporte con que se abre la pantalla. Uno clinico espera igual. */
  readonly reporte = input<string | undefined>();

  protected readonly catalogo = signal<readonly ReporteDisponible[]>([]);
  /** El catalogo de la sede: hasta que llega no se elige ni se pide ningun reporte. */
  private readonly estadoDelCatalogo = signal<'cargando' | 'listo' | 'fallo'>('cargando');
  /**
   * Los permisos se vuelven a leer al abrir la pantalla y al cambiar de sede: un permiso que se
   * otorgo despues de la primera carga tiene que contar para la compuerta clinica. Si no se
   * pudieron leer, se ofrece todo, cada seccion clinica cuenta como visible y el servidor decide.
   */
  private readonly permisosLeidos = signal<'cargando' | 'listos' | 'fallo'>('cargando');

  /** Lo que la pantalla sabe de los permisos, para decidir que reportes y secciones se ven. */
  private readonly lector = computed(() => {
    const cargados = this.permisosLeidos() === 'listos' && this.permisos.cargados();
    this.permisos.permisos();
    return {
      cargados,
      tiene: (p: string) => this.permisos.tiene(p),
      soloPropio: (p: string) => this.permisos.soloPropio(p),
    };
  });

  /** Cada reporte del catalogo: si el actor puede ver algo y si eso es clinico. */
  private readonly alcance = computed(() =>
    reportesAlAlcance(
      this.catalogo().map((r) => {
        const ignoradas = seccionesIgnoradas(r.reporte);
        return { ...r, secciones: r.secciones?.filter((s) => !ignoradas.has(s.seccion ?? '')) };
      }),
      this.lector(),
    ),
  );

  /** El catalogo y los permisos ya se leyeron (o fallaron): se puede elegir el reporte. */
  private readonly listoParaElegir = computed(
    () => this.estadoDelCatalogo() !== 'cargando' && this.permisosLeidos() !== 'cargando',
  );

  /**
   * El reporte con que se abre, o `null` mientras no se sabe (sin catalogo, o sin permisos) o si
   * no hay ninguno visible. Sin catalogo, el Economico, para no dejar la pantalla vacia.
   */
  private readonly inicial = computed<CodigoDeReporte | null>(() => {
    if (!this.listoParaElegir()) {
      return null;
    }
    return this.estadoDelCatalogo() === 'fallo' ? 'ECONOMICO' : reporteInicial(this.alcance());
  });

  /** El catalogo llego y el actor no puede ver ninguno de sus reportes: no se pide nada. */
  protected readonly ningunoVisible = computed(
    () => this.estadoDelCatalogo() === 'listo' && this.listoParaElegir() && this.inicial() === null,
  );

  /**
   * `?reporte=` trae uno que el actor no puede ver: se abre el inicial y se avisa, hasta que la
   * persona elige otro reporte.
   */
  protected readonly avisoDeRuta = computed(() => this.rutaSinPermiso() && !this.eligioOtro());
  private readonly eligioOtro = signal(false);

  private readonly rutaSinPermiso = computed(() => {
    const deLaRuta = this.reporte();
    return (
      esCodigoDeReporte(deLaRuta) &&
      this.inicial() !== null &&
      this.alcance().some((r) => r.codigo === deLaRuta && !r.visible)
    );
  });

  /**
   * Al entrar, el inicial de la regla de arriba: visible y sin datos clinicos, asi que pedirlo no
   * deja rastro de auditoria. Si la ruta trae otro visible, se respeta (y si es clinico, espera el
   * "Ver reporte").
   */
  protected readonly reporteElegido = linkedSignal<CodigoDeReporte | null>(() => {
    const inicial = this.inicial();
    if (inicial === null) {
      return null;
    }
    const deLaRuta = this.reporte();
    return esCodigoDeReporte(deLaRuta) && !this.rutaSinPermiso() ? deLaRuta : inicial;
  });
  protected readonly atajo = signal<AtajoDePeriodo>('mes');
  /** Lo que se escribe en Desde y Hasta de "Otro…". No pide nada hasta "Aplicar". */
  protected readonly borradorDesde = signal('');
  protected readonly borradorHasta = signal('');
  /** El periodo de "Otro…" ya aplicado. */
  private readonly aplicado = signal({ desde: '', hasta: '' });
  /** Lo que esta mal de las fechas escritas, al tocar "Aplicar". */
  private readonly errorDeAplicar = signal<string | null>(null);

  /**
   * Cada toque de un atajo: "hoy" se vuelve a leer, asi que con la pantalla abierta pasada la
   * medianoche "Este mes" cuenta desde el dia nuevo.
   */
  private readonly toqueDeAtajo = signal(0);

  /** El periodo pedido. Los atajos se cuentan desde el hoy de la sede, que puede corregirse solo. */
  protected readonly rango = computed(() => {
    const atajo = this.atajo();
    this.toqueDeAtajo();
    return atajo === 'otro' ? this.aplicado() : rangoDelAtajo(atajo, this.diaDeLaSede.hoy());
  });

  /**
   * Lo escrito en "Otro…" no es lo que esta a la vista: se escribio sin "Aplicar", o "Aplicar"
   * rechazo las fechas. Los numeros siguen siendo los del periodo de "Mostrando".
   */
  protected readonly sinAplicar = computed(() => {
    const aplicado = this.aplicado();
    return (
      this.atajo() === 'otro' &&
      (this.borradorDesde() !== aplicado.desde || this.borradorHasta() !== aplicado.hasta)
    );
  });

  /**
   * Si el reporte elegido tiene alguna seccion clinica que el actor puede ver: generarlo escribe un
   * evento de auditoria (AKINE-04.01), asi que no se pide solo.
   *
   * <p>Es la compuerta, y es conservadora. Lo clinico lo dice el catalogo (`clinica` por seccion) y
   * una seccion solo deja de contar si el catalogo le pide un `permisoRequerido` que los permisos
   * recien leidos no tienen. No cuenta la inferencia de la actividad propia
   * (`SECCIONES_CON_ACTIVIDAD_PROPIA`), que sirve para ofrecer reportes pero no es de la api. Sin
   * catalogo, sin secciones declaradas o sin permisos leidos, la lista conocida de la api.
   */
  protected readonly esClinico = computed(() => {
    const codigo = this.reporteElegido();
    if (codigo === null) {
      return false;
    }
    const secciones = this.catalogo().find((r) => r.reporte === codigo)?.secciones ?? [];
    if (secciones.length === 0) {
      return REPORTES_CLINICOS.has(codigo);
    }
    const lector = this.lector();
    return secciones.some(
      (s) =>
        s.clinica === true &&
        !(lector.cargados && s.permisoRequerido && !lector.tiene(s.permisoRequerido)),
    );
  });

  /** El reporte elegido espera "Ver reporte" en esta sede. */
  private esperaConfirmacion(epoca: number, reporte: CodigoDeReporte | null): boolean {
    return this.esClinico() && this.clinicoConfirmado() !== `${epoca}|${reporte}`;
  }

  /** `epoca|reporte` del reporte clinico que se confirmo con "Ver reporte". */
  private readonly clinicoConfirmado = signal<string | null>(null);

  /**
   * Reportes que se ofrecen: los del catalogo que el actor puede ver (alguna seccion con permiso),
   * en su orden; sin catalogo, los nueve.
   */
  protected readonly opciones = computed(() => {
    const visibles = this.alcance()
      .filter((r) => r.visible)
      .map((r) => r.codigo);
    if (this.catalogo().length === 0) {
      return REPORTES;
    }
    return visibles
      .map((codigo) => REPORTES.find((r) => r.codigo === codigo))
      .filter((r): r is (typeof REPORTES)[number] => r !== undefined);
  });

  /** Los reportes ofrecidos, en los grupos del desplegable. */
  protected readonly gruposDeOpciones = computed(() => agruparReportes(this.opciones()));

  /**
   * Secciones del reporte elegido, de antemano, con el permiso que cada una pide. Sin las que la
   * pantalla no dibuja en ese reporte (`seccionesIgnoradas`): el "?" no nombra una pestaña que no
   * existe.
   */
  protected readonly seccionesPrevistas = computed(() => {
    const codigo = this.reporteElegido();
    const elegido = this.catalogo().find((r) => r.reporte === codigo);
    const ignoradas = seccionesIgnoradas(codigo ?? '');
    const lector = this.lector();
    return (elegido?.secciones ?? [])
      .filter((s) => !ignoradas.has(s.seccion ?? ''))
      .map((s) => {
        const falta = permisoQueFalta(s, lector);
        return {
          ...s,
          titulo: tituloClaro(s.seccion, s.titulo),
          faltaPermiso: falta !== null,
          permisoQueFalta: falta,
        };
      });
  });

  // --- El reporte -----------------------------------------------------------------------------

  protected readonly estado = signal<EstadoReporte>({ tipo: 'inicial' });
  protected readonly exportando = signal(false);
  private pedidoDeReporte: Subscription | null = null;
  /** `epoca|reporte|desde|hasta` del ultimo pedido: el mismo no se repite. */
  private ultimoPedido: string | null = null;

  protected readonly reporteListo = computed(() => {
    const actual = this.estado();
    return actual.tipo === 'listo' ? actual.reporte : null;
  });
  protected readonly error = computed(() => {
    const actual = this.estado();
    return actual.tipo === 'error' ? actual.error : null;
  });
  protected readonly vista = computed(() => {
    const reporte = this.reporteListo();
    return reporte === null ? null : armarVista(reporte);
  });

  /** Lo que esta mal del periodo, se haya visto aca o lo haya rechazado el servidor (UX-12). */
  protected readonly errorDeRango = computed(() => {
    const delServidor = this.error();
    return (
      this.errorDeAplicar() ??
      (delServidor?.causa === 'rango-invalido' ? delServidor.mensaje : null)
    );
  });

  /** "Ves solo tu propia actividad", si el reporte tiene algo a la vista que recortar. */
  protected readonly actividadPropia = computed(() => {
    const recortado =
      this.reporteListo()?.advertencias?.some((a) => a.codigo === ADVERTENCIA_ACTIVIDAD_PROPIA) ??
      false;
    const algoVisible = (this.vista()?.grandes.length ?? 0) > 0 || this.pestanas().length > 0;
    return recortado && algoVisible;
  });

  /** Lo que lee el lector de pantalla al cambiar el estado de la carga. */
  protected readonly anuncio = computed(() => {
    switch (this.estado().tipo) {
      case 'clinico':
        return 'Este reporte incluye datos clínicos: tocá Ver reporte para consultarlo.';
      case 'cargando':
        return 'Calculando el reporte…';
      case 'listo':
        return `Reporte ${nombreDeReporte(this.reporteListo()?.reporte)} listo.`;
      case 'error':
        return 'No se pudo generar el reporte.';
      default:
        return '';
    }
  });

  // --- Pestañas -------------------------------------------------------------------------------

  private readonly pestanaElegida = signal('');

  /**
   * Las pestañas del reporte. Son las mismas antes y despues de que llegue la serie: Evolucion no
   * aparece ni desaparece sola (si no hay nada que dibujar, lo dice). En un reporte clinico va
   * segunda: abrirla pide la serie, que la api audita aparte, y no se abre sola.
   */
  protected readonly pestanas = computed(() => {
    const vista = this.vista();
    const todas = vista?.pestanas ?? [];
    const soloEvolucion = todas.filter(esDeEvolucion);
    const resto = todas.filter((p) => !esDeEvolucion(p));
    if (resto.length === 0 && (vista?.grandes.length ?? 0) === 0) {
      // Sin ninguna seccion a la vista tampoco hay serie que mostrar: la api omite lo mismo.
      return [];
    }
    if (!this.esClinico() || soloEvolucion.length === 0 || resto.length === 0) {
      return todas;
    }
    return [resto[0], ...soloEvolucion, ...resto.slice(1)];
  });

  protected readonly opcionesDePestanas = computed<readonly PestanaInterna[]>(() =>
    this.pestanas().map((p) => ({ id: p.id, etiqueta: p.etiqueta })),
  );

  protected readonly pestanaActiva = computed(() => {
    const todas = this.pestanas();
    return todas.find((p) => p.id === this.pestanaElegida()) ?? todas[0] ?? null;
  });

  /**
   * Las dos series de la pestaña Evolucion en un solo grafico, con la misma escala (Producido y
   * Cobrado, Turnos y Ausentes). `null` si la pestaña tiene una sola serie con puntos.
   */
  protected readonly evolucionCombinada = computed(() => {
    const bloque = this.pestanaActiva()?.bloques.find((b) => b.tipo === 'evolucion');
    const actual = this.estadoSerie();
    return bloque?.tipo === 'evolucion' && actual.tipo === 'lista'
      ? combinarSeries(actual.serie, bloque.series)
      : null;
  });

  /** Los graficos de una serie de la pestaña Evolucion, cuando no van combinados. */
  protected readonly graficosActivos = computed(() => {
    const bloque = this.pestanaActiva()?.bloques.find((b) => b.tipo === 'evolucion');
    return bloque?.tipo === 'evolucion' && this.evolucionCombinada() === null
      ? this.graficos(bloque.series)
      : [];
  });

  /** "Cobros registrados. Por el día del cobro…": la fuente y el criterio en una frase. */
  protected textoDeOrigen(origen: Origen): string {
    return [origen.fuente, origen.criterio]
      .map((t) => t.trim().replace(/\.$/, ''))
      .filter((t) => t.length > 0)
      .join('. ')
      .concat('.');
  }

  protected elegirPestana(id: string): void {
    this.pestanaElegida.set(id);
  }

  // --- Evolucion (DP-45) ----------------------------------------------------------------------

  protected readonly estadoSerie = signal<EstadoSerie>({ tipo: 'nada' });
  private pedidoDeSerie: Subscription | null = null;

  protected readonly errorDeSerie = computed(() => {
    const actual = this.estadoSerie();
    return actual.tipo === 'error' ? actual.error : null;
  });

  protected readonly porSemana = computed(() => {
    const actual = this.estadoSerie();
    return actual.tipo === 'lista' && actual.serie.agrupacion === 'SEMANA';
  });

  /** Los graficos de una pestaña Evolucion: uno por clave que la serie trae con puntos. */
  private graficos(claves: readonly string[]): GraficoDeEvolucion[] {
    const actual = this.estadoSerie();
    if (actual.tipo !== 'lista') {
      return [];
    }
    const semanal = actual.serie.agrupacion === 'SEMANA';
    const unidad = semanal ? 'semana' : 'día';
    return claves
      .map((clave) => actual.serie.series?.find((s) => s.clave === clave))
      .filter((s): s is SerieDeIndicadorDeReporte => !!s && (s.puntos?.length ?? 0) > 0)
      .map((serie) => {
        const etiqueta = etiquetaClara(serie.clave, serie.etiqueta);
        const barras = (serie.puntos ?? []).map((punto) => ({
          etiqueta: diaCorto(punto.desde),
          detalle: semanal
            ? `Semana del ${fechaEnPalabras(punto.desde)} al ${fechaEnPalabras(punto.hasta)}`
            : fechaEnPalabras(punto.desde),
          valor: punto.valor ?? 0,
          texto: valorDeSerie(punto.valor, serie),
        }));
        const mayor = barras.reduce<BarraDeGrafico | null>(
          (max, b) => (max === null || b.valor > max.valor ? b : max),
          null,
        );
        const partes = [
          `Barras de ${etiqueta} por ${unidad}, del ${fechaEnPalabras(actual.serie.desde)} ` +
            `al ${fechaEnPalabras(actual.serie.hasta)}`,
          `total ${valorDeSerie(serie.total, serie)}`,
        ];
        if (mayor !== null && mayor.valor > 0) {
          partes.push(`la más alta, ${mayor.detalle}: ${mayor.texto}`);
        }
        return {
          clave: serie.clave ?? '',
          etiqueta,
          total: valorDeSerie(serie.total, serie),
          barras,
          descripcion: `${partes.join('; ')}.`,
        };
      });
  }

  constructor() {
    // Cambiar de sede no puede dejar en pantalla el catalogo ni los numeros de la anterior.
    effect(() => {
      this.tenantContext.contextEpoch();
      untracked(() => {
        this.pedidosDeLaSede.forEach((p) => p.unsubscribe());
        this.pedidosDeLaSede = [];
        this.catalogo.set([]);
        this.estadoDelCatalogo.set('cargando');
        this.permisosLeidos.set('cargando');
        this.cargarCatalogo();
        this.cargarPermisos();
      });
    });

    // La serie, cuando el reporte ya esta: la de uno clinico, solo con la pestaña Evolucion abierta.
    effect(() => {
      // El reporte en pantalla tiene que ser el elegido: recien elegido otro, el viejo sigue a la
      // vista hasta que sale el pedido nuevo, y no puede pedir su serie con la compuerta del nuevo.
      const listo = this.reporteListo()?.reporte === this.reporteElegido();
      const enEvolucion = this.pestanaActiva()?.bloques.some((b) => b.tipo === 'evolucion');
      const pedir =
        listo && this.estadoSerie().tipo === 'nada' && (!this.esClinico() || enEvolucion);
      if (pedir) {
        untracked(() => this.cargarSerie());
      }
    });

    // El reporte se pide al cambiar la sede, el reporte o el periodo (un atajo o "Aplicar"). Uno
    // con datos clinicos, solo despues de "Ver reporte" para ese reporte en esa sede.
    effect(() => {
      const epoca = this.tenantContext.contextEpoch();
      const reporte = this.reporteElegido();
      const { desde, hasta } = this.rango();
      const esperaConfirmacion = this.esperaConfirmacion(epoca, reporte);
      untracked(() => {
        if (reporte === null) {
          // Todavia no se sabe que reporte abrir: nada se pide "por las dudas".
          this.cancelarPedidos();
          this.ultimoPedido = null;
          if (this.tenantContext.consultorioId() === null) {
            this.estado.set({ tipo: 'error', error: errorSinContexto() });
          } else {
            this.estado.set({ tipo: 'inicial' });
          }
          return;
        }
        if (esperaConfirmacion && this.tenantContext.consultorioId() !== null) {
          this.cancelarPedidos();
          this.ultimoPedido = null;
          this.estado.set({ tipo: 'clinico' });
          return;
        }
        this.pedir(epoca, reporte, desde, hasta, false);
      });
    });
  }

  // --- Acciones -------------------------------------------------------------------------------

  protected elegirReporte(codigo: string): void {
    if (esCodigoDeReporte(codigo)) {
      this.eligioOtro.set(true);
      this.pestanaElegida.set('');
      // Volver a un reporte clinico pide confirmar de nuevo: cada consulta queda registrada.
      this.clinicoConfirmado.set(null);
      this.reporteElegido.set(codigo);
    }
  }

  protected elegirAtajo(valor: string): void {
    const atajo = ATAJOS_DE_PERIODO.find((a) => a.valor === valor)?.valor;
    if (atajo === undefined) {
      return;
    }
    if (atajo === 'otro' && this.atajo() !== 'otro') {
      // "Otro…" arranca con el periodo que estaba a la vista: elegirlo no pide nada nuevo.
      const rango = this.rango();
      this.aplicado.set(rango);
      this.borradorDesde.set(rango.desde);
      this.borradorHasta.set(rango.hasta);
    }
    this.errorDeAplicar.set(null);
    this.atajo.set(atajo);
  }

  /**
   * Cualquier toque en los atajos, tambien el del que ya estaba elegido (ese no cambia el valor y
   * no llega a {@link elegirAtajo}): vuelve a leer hoy.
   */
  protected tocarAtajo(): void {
    this.toqueDeAtajo.update((n) => n + 1);
  }

  /** "Aplicar": las fechas escritas pasan a ser el periodo, si sirven. Escribir no pide nada. */
  protected aplicarFechas(evento?: Event): void {
    evento?.preventDefault();
    const desde = this.borradorDesde();
    const hasta = this.borradorHasta();
    const problema = problemaDelRango(desde, hasta);
    this.errorDeAplicar.set(problema);
    if (problema === null) {
      this.aplicado.set({ desde, hasta });
    }
  }

  /** El titulo (oculto) del resultado: recibe el foco cuando "Ver reporte" desaparece. */
  private readonly tituloDelResultado = viewChild<ElementRef<HTMLElement>>('tituloDelResultado');

  /**
   * "Ver reporte": la persona acepta que consultar un reporte clinico queda registrado. El boton
   * se va con el click; el foco pasa al titulo del resultado y no cae al principio de la pagina.
   */
  protected verReporte(): void {
    const reporte = this.reporteElegido();
    if (reporte !== null) {
      this.clinicoConfirmado.set(`${this.tenantContext.contextEpoch()}|${reporte}`);
      this.tituloDelResultado()?.nativeElement.focus();
    }
  }

  /**
   * Vuelve a pedir el reporte que esta elegido, aunque sea el mismo de recien. Pasa por la misma
   * compuerta: un reporte clinico sin "Ver reporte" no se pide.
   */
  protected reintentar(): void {
    const { desde, hasta } = this.rango();
    const reporte = this.reporteElegido();
    const epoca = this.tenantContext.contextEpoch();
    if (reporte !== null && !this.esperaConfirmacion(epoca, reporte)) {
      this.pedir(epoca, reporte, desde, hasta, true);
    }
  }

  private pedir(
    epoca: number,
    reporte: CodigoDeReporte,
    desde: string,
    hasta: string,
    forzar: boolean,
  ): void {
    const consultorioId = this.tenantContext.consultorioId();
    if (consultorioId === null) {
      this.cancelarPedidos();
      this.ultimoPedido = null;
      this.estado.set({ tipo: 'error', error: errorSinContexto() });
      return;
    }
    if (problemaDelRango(desde, hasta) !== null) {
      // Defensa: hoy no se llega (los atajos dan un periodo valido y "Aplicar" solo aplica uno
      // valido). Si se llegara, no se pide, y el reporte de otro periodo no queda a la vista.
      this.cancelarPedidos();
      this.ultimoPedido = null;
      this.estado.set({ tipo: 'inicial' });
      return;
    }
    const clave = `${epoca}|${reporte}|${desde}|${hasta}`;
    if (!forzar && clave === this.ultimoPedido) {
      return;
    }
    this.ultimoPedido = clave;
    this.cancelarPedidos();
    this.estado.set({ tipo: 'cargando' });
    this.pedidoDeReporte = this.api
      .generar(consultorioId, reporte, desde, hasta)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (resultado) => this.estado.set({ tipo: 'listo', reporte: resultado }),
        error: (error: unknown) => {
          // Un rechazo no queda como "ya pedido": volver al mismo periodo lo pide de nuevo.
          this.ultimoPedido = null;
          this.estado.set({ tipo: 'error', error: traducirErrorReporte(error) });
        },
      });
  }

  /** Un pedido en vuelo, del reporte o del grafico, no puede pisar al que sigue. */
  private cancelarPedidos(): void {
    this.pedidoDeReporte?.unsubscribe();
    this.pedidoDeReporte = null;
    this.pedidoDeSerie?.unsubscribe();
    this.pedidoDeSerie = null;
    this.estadoSerie.set({ tipo: 'nada' });
  }

  /** El reporte que esta en pantalla, con la sede y el periodo con que se genero. */
  private reporteEnPantalla(): {
    consultorioId: number;
    codigo: CodigoDeReporte;
    desde: string;
    hasta: string;
  } | null {
    const consultorioId = this.tenantContext.consultorioId();
    const actual = this.reporteListo();
    if (consultorioId === null || actual === null || !esCodigoDeReporte(actual.reporte)) {
      return null;
    }
    return {
      consultorioId,
      codigo: actual.reporte,
      desde: actual.desde ?? '',
      hasta: actual.hasta ?? '',
    };
  }

  /**
   * La serie va despues del reporte, con el mismo periodo: un reporte sin series (los de F9 hoy)
   * responde vacio. La de un reporte clinico se pide recien al abrir la pestaña Evolucion: la api
   * audita la serie aparte del reporte, y asi una consulta deja un solo registro.
   */
  private cargarSerie(): void {
    const enPantalla = this.reporteEnPantalla();
    if (enPantalla === null) {
      return;
    }
    const { consultorioId, codigo, desde, hasta } = enPantalla;
    this.estadoSerie.set({ tipo: 'cargando' });
    this.pedidoDeSerie = this.api
      .serie(consultorioId, codigo, desde, hasta, agrupacionDeSerie(desde, hasta))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (serie) => this.estadoSerie.set({ tipo: 'lista', serie }),
        error: (error: unknown) =>
          this.estadoSerie.set({ tipo: 'error', error: traducirErrorReporte(error) }),
      });
  }

  /** Vuelve a pedir la serie del reporte en pantalla, con su mismo periodo. */
  protected reintentarSerie(): void {
    this.cargarSerie();
  }

  /** Descarga el CSV del reporte en pantalla, con el mismo periodo con que se genero. */
  protected exportar(): void {
    const enPantalla = this.reporteEnPantalla();
    if (enPantalla === null) {
      return;
    }
    const { consultorioId, codigo, desde, hasta } = enPantalla;
    this.exportando.set(true);
    this.api
      .exportar(consultorioId, codigo, desde, hasta)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (respuesta) => {
          this.exportando.set(false);
          // El nombre lo pone el servidor; el armado local queda de respaldo si no lo mando.
          guardarComoArchivo(
            new Blob([respuesta.body ?? ''], { type: 'text/csv;charset=utf-8' }),
            nombreDelEncabezado(respuesta.headers.get('Content-Disposition')) ??
              nombreDeArchivo(codigo, desde, hasta),
          );
        },
        // Boton suelto, sin formulario: el rechazo va al aviso global, con Reintentar (UX-12).
        error: (error: unknown) => {
          this.exportando.set(false);
          this.avisos.error('No pudimos descargar el CSV', {
            descripcion: traducirErrorReporte(error).mensaje,
            accion: { etiqueta: 'Reintentar', ejecutar: () => this.exportar() },
          });
        },
      });
  }

  /**
   * El catalogo y los permisos de la sede en vuelo: al cambiar de sede se cancelan, y la respuesta
   * de la anterior no puede pisar a la nueva.
   */
  private pedidosDeLaSede: Subscription[] = [];

  private cargarCatalogo(): void {
    const consultorioId = this.tenantContext.consultorioId();
    if (consultorioId === null) {
      return;
    }
    const pedido = this.api
      .catalogo(consultorioId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (catalogo) => {
          this.catalogo.set(catalogo.reportes ?? []);
          this.estadoDelCatalogo.set('listo');
        },
        // El catalogo es una ayuda: sin el se ofrecen los nueve reportes y el servidor decide.
        error: () => {
          this.catalogo.set([]);
          this.estadoDelCatalogo.set('fallo');
        },
      });
    this.pedidosDeLaSede.push(pedido);
  }

  /**
   * Los permisos deciden que reportes se ofrecen y si uno es clinico. Se leen siempre de nuevo: el
   * cache del store puede ser de antes de que le dieran un permiso a la persona.
   */
  private cargarPermisos(): void {
    if (this.tenantContext.consultorioId() === null) {
      return;
    }
    const pedido = this.permisos
      .cargar()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.permisosLeidos.set('listos'),
        error: () => this.permisosLeidos.set('fallo'),
      });
    this.pedidosDeLaSede.push(pedido);
  }
}
