import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Observable, of, switchMap } from 'rxjs';

import { CajaApi } from '../../services/caja-api';
import { JornadaCaja } from '../../../../api/generated/model/jornada-caja';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { ErrorCaja, traducirErrorCaja } from '../../models/caja-errors';
import { aCentavos, centavosDeTexto, deCentavos, importeConDecimales } from '../../models/dinero';
import {
  iconoDelMedio,
  instanteEnPalabras,
  medioEnPalabras,
} from '../../models/etiquetas-de-cobro';
import { fechaEnPalabras, importeEnPalabras } from '../../models/etiquetas-de-obligacion';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { Icono } from '../../../../shared/components/icono/icono';
import { PanelLateral } from '../../../../shared/components/panel-lateral/panel-lateral';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import { Pestanas } from '../../../../shared/components/pestanas/pestanas';
import {
  ETIQUETA_PESTANAS_DE_ECONOMIA,
  pestanasDeEconomia,
} from '../../models/pestanas-de-economia';
import { PermissionsStore } from '../../../../core/services/permissions.store';

import { Alerta } from '../../../../shared/components/alerta/alerta';
import { MovimientosDeLaSede } from '../../components/movimientos-de-la-sede/movimientos-de-la-sede';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { CambiosEnVivo } from '../../../../core/services/cambios-en-vivo';
import { juntar } from '../../../../shared/utils/juntar';
import { MarcasTemporales } from '../../../../shared/utils/marcas-temporales';

/** Las cifras de la banda que se marcan cuando un cambio en vivo las mueve. */
function cifrasDe(jornada: JornadaCaja): Readonly<Record<string, number | undefined>> {
  return {
    saldo: jornada.saldoTeorico,
    inicial: jornada.saldoInicial,
    ingresos: jornada.resumen?.ingresos,
    egresos: jornada.resumen?.egresos,
    ...Object.fromEntries(
      (jornada.totalesPorMedio ?? []).map((t) => [`medio:${t.medio}`, t.total]),
    ),
  };
}

/** Seccion de la pantalla donde se hizo una operacion: su rechazo se muestra ahi. */
type OperacionDeCaja = 'abrir' | 'cierre';

type FalloDeCaja = ErrorCaja & { readonly en: OperacionDeCaja };

/** Lo que se abre a pedido desde la cabecera (UX-15). */
type PanelDeCaja = 'arqueo' | 'medios';

type EstadoCaja =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'cerrada' }
  | { readonly tipo: 'abierta'; readonly jornada: JornadaCaja }
  | { readonly tipo: 'error'; readonly mensaje: string; readonly faltaContexto: boolean };

/**
 * Caja diaria de la sede del contexto (M20, AKINE-07.03).
 *
 * <p>Una sola pantalla para el turno de caja entero: ver si esta abierta, abrirla, ver y
 * registrar movimientos, revertirlos y arquear. Desde el 08/12/2026 tambien es la pantalla de
 * Movimientos: la tabla es la de {@link MovimientosDeLaSede} (todo lo que movio plata, con o sin
 * cajon), y cada fila abre su detalle. Mide lo que la ventana (UX-15): la banda y la tabla a la
 * vista; registrar, arquear y el detalle en paneles a pedido.
 *
 * <h2>Lo que la pantalla NO calcula</h2>
 *
 * <p><b>El saldo teorico lo da el servidor</b> y es solo efectivo: tarjetas y transferencias nunca
 * estuvieron en el cajon. La pantalla no suma movimientos para obtenerlo —sumaria tambien lo que no
 * es efectivo, o lo que entro desde otra computadora sin releer—. La unica cuenta local es la
 * diferencia que se esta por declarar (contado − teorico), en centavos enteros, y es solo un
 * aviso: <b>la diferencia que vale es la que calcula el servidor al cerrar</b>.
 *
 * <h2>Cambio de contexto</h2>
 *
 * <p>Al cambiar de sede se descarta todo —jornada, formularios, cierre mostrado, claves— y se
 * relee: la caja de la sede A no puede quedar en pantalla bajo la sede B.
 */
@Component({
  selector: 'app-caja-page',
  imports: [
    Pestanas,
    CabeceraDePagina,
    Ayuda,
    Icono,
    RouterLink,
    PanelLateral,
    Alerta,
    NgTemplateOutlet,
    MovimientosDeLaSede,
  ],
  templateUrl: './caja-page.html',
  styleUrls: [
    '../../billing.css',
    '../../economia.css',
    './caja-page.css',
    '../../../../shared/styles/en-vivo.css',
  ],
})
export class CajaPage {
  protected readonly pestanas = pestanasDeEconomia(inject(PermissionsStore));
  protected readonly etiquetaDePestanas = ETIQUETA_PESTANAS_DE_ECONOMIA;

  private readonly diaDeLaSede = inject(DiaDeLaSede);
  private readonly api = inject(CajaApi);
  private readonly avisos = inject(AvisosStore);
  private readonly tenantContext = inject(TenantContextStore);
  /** La tabla de movimientos: la cabecera le pide abrir Registrar y releer. */
  private readonly movimientosDeLaSede = viewChild(MovimientosDeLaSede);

  protected readonly medioEnPalabras = medioEnPalabras;
  protected readonly iconoDelMedio = iconoDelMedio;
  protected readonly instanteEnPalabras = (valor: string | undefined): string =>
    instanteEnPalabras(valor, this.diaDeLaSede.zona());
  protected readonly fechaEnPalabras = (valor: string | undefined): string =>
    fechaEnPalabras(valor, this.diaDeLaSede.zona());

  protected readonly estado = signal<EstadoCaja>({ tipo: 'cargando' });
  /** El arqueo recien registrado, para que el operador vea la diferencia que quedo asentada. */
  protected readonly cierre = signal<JornadaCaja | null>(null);
  /** El rechazo de la ultima operacion y en que seccion se hizo: se muestra ahi (UX-12). */
  protected readonly error = signal<FalloDeCaja | null>(null);
  protected readonly enviando = signal(false);
  protected readonly panel = signal<PanelDeCaja | null>(null);
  /** Relectura con la caja a la vista: la pantalla no se desmonta, solo lo dice el boton. */
  protected readonly actualizando = signal(false);

  // Apertura
  protected readonly moneda = signal('ARS');
  protected readonly saldoInicial = signal('');

  /** Las cifras que acaba de mover un cambio en vivo. */
  protected readonly marcadas = new MarcasTemporales<string>();
  /**
   * Lo leido en vivo que desarmaria lo que se esta escribiendo (la caja se cerro con un panel
   * abierto): espera a que se cierre.
   */
  private estadoEnEspera: EstadoCaja | null = null;
  /**
   * El teorico que la persona tenia a la vista al escribir lo contado. Si despues entra plata en
   * vivo, el cierre se rechaza igual que antes en vez de registrar una diferencia que no existe.
   */
  private teoricoAlContar: number | null = null;

  // Arqueo
  protected readonly saldoDeclarado = signal('');
  protected readonly motivoDiferencia = signal('');

  /** Descarta respuestas de una carga anterior (otra sede, o un "Actualizar" encima de otro). */
  private generacion = 0;

  protected readonly cargando = computed(() => this.estado().tipo === 'cargando');
  protected readonly cerrada = computed(() => this.estado().tipo === 'cerrada');

  protected readonly jornada = computed<JornadaCaja | null>(() => {
    const actual = this.estado();
    return actual.tipo === 'abierta' ? actual.jornada : null;
  });

  protected readonly mensajeDeCarga = computed(() => {
    const actual = this.estado();
    return actual.tipo === 'error' ? actual.mensaje : null;
  });

  protected readonly faltaContexto = computed(() => {
    const actual = this.estado();
    return actual.tipo === 'error' && actual.faltaContexto;
  });

  protected readonly saldoInicialValido = computed(
    () => centavosDeTexto(this.saldoInicial()) !== null,
  );

  /** contado − teorico, en centavos. `null` mientras no haya un numero tipeado. */
  protected readonly diferenciaCentavos = computed<number | null>(() => {
    const declarado = centavosDeTexto(this.saldoDeclarado());
    const teorico = aCentavos(this.jornada()?.saldoTeorico);
    return declarado === null || teorico === null ? null : declarado - teorico;
  });

  protected readonly requiereMotivo = computed(() => {
    const diferencia = this.diferenciaCentavos();
    return diferencia !== null && diferencia !== 0;
  });

  protected readonly arqueoValido = computed(
    () =>
      this.diferenciaCentavos() !== null &&
      (!this.requiereMotivo() || this.motivoDiferencia().trim() !== ''),
  );

  constructor() {
    const enVivo = inject(CambiosEnVivo);
    enVivo
      .cambios('caja')
      .pipe(juntar(400), takeUntilDestroyed())
      .subscribe(() => this.releerEnVivo());
    enVivo.reconectado.pipe(takeUntilDestroyed()).subscribe(() => this.releerEnVivo());
    inject(DestroyRef).onDestroy(() => this.marcadas.limpiar());

    effect(() => {
      this.tenantContext.claveDeContexto();
      untracked(() => {
        this.marcadas.limpiar();
        this.cierre.set(null);
        this.limpiarFormularios();
        this.cargar();
      });
    });
  }

  // -------------------------------------------------------------------------------------
  // Carga
  // -------------------------------------------------------------------------------------

  /**
   * Relee sin desmontar la pantalla: sin parpadeo, con los paneles abiertos y el foco en su lugar.
   * Cambiar de sede no pasa por aca: ahi {@link cargar} descarta lo que se estaba mostrando.
   */
  protected recargar(): void {
    this.teoricoAlContar = null;
    this.cargar(true);
    this.movimientosDeLaSede()?.cargar();
  }

  /** Registrar abre el panel de la tabla: un solo lugar para cargar ingresos y egresos. */
  protected registrar(): void {
    this.cerrarPanel();
    this.movimientosDeLaSede()?.abrirPanel();
  }

  /** Algo se registro o revirtio en la tabla: la banda del cajon se relee sin desmontarse. */
  protected movimientosCambiaron(): void {
    this.cargar(true);
  }

  protected cargar(conservarPantalla = false): void {
    const consultorioId = this.tenantContext.consultorioId();
    const generacion = ++this.generacion;
    this.error.set(null);
    this.estadoEnEspera = null;

    if (consultorioId === null) {
      this.estado.set({
        tipo: 'error',
        mensaje:
          'Para operar la caja hay que saber en que sede estas: cada consultorio tiene su cajon. ' +
          'Eligi una organización y un consultorio, y volvé a entrar. Tu sesión sigue abierta.',
        faltaContexto: true,
      });
      return;
    }

    if (conservarPantalla && this.estado().tipo === 'abierta') {
      this.actualizando.set(true);
    } else {
      this.estado.set({ tipo: 'cargando' });
    }
    this.leerJornada(consultorioId).subscribe({
      next: (jornada) => {
        if (generacion !== this.generacion) {
          return;
        }
        this.actualizando.set(false);
        this.estado.set(jornada === null ? { tipo: 'cerrada' } : { tipo: 'abierta', jornada });
      },
      error: (error: unknown) => {
        if (generacion !== this.generacion) {
          return;
        }
        this.actualizando.set(false);
        const traducido = traducirErrorCaja(error);
        this.estado.set({
          tipo: 'error',
          mensaje: traducido.mensaje,
          faltaContexto: traducido.accion === 'elegir-contexto',
        });
      },
    });
  }

  private leerJornada(consultorioId: number): Observable<JornadaCaja | null> {
    return this.api.jornadaAbierta(consultorioId).pipe(
      switchMap((abiertas) => {
        const id = abiertas[0]?.id;
        if (id === undefined) {
          return of(null);
        }
        return this.api.verJornada(consultorioId, id);
      }),
    );
  }

  // -------------------------------------------------------------------------------------
  // Cambios en vivo
  // -------------------------------------------------------------------------------------

  /** Relee las cifras sin avisar de la carga, sin errores y sin tocar lo que se esta escribiendo. */
  private releerEnVivo(): void {
    const consultorioId = this.tenantContext.consultorioId();
    const tipo = this.estado().tipo;
    if (consultorioId === null) {
      return;
    }
    if (tipo !== 'abierta' && tipo !== 'cerrada') {
      this.cargar();
      return;
    }
    const generacion = ++this.generacion;
    this.leerJornada(consultorioId).subscribe({
      next: (jornada) => {
        if (generacion !== this.generacion) {
          return;
        }
        this.actualizando.set(false);
        this.aplicarEnVivo(jornada === null ? { tipo: 'cerrada' } : { tipo: 'abierta', jornada });
      },
      error: () => {
        if (generacion === this.generacion) {
          this.actualizando.set(false);
        }
      },
    });
  }

  private aplicarEnVivo(nuevo: EstadoCaja): void {
    const desarmaElPanel = nuevo.tipo === 'cerrada' && this.panel() !== null;
    const desarmaLaApertura =
      nuevo.tipo === 'abierta' && this.cerrada() && this.saldoInicial() !== '';
    if (desarmaElPanel || desarmaLaApertura) {
      this.estadoEnEspera = nuevo;
      return;
    }
    this.estadoEnEspera = null;
    const antes = this.jornada();
    this.estado.set(nuevo);
    if (nuevo.tipo === 'abierta' && antes !== null && antes.id === nuevo.jornada.id) {
      const previas = cifrasDe(antes);
      this.marcadas.marcar(
        Object.entries(cifrasDe(nuevo.jornada))
          .filter(([clave, valor]) => previas[clave] !== valor)
          .map(([clave]) => clave),
      );
    }
  }

  protected contar(valor: string): void {
    this.saldoDeclarado.set(valor);
    this.teoricoAlContar = this.jornada()?.saldoTeorico ?? null;
  }

  // -------------------------------------------------------------------------------------
  // Apertura
  // -------------------------------------------------------------------------------------

  protected abrir(): void {
    const consultorioId = this.tenantContext.consultorioId();
    const centavos = centavosDeTexto(this.saldoInicial());
    const moneda = this.moneda().trim().toUpperCase();
    if (consultorioId === null || centavos === null || moneda === '' || this.enviando()) {
      return;
    }

    this.iniciarEnvio();
    this.api.abrir(consultorioId, moneda, deCentavos(centavos)).subscribe({
      next: () => {
        this.enviando.set(false);
        this.cierre.set(null);
        this.saldoInicial.set('');
        this.avisos.exito('Caja abierta', {
          descripcion: `Saldo inicial: ${importeEnPalabras(deCentavos(centavos), moneda)}`,
        });
        this.cargar();
      },
      error: (error: unknown) => this.fallar(error, 'abrir'),
    });
  }

  /** Al salir de un campo de importe se completan los decimales: `1500` queda `1500,00`. */
  protected readonly importeConDecimales = importeConDecimales;

  // -------------------------------------------------------------------------------------
  // Arqueo y cierre
  // -------------------------------------------------------------------------------------

  protected cerrar(): void {
    const consultorioId = this.tenantContext.consultorioId();
    const jornada = this.jornada();
    const declarado = centavosDeTexto(this.saldoDeclarado());
    const teorico = this.teoricoAlContar ?? jornada?.saldoTeorico;
    if (
      consultorioId === null ||
      jornada?.id === undefined ||
      declarado === null ||
      teorico === undefined ||
      !this.arqueoValido() ||
      this.enviando()
    ) {
      return;
    }

    this.iniciarEnvio();
    this.api
      .cerrar(
        consultorioId,
        jornada.id,
        deCentavos(declarado),
        teorico,
        this.requiereMotivo() ? this.motivoDiferencia().trim() : undefined,
      )
      .subscribe({
        next: (cerrada) => {
          // Una relectura todavia en vuelo traeria la jornada abierta y pisaria este cierre.
          this.generacion++;
          this.actualizando.set(false);
          this.enviando.set(false);
          this.limpiarFormularios();
          this.cierre.set(cerrada);
          this.avisos.exito('Caja cerrada', { descripcion: 'El arqueo quedó registrado.' });
          this.estado.set({ tipo: 'cerrada' });
        },
        error: (error: unknown) => this.fallar(error, 'cierre'),
      });
  }

  // -------------------------------------------------------------------------------------
  // Presentacion
  // -------------------------------------------------------------------------------------

  protected importe(valor: number | undefined, moneda?: string): string {
    return importeEnPalabras(valor, moneda ?? this.jornada()?.moneda);
  }

  /**
   * La hora sola si fue el dia de la jornada; si no, con la fecha: una jornada puede seguir abierta
   * al dia siguiente, y una hora suelta ahi mentiria.
   */
  protected horaDeLaJornada(instante: string | undefined): string {
    const texto = this.instanteEnPalabras(instante);
    const prefijo = `${this.fechaEnPalabras(this.jornada()?.fechaNegocio)}, `;
    return texto.startsWith(prefijo) ? texto.slice(prefijo.length) : texto;
  }

  protected diferenciaEnPalabras(): string {
    const diferencia = this.diferenciaCentavos();
    return diferencia === null
      ? ''
      : this.faltanteOSobrante(deCentavos(diferencia), this.jornada()?.moneda);
  }

  protected diferenciaDelCierre(jornada: JornadaCaja): string {
    const diferencia = jornada.diferencia ?? 0;
    if (diferencia === 0) {
      return 'Sin diferencia: el arqueo cuadro.';
    }
    return this.faltanteOSobrante(diferencia, jornada.moneda);
  }

  private faltanteOSobrante(diferencia: number, moneda: string | undefined): string {
    const texto = importeEnPalabras(Math.abs(diferencia), moneda);
    return diferencia > 0 ? `Sobrante de ${texto}` : `Faltante de ${texto}`;
  }

  // -------------------------------------------------------------------------------------
  // Apoyo
  // -------------------------------------------------------------------------------------

  protected abrirPanel(cual: PanelDeCaja): void {
    this.error.set(null);
    this.panel.set(cual);
  }

  /** Lo tipeado queda: quien cerro el panel para mirar la tabla no tiene que volver a contar. */
  protected cerrarPanel(): void {
    this.error.set(null);
    this.panel.set(null);
    if (this.estadoEnEspera !== null) {
      this.estado.set(this.estadoEnEspera);
      this.estadoEnEspera = null;
    }
  }

  private iniciarEnvio(): void {
    this.enviando.set(true);
    this.error.set(null);
  }

  private fallar(error: unknown, en: OperacionDeCaja): void {
    this.enviando.set(false);
    // El rechazo ya obliga a mirar de nuevo: el proximo intento usa el teorico vigente.
    this.teoricoAlContar = null;
    this.error.set({ ...traducirErrorCaja(error), en });
  }

  /** El rechazo de la operacion `en`, si fue la ultima en fallar. */
  protected falloEn(en: OperacionDeCaja): ErrorCaja | null {
    const fallo = this.error();
    return fallo?.en === en ? fallo : null;
  }

  private limpiarFormularios(): void {
    this.error.set(null);
    this.panel.set(null);
    this.saldoInicial.set('');
    this.saldoDeclarado.set('');
    this.motivoDiferencia.set('');
    this.teoricoAlContar = null;
    this.estadoEnEspera = null;
  }
}
