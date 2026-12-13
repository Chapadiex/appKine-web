import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin, Subscription } from 'rxjs';

import { Egreso } from '../../../../api/generated/model/egreso';
import { EstadoDeCuentaDeFinanciador } from '../../../../api/generated/model/estado-de-cuenta-de-financiador';
import { FinanciadorResponse } from '../../../../api/generated/model/financiador-response';
import {
  MovimientoDeCaja,
  MovimientoDeCajaTipoEnum,
  MovimientoDeCajaTipoOrigenEnum,
} from '../../../../api/generated/model/movimiento-de-caja';
import { MovimientoDelPeriodo } from '../../../../api/generated/model/movimiento-del-periodo';
import { PersonaResponse } from '../../../../api/generated/model/persona-response';
import {
  RegistrarMovimientoDeCajaMedioEnum,
  RegistrarMovimientoDeCajaTipoEnum,
} from '../../../../api/generated/model/registrar-movimiento-de-caja';
import { ResumenDeMovimientos } from '../../../../api/generated/model/resumen-de-movimientos';
import { PERMISO_COBRO_REGISTER, PERMISO_PACIENTE_READ } from '../../../../core/models/permisos';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { CambioEnVivo, CambiosEnVivo } from '../../../../core/services/cambios-en-vivo';
import { DiaDeLaSede, hoyEnZona } from '../../../../core/services/dia-de-la-sede';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { RegresoStore } from '../../../../core/services/regreso.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import {
  AvisoEnVivo,
  AvisoFlotante,
} from '../../../../shared/components/aviso-en-vivo/aviso-en-vivo';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { Filtros } from '../../../../shared/components/filtros/filtros';
import { Icono } from '../../../../shared/components/icono/icono';
import { PanelLateral } from '../../../../shared/components/panel-lateral/panel-lateral';
import {
  PestanaInterna,
  PestanasInternas,
} from '../../../../shared/components/pestanas-internas/pestanas-internas';
import { ColumnaOrdenable } from '../../../../shared/components/tabla/columna-ordenable';
import { PieDeTabla } from '../../../../shared/components/tabla/pie-de-tabla';
import { tablaLocal } from '../../../../shared/components/tabla/tabla-local';
import { coincideConBusqueda } from '../../../../shared/utils/busqueda-local';
import { nuevaClaveDeIntento } from '../../../../shared/utils/clave-de-intento';
import { juntar } from '../../../../shared/utils/juntar';
import { MarcasTemporales } from '../../../../shared/utils/marcas-temporales';
import { AltaDeEgreso } from '../alta-de-egreso/alta-de-egreso';
import { EgresosPorPagar } from '../egresos-por-pagar/egresos-por-pagar';
import { EgresoDetallePage } from '../../pages/egreso-detalle/egreso-detalle-page';
import { RepartoDeIngreso } from '../reparto-de-ingreso/reparto-de-ingreso';
import { traducirErrorCaja } from '../../models/caja-errors';
import { centavosDeTexto, deCentavos, importeConDecimales } from '../../models/dinero';
import {
  ORIGENES_DE_MOVIMIENTO,
  origenDeMovimientoEnPalabras,
  restaDelSaldo,
  tipoDeMovimientoEnPalabras,
} from '../../models/etiquetas-de-caja';
import {
  MEDIOS_DE_COBRO,
  iconoDelMedio,
  instanteEnPalabras,
  medioEnPalabras,
} from '../../models/etiquetas-de-cobro';
import { importeEnPalabras } from '../../models/etiquetas-de-obligacion';
import { fechaIsoEnPalabras } from '../../models/etiquetas-de-presentacion';
import { traducirErrorPresentacion } from '../../models/presentacion-errors';
import { BillingApi } from '../../services/billing-api';
import { CajaApi } from '../../services/caja-api';
import { PresentacionesApi } from '../../services/presentaciones-api';
import { RegistroDeCobroPage } from '../../pages/registro-de-cobro/registro-de-cobro-page';

type Carga = { tipo: 'cargando' } | { tipo: 'listo' } | { tipo: 'error'; mensaje: string };

type Sentido = 'INGRESO' | 'EGRESO';

/** Las dos pestañas de la tarjeta: lo que movió plata y lo que falta pagar. */
type Vista = 'movimientos' | 'por-pagar';

/** Lo que se puede registrar; cada clase arma su propio formulario. */
type ClaseDeRegistro = 'OBRA_SOCIAL' | 'PACIENTE' | 'OTRO_INGRESO' | 'FACTURA' | 'GASTO_EN_EL_ACTO';

interface OpcionDeClase {
  readonly clase: ClaseDeRegistro;
  readonly etiqueta: string;
  readonly descripcion: string;
}

/** Adónde lleva el detalle de un movimiento: la pantalla donde vive lo que lo originó. */
/** Clave del movimiento abierto en {@link RegresoStore}. */
const REGRESO_A_LA_CAJA = 'caja-movimiento';

interface MovimientoAReabrir {
  readonly movimientoId: number;
  readonly desde: string;
}

interface EnlaceDeDetalle {
  readonly etiqueta: string;
  readonly ruta: readonly (string | number)[];
}

function esReversion(movimiento: MovimientoDeCaja): boolean {
  return movimiento.tipoOrigen === MovimientoDeCajaTipoOrigenEnum.REVERSION;
}

/** El servidor devuelve hasta 200; con más, se pide acotar las fechas. */
const LIMITE_DEL_PERIODO = 200;

/**
 * Movimientos de la sede dentro de la Caja diaria (08/12/2026: Caja y Movimientos pasaron a ser
 * una sola pantalla). Una sola tabla de todo lo que movió plata —cobros, pagos de obras sociales,
 * pagos de egresos, registros manuales, reintegros y reversiones—, con o sin cajón; al hacer clic
 * en una fila se abre el detalle del movimiento, y desde ahí se revierte uno manual.
 *
 * <p>Desde el 08/12/2026 también vive acá lo que era Egresos por pagar: la pestaña «Por pagar»
 * lista los egresos de la sede, y Registrar → Egreso → Factura o deuda carga el borrador en el
 * mismo panel, sin ir a otra pantalla. `/egresos` redirige a `/caja?vista=por-pagar`.
 *
 * <p>Registrar (ingreso o egreso) lo abre la cabecera de la caja con {@link abrirPanel}. Lo que
 * cambia la caja se avisa con {@link cambio} para que la banda del cajón se relea.
 *
 * <p>Obligación, Cobro y Caja siguen siendo tres cosas (regla maestra 5): esta tabla sólo registra
 * y revierte lo manual; un cobro se anula desde Pagos y saldos del paciente.
 */
@Component({
  selector: 'app-movimientos-de-la-sede',
  imports: [
    AvisoEnVivo,
    Ayuda,
    Alerta,
    EstadoVacio,
    Filtros,
    Icono,
    PanelLateral,
    ColumnaOrdenable,
    PieDeTabla,
    RouterLink,
    NgTemplateOutlet,
    RepartoDeIngreso,
    AltaDeEgreso,
    EgresosPorPagar,
    EgresoDetallePage,
    PestanasInternas,
    RegistroDeCobroPage,
  ],
  templateUrl: './movimientos-de-la-sede.html',
  styleUrls: [
    '../../billing.css',
    '../../economia.css',
    './movimientos-de-la-sede.css',
    '../../../../shared/styles/en-vivo.css',
  ],
})
export class MovimientosDeLaSede {
  private readonly caja = inject(CajaApi);
  private readonly billing = inject(BillingApi);
  private readonly presentaciones = inject(PresentacionesApi);
  private readonly tenant = inject(TenantContextStore);
  private readonly dia = inject(DiaDeLaSede);
  private readonly avisos = inject(AvisosStore);
  private readonly permisos = inject(PermissionsStore);
  private readonly router = inject(Router);
  private readonly regresos = inject(RegresoStore);
  /** Movimiento que estaba abierto cuando se fue a otra pantalla: se reabre al volver. */
  private reabrir = this.regresos.tomar<MovimientoAReabrir>(REGRESO_A_LA_CAJA);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly ruta = inject(ActivatedRoute);
  private readonly altaDeEgreso = viewChild(AltaDeEgreso);
  private readonly egresosPorPagar = viewChild(EgresosPorPagar);

  protected readonly vistas: readonly PestanaInterna[] = [
    { id: 'movimientos', etiqueta: 'Movimientos' },
    { id: 'por-pagar', etiqueta: 'Egresos por pagar' },
  ];
  /** `?vista=por-pagar` abre la segunda pestaña: a eso redirige el viejo `/egresos`. */
  protected readonly egresoAbierto = signal<number | null>(null);
  protected readonly vista = signal<Vista>(
    this.ruta.snapshot.queryParamMap.get('vista') === 'por-pagar' ? 'por-pagar' : 'movimientos',
  );

  /** Día de negocio de la jornada abierta: el período arranca ahí para mostrarla entera. */
  readonly fechaDeLaJornada = input<string | null>(null);
  /** Si hay caja abierta: sin ella no se ofrece revertir (la reversión se asienta en la jornada). */
  readonly hayCajaAbierta = input(false);
  /** Se registró o revirtió algo: la caja relee su banda. */
  readonly cambio = output<void>();

  protected readonly fecha = fechaIsoEnPalabras;
  protected readonly tipoEnPalabras = tipoDeMovimientoEnPalabras;
  protected readonly origenEnPalabras = origenDeMovimientoEnPalabras;
  protected readonly medioEnPalabras = medioEnPalabras;
  protected readonly restaDelSaldo = restaDelSaldo;
  protected readonly importeConDecimales = importeConDecimales;
  protected readonly origenes = ORIGENES_DE_MOVIMIENTO;
  protected readonly medios = MEDIOS_DE_COBRO;
  protected readonly iconoDelMedio = iconoDelMedio;
  protected readonly tipos = Object.values(MovimientoDeCajaTipoEnum);
  protected readonly instante = (valor: string | undefined): string =>
    instanteEnPalabras(valor, this.dia.zona());

  // ------------------------------------------------------------------ Listado

  protected readonly desde = signal(this.dia.hoy());
  protected readonly hasta = signal(this.dia.hoy());
  /** Si la persona eligió las fechas, la jornada ya no las mueve. */
  private fechasElegidas = false;
  protected readonly busqueda = signal('');
  protected readonly filtroTipo = signal('');
  protected readonly filtroOrigen = signal('');
  protected readonly filtroMedio = signal('');

  protected readonly carga = signal<Carga>({ tipo: 'cargando' });
  private readonly todos = signal<readonly MovimientoDelPeriodo[]>([]);
  protected readonly resumen = signal<ResumenDeMovimientos | null>(null);
  protected readonly recortado = computed(() => this.todos().length >= LIMITE_DEL_PERIODO);

  protected readonly filtrosActivos = computed(
    () =>
      [this.filtroTipo(), this.filtroOrigen(), this.filtroMedio()].filter((f) => f !== '').length,
  );

  protected readonly filas = computed(() => {
    const texto = this.busqueda();
    const tipo = this.filtroTipo();
    const origen = this.filtroOrigen();
    const medio = this.filtroMedio();
    return this.todos().filter(({ movimiento, contraparte }) => {
      const m = movimiento ?? {};
      return (
        (tipo === '' || m.tipo === tipo) &&
        (origen === '' || m.tipoOrigen === origen) &&
        (medio === '' || m.medio === medio) &&
        coincideConBusqueda(texto, [
          // Todo lo que muestra la fila: fecha y hora, tipo, origen, quien, concepto, medio e importe.
          this.instante(m.registradoEn),
          this.tipoEnPalabras(m.tipo),
          this.origenEnPalabras(m.tipoOrigen),
          contraparte?.nombre,
          m.concepto,
          m.medio ? this.medioEnPalabras(m.medio) : null,
          this.importeConSigno(m),
        ])
      );
    });
  });

  protected readonly tabla = tablaLocal(this.filas, {
    columnas: {
      fecha: (f) => f.movimiento?.registradoEn ?? f.movimiento?.fechaNegocio,
      tipo: (f) => tipoDeMovimientoEnPalabras(f.movimiento?.tipo),
      quien: (f) => f.contraparte?.nombre ?? f.movimiento?.concepto,
      medio: (f) => medioEnPalabras(f.movimiento?.medio),
      importe: (f) => (restaDelSaldo(f.movimiento?.tipo) ? -1 : 1) * (f.movimiento?.importe ?? 0),
    },
  });

  // ------------------------------------------------------------------ En vivo

  /** Filas que acaban de entrar; las de `nuevos` llevan ademas la etiqueta. */
  protected readonly recien = new MarcasTemporales<number>();
  protected readonly nuevos = new MarcasTemporales<number>();
  protected readonly aviso = signal<AvisoFlotante | null>(null);
  /** Altas anunciadas que esperan la relectura; `true` si hay que avisarlas (no son propias). */
  private readonly altasPendientes = new Map<number, boolean>();
  private pedidoDeAviso?: Subscription;

  // ------------------------------------------------------------------ Detalle

  protected readonly detalle = signal<MovimientoDelPeriodo | null>(null);
  protected readonly motivoReversion = signal('');
  protected readonly revirtiendo = signal(false);
  protected readonly enviandoReversion = signal(false);
  protected readonly errorReversion = signal('');

  /** Id del movimiento original → la reversión que lo compensa (si está en el período). */
  private readonly reversiones = computed(() => {
    const mapa = new Map<number, MovimientoDeCaja>();
    for (const { movimiento } of this.todos()) {
      if (movimiento?.movimientoOrigenId != null) {
        mapa.set(movimiento.movimientoOrigenId, movimiento);
      }
    }
    return mapa;
  });

  protected readonly revertidoPor = computed(() => {
    const id = this.detalle()?.movimiento?.id;
    return id === undefined ? null : (this.reversiones().get(id) ?? null);
  });

  /** El original que revierte el movimiento del detalle, si cayó en el período. */
  protected readonly revierteA = computed(() => {
    const origenId = this.detalle()?.movimiento?.movimientoOrigenId;
    if (origenId == null) {
      return null;
    }
    return this.todos().find((f) => f.movimiento?.id === origenId)?.movimiento ?? null;
  });

  /**
   * Sólo lo manual se revierte acá: un cobro se deshace anulándolo en Pagos y saldos (revertirlo
   * dejaría el comprobante vigente). El backend decide igual; esto es UX.
   */
  protected readonly sePuedeRevertir = computed(() => {
    const m = this.detalle()?.movimiento;
    return (
      this.hayCajaAbierta() &&
      m?.id !== undefined &&
      m.tipoOrigen === MovimientoDeCajaTipoOrigenEnum.MANUAL &&
      this.revertidoPor() === null
    );
  });

  // ------------------------------------------------------------------ Registrar

  protected readonly panelAbierto = signal(false);
  protected readonly sentido = signal<Sentido>('INGRESO');
  protected readonly clase = signal<ClaseDeRegistro | null>(null);
  /** Con la clase elegida, la elección se pliega en una línea; «Cambiar» la vuelve a abrir. */
  protected readonly eligiendo = signal(true);
  protected readonly claseElegida = computed(
    () => this.opcionesDeClase().find((o) => o.clase === this.clase()) ?? null,
  );

  protected readonly opcionesDeClase = computed<readonly OpcionDeClase[]>(() => {
    const cobra = this.permisos.tiene(PERMISO_COBRO_REGISTER);
    if (this.sentido() === 'INGRESO') {
      return [
        ...(cobra
          ? [
              {
                clase: 'OBRA_SOCIAL' as const,
                etiqueta: 'Pago de una obra social',
                descripcion: 'Una transferencia que paga una o más liquidaciones presentadas.',
              },
              {
                clase: 'PACIENTE' as const,
                etiqueta: 'Cobro a un paciente',
                descripcion: 'Lo que paga un paciente: sesiones, coseguro o un anticipo.',
              },
            ]
          : []),
        {
          clase: 'OTRO_INGRESO',
          etiqueta: 'Otro ingreso',
          descripcion: 'Plata que entra sin deuda detrás: cambio para el día, un aporte.',
        },
      ];
    }
    return [
      {
        clase: 'FACTURA',
        etiqueta: 'Factura o deuda a pagar',
        descripcion: 'Honorarios, alquiler, servicios: queda registrada y se paga después.',
      },
      {
        clase: 'GASTO_EN_EL_ACTO',
        etiqueta: 'Gasto pagado en el acto',
        descripcion: 'Un gasto menor que sale ahora: insumos, un envío, un retiro.',
      },
    ];
  });

  // Obra social
  protected readonly financiadores = signal<readonly FinanciadorResponse[]>([]);
  protected readonly financiadorId = signal<number | null>(null);
  protected readonly cuentaDeFinanciador = signal<EstadoDeCuentaDeFinanciador | null>(null);
  protected readonly cargaDeFinanciador = signal<Carga | null>(null);

  // Paciente
  protected readonly puedeBuscarPacientes = computed(() =>
    this.permisos.tiene(PERMISO_PACIENTE_READ),
  );
  protected readonly textoPaciente = signal('');
  protected readonly pacientes = signal<readonly PersonaResponse[] | null>(null);
  /** El paciente elegido: su cobro se registra en este mismo panel. */
  protected readonly pacienteACobrar = signal<PersonaResponse | null>(null);
  protected readonly buscandoPaciente = signal(false);
  protected readonly errorPaciente = signal('');

  // Manual (otro ingreso o gasto en el acto)
  protected readonly cajaAbierta = signal<boolean | null>(null);
  // Un pedido nuevo (o un cambio de sede) cancela el anterior: la respuesta que llega tarde no pisa la vigente.
  private pedidoDeLista?: Subscription;
  private pedidoDeCuenta?: Subscription;
  private pedidoDePacientes?: Subscription;
  private pedidoDeCaja?: Subscription;
  private pedidoDeFinanciadores?: Subscription;
  /** Día de negocio de la caja abierta: si no es hoy, lo que se registre queda en ese día. */
  protected readonly fechaDeLaCajaAbierta = signal<string | null>(null);
  protected readonly cajaDeOtroDia = computed(() => {
    const fecha = this.fechaDeLaCajaAbierta();
    return fecha !== null && fecha !== this.dia.hoy() ? fecha : null;
  });
  protected readonly importeManual = signal('');
  protected readonly medioManual = signal<string>(RegistrarMovimientoDeCajaMedioEnum.EFECTIVO);
  protected readonly conceptoManual = signal('');
  protected readonly enviandoManual = signal(false);
  /** Segundo paso del alta manual: se muestra el resumen y recién «Confirmar» registra (09/12/2026). */
  protected readonly confirmandoManual = signal(false);
  protected readonly importeConfirmado = computed(() => {
    const centavos = centavosDeTexto(this.importeManual());
    return centavos === null ? 0 : deCentavos(centavos);
  });
  protected readonly errorManual = signal('');
  private claveManual = nuevaClaveDeIntento();

  protected readonly importeManualInvalido = computed(
    () => this.importeManual().trim() !== '' && (centavosDeTexto(this.importeManual()) ?? 0) <= 0,
  );
  protected readonly manualValido = computed(() => {
    const centavos = centavosDeTexto(this.importeManual());
    return centavos !== null && centavos > 0 && this.conceptoManual().trim() !== '';
  });

  constructor() {
    const enVivo = inject(CambiosEnVivo);
    enVivo
      .cambios('caja')
      .pipe(juntar(400), takeUntilDestroyed())
      .subscribe((lote) => this.alCambiarEnVivo(lote));
    enVivo.reconectado.pipe(takeUntilDestroyed()).subscribe(() => this.cargar(true));
    inject(DestroyRef).onDestroy(() => this.olvidarLoEnVivo());

    if (this.reabrir !== null) {
      this.desde.set(this.reabrir.desde);
      this.fechasElegidas = true;
    }
    let primerContexto = true;
    this.dia.alinear(
      () => this.hasta(),
      (hoy) => {
        this.hasta.set(hoy);
        if (!this.fechasElegidas) {
          this.desde.set(this.inicioDelPeriodo(hoy));
        }
        this.cargar();
      },
    );
    effect(() => {
      // Cambiar de sede u organización no puede dejar movimientos de la anterior.
      this.tenant.claveDeContexto();
      untracked(() => {
        this.olvidarLoEnVivo();
        this.cancelarPedidosDelPanel();
        this.pedidoDeFinanciadores?.unsubscribe();
        this.enviandoManual.set(false);
        this.enviandoReversion.set(false);
        this.cerrarPanel();
        this.cerrarDetalle();
        this.financiadores.set([]);
        if (!primerContexto) {
          this.fechasElegidas = false;
          this.reabrir = null;
        }
        primerContexto = false;
        this.cargar();
      });
    });
    effect(() => {
      // La jornada abierta puede venir de días atrás: el período arranca en su día para mostrarla.
      const jornada = this.fechaDeLaJornada();
      untracked(() => {
        if (this.fechasElegidas || jornada === null) {
          return;
        }
        const desde = this.inicioDelPeriodo(this.hasta());
        if (desde !== this.desde()) {
          this.desde.set(desde);
          this.cargar();
        }
      });
    });
  }

  /** El día de la jornada abierta si es anterior a `hoy`; si no, `hoy`. */
  private inicioDelPeriodo(hoy: string): string {
    const jornada = this.fechaDeLaJornada();
    return jornada !== null && jornada < hoy ? jornada : hoy;
  }

  /**
   * Lee el periodo. En silencio (un cambio en vivo) la tabla se queda como esta mientras llega, en
   * la misma pagina, y un fallo no la vacia.
   */
  cargar(enSilencio = false): void {
    const consultorioId = this.tenant.consultorioId();
    const desde = this.desde();
    const hasta = this.hasta();
    if (consultorioId === null) {
      this.pedidoDeLista?.unsubscribe();
      this.carga.set({ tipo: 'error', mensaje: 'Elegí una sede para ver sus movimientos.' });
      return;
    }
    if (desde === '' || hasta === '' || desde > hasta) {
      this.pedidoDeLista?.unsubscribe();
      this.carga.set({ tipo: 'error', mensaje: 'La fecha desde no puede ser posterior a hasta.' });
      return;
    }
    const silencioso = enSilencio && this.carga().tipo === 'listo';
    // Una relectura con la tabla a la vista no la desmonta: sólo la primera carga muestra el aviso.
    if (this.carga().tipo !== 'listo') {
      this.carga.set({ tipo: 'cargando' });
    }
    this.pedidoDeLista?.unsubscribe();
    this.pedidoDeLista = forkJoin({
      lista: this.caja.movimientosDelPeriodo({
        consultorioId,
        desde,
        hasta,
        limite: LIMITE_DEL_PERIODO,
        desplazamiento: 0,
      }),
      resumen: this.caja.resumenDeMovimientos(consultorioId, desde, hasta),
    }).subscribe({
      next: ({ lista, resumen }) => {
        if (silencioso) {
          this.tabla.conservandoPagina(() => this.todos.set(lista));
        } else {
          this.todos.set(lista);
        }
        this.resumen.set(resumen);
        this.carga.set({ tipo: 'listo' });
        this.reabrirAlVolver(lista);
        this.atenderAltas(consultorioId, lista);
      },
      error: (error: unknown) => {
        if (silencioso) {
          return;
        }
        this.todos.set([]);
        this.resumen.set(null);
        this.carga.set({ tipo: 'error', mensaje: traducirErrorCaja(error).mensaje });
      },
    });
  }

  // ------------------------------------------------------------------ Cambios en vivo

  private alCambiarEnVivo(lote: readonly CambioEnVivo[]): void {
    for (const cambio of lote) {
      if (cambio.tipo === 'alta') {
        for (const id of cambio.ids) {
          this.altasPendientes.set(id, !cambio.propio);
        }
      }
    }
    this.cargar(true);
  }

  private olvidarLoEnVivo(): void {
    this.pedidoDeAviso?.unsubscribe();
    this.altasPendientes.clear();
    this.recien.limpiar();
    this.nuevos.limpiar();
    this.aviso.set(null);
  }

  /** Marca las filas que entraron y avisa de las ajenas, esten o no a la vista. */
  private atenderAltas(consultorioId: number, lista: readonly MovimientoDelPeriodo[]): void {
    if (this.altasPendientes.size === 0) {
      return;
    }
    const altas = new Map(this.altasPendientes);
    this.altasPendientes.clear();
    const entraron = lista.filter((f) => altas.has(f.movimiento?.id ?? 0));
    this.recien.marcar(entraron.map((f) => f.movimiento!.id!));
    this.nuevos.marcar(
      entraron.filter((f) => !esReversion(f.movimiento!)).map((f) => f.movimiento!.id!),
    );

    const aAvisar = [...altas].filter(([, avisar]) => avisar).map(([id]) => id);
    if (aAvisar.length === 0) {
      return;
    }
    const avisar = (filas: readonly MovimientoDelPeriodo[]): void => {
      // Una reversion no es algo nuevo: se marca, sin aviso.
      const nuevas = filas.filter(
        (f) => aAvisar.includes(f.movimiento?.id ?? 0) && !esReversion(f.movimiento!),
      );
      if (nuevas.length > 0) {
        this.aviso.set(this.avisoDeAltas(nuevas));
      }
    };
    this.pedidoDeAviso?.unsubscribe();
    if (aAvisar.every((id) => lista.some((f) => f.movimiento?.id === id))) {
      avisar(lista);
      return;
    }
    // Quedo fuera de las fechas elegidas: se busca en las de la jornada, que es donde se asienta.
    const hoy = this.dia.hoy();
    this.pedidoDeAviso = this.caja
      .movimientosDelPeriodo({
        consultorioId,
        desde: this.inicioDelPeriodo(hoy),
        hasta: hoy,
        limite: LIMITE_DEL_PERIODO,
        desplazamiento: 0,
      })
      .subscribe({
        next: (delDia) => {
          const enPantalla = new Set(lista.map((f) => f.movimiento?.id));
          avisar([...lista, ...delDia.filter((f) => !enPantalla.has(f.movimiento?.id))]);
        },
        error: () => avisar(lista),
      });
  }

  private avisoDeAltas(filas: readonly MovimientoDelPeriodo[]): AvisoFlotante {
    const aLaVista = new Set(this.filas().map((f) => f.movimiento?.id));
    const fuera = filas.filter((f) => !aLaVista.has(f.movimiento?.id));
    if (filas.length > 1) {
      return {
        titulo: `Entraron ${filas.length} movimientos nuevos`,
        detalle:
          fuera.length === 0
            ? 'Quedaron marcados en la lista.'
            : 'Algunos no entran en el filtro que estás usando.',
      };
    }
    const fila = filas[0];
    const m = fila.movimiento!;
    const nombre = fila.contraparte?.nombre;
    const titulo =
      m.tipoOrigen === MovimientoDeCajaTipoOrigenEnum.COBRO
        ? `Cobro nuevo: ${this.importeDe(m)}${nombre ? ` de ${nombre}` : ''}`
        : `${restaDelSaldo(m.tipo) ? 'Egreso' : 'Ingreso'} nuevo: ${this.importeDe(m)}`;
    const detalle = [this.momentoDe(m.registradoEn), m.medio ? this.medioEnPalabras(m.medio) : '']
      .filter(Boolean)
      .join(' · ');
    if (fuera.length === 0 && this.vista() === 'movimientos') {
      return { titulo, detalle };
    }
    return {
      titulo,
      detalle: fuera.length === 0 ? detalle : `${detalle}. No entra en el filtro que estás usando.`,
      accion: { etiqueta: 'Ver el movimiento', ejecutar: () => this.verDetalle(fila) },
    };
  }

  private importeDe(movimiento: MovimientoDeCaja): string {
    return importeEnPalabras(movimiento.importe, movimiento.moneda);
  }

  /** "Hoy a las 13:02", o con la fecha si fue otro dia. */
  private momentoDe(instante: string | undefined): string {
    const cuando = new Date(instante ?? '');
    if (Number.isNaN(cuando.getTime())) {
      return '';
    }
    const zona = this.dia.zona();
    const hora = new Intl.DateTimeFormat('es-AR', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: zona || undefined,
    }).format(cuando);
    const fecha = hoyEnZona(zona, cuando);
    return fecha === this.dia.hoy()
      ? `Hoy a las ${hora}`
      : `${fecha.slice(8, 10)}/${fecha.slice(5, 7)} a las ${hora}`;
  }

  protected cambiarDesde(valor: string): void {
    this.fechasElegidas = true;
    this.desde.set(valor);
    this.carga.set({ tipo: 'cargando' });
    this.cargar();
  }

  protected cambiarHasta(valor: string): void {
    this.fechasElegidas = true;
    this.hasta.set(valor);
    this.carga.set({ tipo: 'cargando' });
    this.cargar();
  }

  protected limpiarFiltros(): void {
    this.filtroTipo.set('');
    this.filtroOrigen.set('');
    this.filtroMedio.set('');
    this.busqueda.set('');
  }

  protected importe(valor: number | undefined): string {
    return importeEnPalabras(valor, 'ARS');
  }

  protected importeConSigno(movimiento: MovimientoDeCaja | undefined): string {
    const texto = importeEnPalabras(movimiento?.importe, movimiento?.moneda);
    return restaDelSaldo(movimiento?.tipo) ? `− ${texto}` : `+ ${texto}`;
  }

  /** Adónde ir desde el detalle: la cuenta del paciente, el estado de cuenta o el egreso. */
  protected enlacesDe(fila: MovimientoDelPeriodo): readonly EnlaceDeDetalle[] {
    const c = fila.contraparte;
    if (c?.id === undefined) {
      return [];
    }
    switch (c.tipo) {
      case 'PACIENTE':
        return fila.movimiento?.tipoOrigen === MovimientoDeCajaTipoOrigenEnum.COBRO
          ? [
              {
                etiqueta: 'Ver el cobro',
                ruta: ['/pacientes', c.id, 'cuenta-corriente', 'cobros'],
              },
              { etiqueta: 'Pagos y saldos', ruta: ['/pacientes', c.id, 'cuenta-corriente'] },
            ]
          : [{ etiqueta: 'Pagos y saldos', ruta: ['/pacientes', c.id, 'cuenta-corriente'] }];
      case 'FINANCIADOR':
        return [{ etiqueta: 'Estado de cuenta', ruta: ['/presentaciones/obras-sociales', c.id] }];
      case 'EGRESO':
        return [{ etiqueta: 'Ver el egreso', ruta: ['/egresos', c.id] }];
      default:
        return [];
    }
  }

  /** Antes de ir a otra pantalla desde el detalle: el shell ofrece «Volver a la caja». */
  protected recordarRegreso(fila: MovimientoDelPeriodo): void {
    const movimientoId = fila.movimiento?.id;
    if (movimientoId === undefined) {
      return;
    }
    const valor: MovimientoAReabrir = { movimientoId, desde: this.desde() };
    this.regresos.recordar({
      etiqueta: 'Volver a la caja',
      url: this.router.url,
      clave: REGRESO_A_LA_CAJA,
      valor,
    });
  }

  private reabrirAlVolver(lista: readonly MovimientoDelPeriodo[]): void {
    const id = this.reabrir?.movimientoId;
    this.reabrir = null;
    const fila = id === undefined ? undefined : lista.find((f) => f.movimiento?.id === id);
    if (fila !== undefined) {
      this.verDetalle(fila);
    }
  }

  protected esDetalle(fila: MovimientoDelPeriodo): boolean {
    const id = this.detalle()?.movimiento?.id;
    return id !== undefined && id === fila.movimiento?.id;
  }

  // ------------------------------------------------------------------ Detalle

  protected verDetalle(fila: MovimientoDelPeriodo): void {
    if (this.esDetalle(fila)) {
      return;
    }
    this.detalle.set(fila);
    this.revirtiendo.set(false);
    this.motivoReversion.set('');
    this.errorReversion.set('');
  }

  /** Cierra el detalle y devuelve el foco a la fila que lo abrió (WCAG 2.4.3). */
  protected cerrarDetalle(): void {
    const id = this.detalle()?.movimiento?.id;
    if (this.enviandoReversion()) {
      return;
    }
    this.detalle.set(null);
    this.revirtiendo.set(false);
    this.motivoReversion.set('');
    this.errorReversion.set('');
    if (id !== undefined) {
      this.enfocarDespues(`#ver-movimiento-${id}`);
    }
  }

  protected pedirReversion(): void {
    this.revirtiendo.set(true);
    this.errorReversion.set('');
    this.enfocarDespues('#motivo-reversion');
  }

  protected confirmarReversion(evento: Event): void {
    evento.preventDefault();
    const consultorioId = this.tenant.consultorioId();
    const movimientoId = this.detalle()?.movimiento?.id;
    const motivo = this.motivoReversion().trim();
    if (
      consultorioId === null ||
      movimientoId === undefined ||
      motivo === '' ||
      this.enviandoReversion()
    ) {
      return;
    }
    this.enviandoReversion.set(true);
    this.errorReversion.set('');
    this.caja.revertir(consultorioId, movimientoId, motivo).subscribe({
      next: () => {
        this.enviandoReversion.set(false);
        this.avisos.exito('Movimiento revertido', {
          descripcion: 'El original queda en el listado, compensado.',
        });
        this.cerrarDetalle();
        this.cargar();
        this.cambio.emit();
      },
      error: (error: unknown) => {
        this.enviandoReversion.set(false);
        this.errorReversion.set(traducirErrorCaja(error).mensaje);
      },
    });
  }

  private enfocarDespues(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }

  // ------------------------------------------------------------------ Panel de registro

  abrirPanel(): void {
    this.cerrarDetalle();
    this.sentido.set('INGRESO');
    this.clase.set(null);
    this.panelAbierto.set(true);
  }

  /** Registrar con Egreso → Factura ya elegidos: lo pide la pestaña «Por pagar». */
  protected abrirAltaDeEgreso(): void {
    this.abrirPanel();
    this.sentido.set('EGRESO');
    this.clase.set('FACTURA');
    this.eligiendo.set(false);
  }

  /** El borrador quedó cargado: se confirma y se paga en su detalle. */
  protected egresoCreado(egreso: Egreso): void {
    this.panelAbierto.set(false);
    this.confirmandoManual.set(false);
    this.clase.set(null);
    this.egresosPorPagar()?.recargar();
    this.avisos.exito('Egreso cargado en borrador', {
      descripcion: 'Se corrige hasta confirmarlo con su comprobante.',
    });
    this.egresoAbierto.set(egreso.id ?? null);
  }

  /** Detalle de un egreso en el panel lateral, sin salir de la Caja (08/12/2026). */
  protected abrirEgreso(id: number): void {
    this.egresoAbierto.set(id);
  }

  protected cerrarEgreso(): void {
    this.egresoAbierto.set(null);
    // Confirmar, pagar o anular cambia la fila: se relee al volver.
    this.egresosPorPagar()?.recargar();
  }

  protected cerrarPanel(): void {
    if (this.enviandoManual() || this.altaDeEgreso()?.ocupado()) {
      return;
    }
    this.cancelarPedidosDelPanel();
    this.panelAbierto.set(false);
    this.clase.set(null);
    this.financiadorId.set(null);
    this.cuentaDeFinanciador.set(null);
    this.cargaDeFinanciador.set(null);
    this.textoPaciente.set('');
    this.pacientes.set(null);
    this.pacienteACobrar.set(null);
    this.errorPaciente.set('');
    this.importeManual.set('');
    this.conceptoManual.set('');
    this.errorManual.set('');
  }

  private cancelarPedidosDelPanel(): void {
    this.pedidoDeCuenta?.unsubscribe();
    this.pedidoDePacientes?.unsubscribe();
    this.pedidoDeCaja?.unsubscribe();
    this.buscandoPaciente.set(false);
  }

  protected elegirSentido(sentido: Sentido): void {
    if (this.sentido() !== sentido) {
      this.sentido.set(sentido);
      this.clase.set(null);
    }
  }

  protected elegirClase(clase: ClaseDeRegistro): void {
    this.clase.set(clase);
    this.eligiendo.set(false);
    this.confirmandoManual.set(false);
    this.errorManual.set('');
    if (clase === 'OBRA_SOCIAL' && this.financiadores().length === 0) {
      this.pedidoDeFinanciadores?.unsubscribe();
      this.pedidoDeFinanciadores = this.presentaciones.financiadoresActivos().subscribe({
        next: (lista) => this.financiadores.set(lista),
        error: () => this.financiadores.set([]),
      });
    }
    if (clase === 'OTRO_INGRESO' || clase === 'GASTO_EN_EL_ACTO') {
      this.claveManual = nuevaClaveDeIntento();
      this.leerCaja();
    }
  }

  // Obra social

  protected elegirFinanciador(valor: string): void {
    const id = valor === '' ? null : Number(valor);
    this.financiadorId.set(id);
    this.cuentaDeFinanciador.set(null);
    this.cargarCuentaDeFinanciador();
  }

  protected cargarCuentaDeFinanciador(): void {
    const consultorioId = this.tenant.consultorioId();
    const financiadorId = this.financiadorId();
    this.pedidoDeCuenta?.unsubscribe();
    if (consultorioId === null || financiadorId === null) {
      this.cargaDeFinanciador.set(null);
      return;
    }
    this.cargaDeFinanciador.set({ tipo: 'cargando' });
    this.pedidoDeCuenta = this.presentaciones
      .estadoDeCuenta(consultorioId, financiadorId)
      .subscribe({
        next: (cuenta) => {
          this.cuentaDeFinanciador.set(cuenta);
          this.cargaDeFinanciador.set({ tipo: 'listo' });
        },
        error: (error: unknown) =>
          this.cargaDeFinanciador.set({
            tipo: 'error',
            mensaje: traducirErrorPresentacion(error).mensaje,
          }),
      });
  }

  /** El cobro del paciente quedo registrado: el panel sigue con el comprobante y la lista se relee. */
  protected cobroDePacienteRegistrado(): void {
    this.cargar();
    this.cambio.emit();
  }

  protected ingresoDeFinanciadorRegistrado(): void {
    this.cerrarPanel();
    this.cargar();
    this.cambio.emit();
  }

  // Paciente

  protected buscarPaciente(evento: Event): void {
    evento.preventDefault();
    const texto = this.textoPaciente().trim();
    if (texto.length < 2 || this.buscandoPaciente()) {
      return;
    }
    this.buscandoPaciente.set(true);
    this.errorPaciente.set('');
    this.pedidoDePacientes = this.billing.buscarPacientes(texto).subscribe({
      next: (lista) => {
        this.buscandoPaciente.set(false);
        this.pacientes.set(lista);
      },
      error: () => {
        this.buscandoPaciente.set(false);
        this.pacientes.set(null);
        this.errorPaciente.set('No pudimos buscar pacientes. Volvé a intentar.');
      },
    });
  }

  protected nombreDe(persona: PersonaResponse): string {
    return [persona.apellido, persona.nombre].filter(Boolean).join(', ');
  }

  // Manual

  private leerCaja(): void {
    const consultorioId = this.tenant.consultorioId();
    if (consultorioId === null) {
      return;
    }
    this.cajaAbierta.set(null);
    this.fechaDeLaCajaAbierta.set(null);
    this.pedidoDeCaja?.unsubscribe();
    this.pedidoDeCaja = this.caja.jornadaAbierta(consultorioId).subscribe({
      next: (jornadas) => {
        this.cajaAbierta.set(jornadas.length > 0);
        this.fechaDeLaCajaAbierta.set(jornadas[0]?.fechaNegocio ?? null);
      },
      // Si no se pudo leer, se deja intentar: el servidor dirá si la caja está cerrada.
      error: () => this.cajaAbierta.set(true),
    });
  }

  protected cambiarImporteManual(valor: string): void {
    // El blur reescribe el importe con decimales: si no cambió, la clave se conserva para que un reintento no duplique.
    const mismoMonto = centavosDeTexto(valor) === centavosDeTexto(this.importeManual());
    this.importeManual.set(valor);
    if (!mismoMonto) {
      this.claveManual = nuevaClaveDeIntento();
    }
  }

  protected cambiarMedioManual(valor: string): void {
    this.medioManual.set(valor);
    this.claveManual = nuevaClaveDeIntento();
  }

  protected cambiarConceptoManual(valor: string): void {
    this.conceptoManual.set(valor);
    this.claveManual = nuevaClaveDeIntento();
  }

  protected registrarManual(evento: Event): void {
    evento.preventDefault();
    const consultorioId = this.tenant.consultorioId();
    const centavos = centavosDeTexto(this.importeManual());
    if (
      consultorioId === null ||
      centavos === null ||
      !this.manualValido() ||
      this.cajaAbierta() === false ||
      this.enviandoManual()
    ) {
      return;
    }
    if (!this.confirmandoManual()) {
      this.confirmandoManual.set(true);
      return;
    }
    const concepto = this.conceptoManual().trim();
    const tipo =
      this.clase() === 'GASTO_EN_EL_ACTO'
        ? RegistrarMovimientoDeCajaTipoEnum.EGRESO
        : RegistrarMovimientoDeCajaTipoEnum.INGRESO;
    this.enviandoManual.set(true);
    this.errorManual.set('');
    this.caja
      .registrarMovimiento(consultorioId, {
        tipo,
        medio: this.medioManual() as RegistrarMovimientoDeCajaMedioEnum,
        importe: deCentavos(centavos),
        concepto,
        idempotencyKey: this.claveManual,
      })
      .subscribe({
        next: () => {
          this.enviandoManual.set(false);
          this.avisos.exito(
            tipo === RegistrarMovimientoDeCajaTipoEnum.EGRESO
              ? 'Gasto registrado'
              : 'Ingreso registrado',
            { descripcion: `${concepto} · ${this.importe(deCentavos(centavos))}` },
          );
          this.cerrarPanel();
          this.cargar();
          this.cambio.emit();
        },
        error: (error: unknown) => {
          this.enviandoManual.set(false);
          this.confirmandoManual.set(false);
          const traducido = traducirErrorCaja(error);
          if (traducido.renovarClave === true) {
            this.claveManual = nuevaClaveDeIntento();
          }
          this.errorManual.set(traducido.mensaje);
        },
      });
  }
}
