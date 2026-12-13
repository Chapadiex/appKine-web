import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { cabeceraDePersona } from '../../../../core/services/cabecera-de-persona';
import { CabeceraDeFicha } from '../../../../shared/components/cabecera-de-ficha/cabecera-de-ficha';
import { RouterLink } from '@angular/router';
import { Subscription, catchError, concat, filter, forkJoin, of, tap } from 'rxjs';

import { avisoDeCobros } from '../../../../core/models/avisos-en-vivo';
import { CambioEnVivo, CambiosEnVivo } from '../../../../core/services/cambios-en-vivo';
import {
  AvisoEnVivo,
  AvisoFlotante,
} from '../../../../shared/components/aviso-en-vivo/aviso-en-vivo';
import { juntar } from '../../../../shared/utils/juntar';
import { MarcasTemporales } from '../../../../shared/utils/marcas-temporales';
import { BillingApi } from '../../services/billing-api';
import { ConfirmacionConMotivo } from '../../../../shared/components/confirmacion-con-motivo/confirmacion-con-motivo';
import { Cobro } from '../../../../api/generated/model/cobro';
import {
  Obligacion,
  ObligacionConceptoEnum,
  ObligacionEstadoEnum,
} from '../../../../api/generated/model/obligacion';
import { ErrorCobro, traducirErrorCobro } from '../../models/cobro-errors';
import { aCentavos, centavosDeTexto, deCentavos, sumaDeCentavos } from '../../models/dinero';
import { instanteEnPalabras } from '../../models/etiquetas-de-cobro';
import {
  deudasImputables,
  estaAnulado,
  nuevaClaveDeIntento,
  saldoAFavorEnCentavos,
} from '../../models/operaciones-de-cobro';
import { PERMISO_COBRO_REGISTER, PERMISO_PACIENTE_READ } from '../../../../core/models/permisos';
import { PermisoDirective } from '../../../../shared/directives/permiso.directive';
import { PersonaResponse } from '../../../../api/generated/model/persona-response';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import {
  CausaObligacion,
  ErrorObligacion,
  hayQueRecargar,
  traducirErrorObligacion,
} from '../../models/obligacion-errors';
import {
  claseDeEstado,
  conceptoDeClase,
  conceptoEnPalabras,
  esDeClase,
  esDeVenta,
  origenEnPalabras,
  estadoEnPalabras,
  fechaEnPalabras,
  importeEnPalabras,
  sePuedeAnular,
} from '../../models/etiquetas-de-obligacion';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { filtrarPorBusqueda } from '../../../../shared/utils/busqueda-local';
import { PanelLateral } from '../../../../shared/components/panel-lateral/panel-lateral';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { ColumnaOrdenable } from '../../../../shared/components/tabla/columna-ordenable';
import { Icono } from '../../../../shared/components/icono/icono';
import { PieDeTabla } from '../../../../shared/components/tabla/pie-de-tabla';
import { Filtros } from '../../../../shared/components/filtros/filtros';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { tablaLocal } from '../../../../shared/components/tabla/tabla-local';
import { Importe } from '../../../../shared/directives/importe.directive';
import { RegistroDeCobroPage } from '../registro-de-cobro/registro-de-cobro-page';
import { VolverAlOrigen } from '../../../../shared/components/volver-al-origen/volver-al-origen';

/** En cual de los tres estados esta el listado. No es paginado: el backend devuelve un array. */
type EstadoCuenta =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'listo'; readonly obligaciones: readonly Obligacion[] }
  | { readonly tipo: 'error'; readonly mensaje: string; readonly faltaContexto: boolean };

/**
 * La cuenta corriente de un paciente (M18, AKINE-07.01).
 *
 * <p>Cuelga del padron —`/pacientes/:personaId/cuenta-corriente`— porque asi es como se llega:
 * primero se busca a la persona y despues se mira que debe. No es una seccion del menu principal y
 * no puede serlo: sin una persona elegida no hay ninguna consulta que hacer.
 *
 * <h2>1. La deuda es de la ORGANIZACION, y la pantalla lo dice</h2>
 *
 * <p>El `consultorioId` de la URL de la API es de donde sale el tenant y contra donde se evalua
 * `cobro:register`, <b>no</b> un filtro. Un paciente que se atendio en dos sedes del mismo centro
 * tiene una sola cuenta corriente. Presentarla como "la deuda de esta sede" seria falso y
 * obligaria al administrativo a sumar de memoria entre pantallas.
 *
 * <h2>2. Aca no se hace aritmetica de plata, y por eso no hay total</h2>
 *
 * <p>Los importes llegan como `number` porque el contrato no tiene otra cosa, y un `number` es un
 * flotante binario: sumar veinte saldos produce centavos que no cuadran contra la base, que si
 * guarda decimales exactos. El backend no devuelve ningun total y esta pantalla <b>no lo
 * calcula</b>: un total inventado con punto flotante es el numero que despues alguien le dice a un
 * paciente. Lo unico que se hace con un importe es formatearlo con `Intl.NumberFormat` y la
 * `moneda` que vino en la respuesta.
 *
 * <h2>3. `snapshotPrecio` es historia, no el precio de hoy</h2>
 *
 * <p>Es el precio de la oferta <b>al momento de devengar</b>. Editar la oferta manana no cambia
 * una cuenta corriente ya emitida, y la pantalla lo rotula asi en vez de dejarlo como "precio" a
 * secas: leerlo como el precio vigente haria que alguien "corrija" una deuda vieja que esta bien.
 *
 * <h2>4. Anular exige motivo, y el rechazo por cobros no dice "no se puede"</h2>
 *
 * <p>El motivo no es opcional aca —a diferencia de activar un perfil de paciente— porque una deuda
 * que se borra sin explicacion es exactamente lo que una auditoria busca. Se usa
 * {@link ConfirmacionConMotivo} con su default: `motivoObligatorio` vale `true`.
 *
 * <p>Cuando la deuda ya tiene cobros imputados, el 409 <b>no</b> se muestra como una prohibicion:
 * hay algo que hacer y es una devolucion (M19). Ademas se muestra <b>cuanto se cobro ya</b>, que
 * es el dato que hace decidible el paso siguiente, formateado con la moneda de esa obligacion.
 *
 * <h2>5. El caso que rompe la pantalla</h2>
 *
 * <p>Cambiar de organizacion o de consultorio con un panel de anulacion abierto. El `effect` de
 * contexto cierra los paneles, limpia los avisos y recarga: un motivo a medio escribir apuntando a
 * una deuda de otra organizacion es la fuga de tenant que el aislamiento existe para evitar.
 */
@Component({
  selector: 'app-cuenta-corriente-page',
  imports: [
    VolverAlOrigen,
    Importe,
    PanelLateral,
    Alerta,
    CabeceraDeFicha,
    Ayuda,
    ColumnaOrdenable,
    Icono,
    PieDeTabla,
    Filtros,
    EstadoVacio,
    RouterLink,
    ConfirmacionConMotivo,
    PermisoDirective,
    RegistroDeCobroPage,
    AvisoEnVivo,
  ],
  templateUrl: './cuenta-corriente-page.html',
  styleUrls: [
    '../../billing.css',
    './cuenta-corriente.css',
    '../../../../shared/styles/en-vivo.css',
  ],
})
export class CuentaCorrientePage {
  private readonly diaDeLaSede = inject(DiaDeLaSede);
  private readonly api = inject(BillingApi);
  private readonly avisos = inject(AvisosStore);
  private readonly tenantContext = inject(TenantContextStore);

  /** De la ruta. `withComponentInputBinding` lo liga solo. */
  readonly personaId = input.required<string>();

  protected readonly PERMISO_COBRO_REGISTER = PERMISO_COBRO_REGISTER;
  protected readonly PERMISO_PACIENTE_READ = PERMISO_PACIENTE_READ;

  /** Panel de "Registrar un cobro" abierto. */
  protected readonly cobrando = signal(false);
  /**
   * La ruta hermana de los cobros, absoluta: el enlace relativo depende de la ruta activa y se
   * rompe en silencio el dia que esta pantalla se monte en otro lado.
   */
  protected readonly rutaCobros = computed(
    () => `/pacientes/${this.personaId()}/cuenta-corriente/cobros`,
  );
  /**
   * Los pases de la persona (`features/activity`), donde se anula la deuda de una venta: anular el
   * pase anula pase y deuda juntos (contrato 0.114.0). La ruta va escrita y no importada, porque
   * un feature no importa de otro (ADR-0004).
   */
  protected readonly rutaPases = computed(() => `/pacientes/${this.personaId()}/pases`);

  protected readonly estadoEnPalabras = estadoEnPalabras;
  protected readonly claseDeEstado = claseDeEstado;
  protected readonly conceptoEnPalabras = conceptoEnPalabras;
  protected readonly origenEnPalabras = origenEnPalabras;
  protected readonly fechaEnPalabras = (valor: string | undefined): string =>
    fechaEnPalabras(valor, this.diaDeLaSede.zona());
  protected readonly sePuedeAnular = sePuedeAnular;
  protected readonly esDeVenta = esDeVenta;
  protected readonly esDeClase = esDeClase;

  /** Inicio de cada clase de las deudas `ASISTENCIA_CLASE`, por `claseId` (U-39). */
  private readonly inicioDeClases = signal<Readonly<Record<number, string>>>({});

  /** `Clase del 20/10`, o `Clase asistida` mientras la fecha no llega o si no se pudo leer. */
  protected conceptoDeClase(obligacion: Obligacion): string {
    const inicio =
      obligacion.claseId === undefined ? undefined : this.inicioDeClases()[obligacion.claseId];
    return conceptoDeClase(inicio, this.diaDeLaSede.zona());
  }

  protected readonly estado = signal<EstadoCuenta>({ tipo: 'cargando' });
  protected readonly persona = signal<PersonaResponse | null>(null);

  protected readonly cabecera = cabeceraDePersona(() => ({
    personaId: this.personaId(),
    persona: this.persona(),
    actual: 'cuenta-corriente',
  }));

  /** Deuda que se esta anulando, o `null`. Solo una a la vez. */
  protected readonly objetivo = signal<Obligacion | null>(null);

  /**
   * La deuda del panel de anulacion. El panel lateral vive fuera de la tabla (refactor UX/UI del
   * 28/10/2026), asi que la busca en la pagina en vez de recibirla del `@for` de la fila.
   */
  protected readonly obligacionEnPanel = computed(() => {
    const objetivo = this.objetivo();
    return objetivo === null
      ? null
      : (this.obligaciones().find((obligacion) => obligacion.id === objetivo.id) ?? objetivo);
  });

  protected readonly enviando = signal(false);
  protected readonly errorAccion = signal<ErrorObligacion | null>(null);

  protected readonly obligaciones = computed<readonly Obligacion[]>(() => {
    const actual = this.estado();
    return actual.tipo === 'listo' ? actual.obligaciones : [];
  });

  /**
   * Orden y paginado de la lista completa (plan §3.4). Cada fila trae su propio saldo —no es un
   * saldo corrido—, asi que reordenar no cambia lo que dice ninguna fila; sin orden elegido queda
   * el del servidor.
   */
  /** Busqueda sobre la lista completa (no viaja al servidor): por todo lo que muestra la fila. */
  protected readonly busqueda = signal('');
  protected readonly obligacionesBuscadas = computed<readonly Obligacion[]>(() =>
    filtrarPorBusqueda(this.obligaciones(), this.busqueda(), (obligacion) => [
      // Todo lo que muestra la fila, tal como se lee en la tabla.
      this.fechaEnPalabras(obligacion.devengadaEn),
      obligacion.snapshotNombre,
      esDeClase(obligacion)
        ? this.conceptoDeClase(obligacion)
        : origenEnPalabras(obligacion.origen),
      conceptoEnPalabras(obligacion.concepto),
      obligacion.convenio?.convenioNombre ? `Convenio ${obligacion.convenio.convenioNombre}` : null,
      obligacion.alertaPracticaNoHabilitada
        ? 'Revisar la práctica facturada no está habilitada en la actividad'
        : null,
      this.importe(obligacion, obligacion.snapshotPrecio),
      this.importe(obligacion, obligacion.importeOriginal),
      this.importe(obligacion, obligacion.saldo),
      estadoEnPalabras(obligacion.estado),
      !sePuedeAnular(obligacion) ? obligacion.motivoAnulacion : null,
    ]),
  );

  protected readonly tabla = tablaLocal(this.obligacionesBuscadas, {
    columnas: {
      devengada: (obligacion) => obligacion.devengadaEn ?? null,
      prestacion: (obligacion) => obligacion.snapshotNombre ?? null,
      concepto: (obligacion) => conceptoEnPalabras(obligacion.concepto),
      importe: (obligacion) => obligacion.importeOriginal ?? null,
      saldo: (obligacion) => obligacion.saldo ?? null,
      estado: (obligacion) => estadoEnPalabras(obligacion.estado),
    },
  });

  protected readonly cargando = computed(() => this.estado().tipo === 'cargando');

  protected readonly mensajeError = computed(() => {
    const actual = this.estado();
    return actual.tipo === 'error' ? actual.mensaje : null;
  });

  protected readonly faltaContexto = computed(() => {
    const actual = this.estado();
    return actual.tipo === 'error' && actual.faltaContexto;
  });

  /** `true` si alguna deuda es un coseguro: la parte del financiador vive en otra pantalla. */
  protected readonly hayCoseguros = computed(() =>
    this.obligaciones().some((o) => o.concepto === ObligacionConceptoEnum.COSEGURO),
  );

  /**
   * Lo primero que dice la pantalla (RQ-VOC-02): si la persona está al día o cuántos cargos tienen
   * saldo. Sin importe total: el backend no lo devuelve y sumarlo acá no cuadra al centavo.
   */
  protected readonly situacion = computed(() => {
    if (this.estado().tipo !== 'listo' || this.obligaciones().length === 0) {
      return null;
    }
    const pendientes = this.obligaciones().filter(
      (o) =>
        o.estado === ObligacionEstadoEnum.PENDIENTE || o.estado === ObligacionEstadoEnum.PARCIAL,
    ).length;
    if (pendientes === 0) {
      return { alDia: true, texto: 'No tiene saldo pendiente.' };
    }
    return {
      alDia: false,
      texto:
        pendientes === 1
          ? 'Un cargo todavía tiene saldo por cobrar.'
          : `${pendientes} cargos todavía tienen saldo por cobrar.`,
    };
  });

  protected readonly vacia = computed(
    () => this.estado().tipo === 'listo' && this.obligaciones().length === 0,
  );

  /** Nombre de quien debe, o vacio si la ficha no cargo. La deuda se muestra igual. */
  protected readonly nombreDeLaPersona = computed(() => {
    const ficha = this.persona();
    if (ficha === null) {
      return '';
    }
    return `${ficha.apellido ?? ''}, ${ficha.nombre ?? ''}`.trim();
  });

  /** `true` cuando lo unico util despues del rechazo es volver a leer la cuenta corriente. */
  protected readonly recargable = computed(() => hayQueRecargar(this.causaDelRechazo()));

  private readonly causaDelRechazo = computed<CausaObligacion | null>(
    () => this.errorAccion()?.causa ?? null,
  );

  // -------------------------------------------------------------------------------------
  // F-3: saldo a favor e imputacion posterior
  // -------------------------------------------------------------------------------------

  protected readonly instanteEnPalabras = (valor: string | undefined): string =>
    instanteEnPalabras(valor, this.diaDeLaSede.zona());
  protected readonly importeEnPalabras = importeEnPalabras;

  /**
   * Los cobros de la persona, o `null` si no cargaron. Su fallo no voltea la cuenta corriente:
   * la deuda se sigue viendo y la seccion de saldo a favor dice que no se pudo leer.
   */
  private readonly cobros = signal<readonly Cobro[] | null>([]);
  protected readonly cobrosNoCargaron = computed(() => this.cobros() === null);

  /** Solo los cobros vigentes que todavia tienen algo a favor. */
  protected readonly conSaldoAFavor = computed<readonly Cobro[]>(() =>
    (this.cobros() ?? []).filter((c) => !estaAnulado(c) && saldoAFavorEnCentavos(c) > 0),
  );

  /** Cobros con saldo a favor: tabla interna chica, con orden y pie (UX-14). */
  protected readonly tablaAFavor = tablaLocal(this.conSaldoAFavor, {
    columnas: {
      comprobante: (cobro) => cobro.comprobanteNumero ?? null,
      cobrado: (cobro) => cobro.cobradoEn ?? null,
      total: (cobro) => cobro.total ?? null,
      saldo: (cobro) => cobro.saldoAFavor ?? null,
    },
  });

  /** El cobro cuyo saldo se esta imputando, o `null`. */
  protected readonly imputando = signal<Cobro | null>(null);

  /** El cobro del panel de imputacion, buscado en la lista de saldos a favor. */
  protected readonly cobroImputando = computed(() => {
    const imputando = this.imputando();
    return imputando === null
      ? null
      : (this.conSaldoAFavor().find((cobro) => cobro.id === imputando.id) ?? imputando);
  });
  /** Importe tipeado por deuda, por id de obligacion. Vacio = esa deuda no se toca. */
  protected readonly importesDeImputacion = signal<Readonly<Record<number, string>>>({});
  protected readonly imputacionIntentada = signal(false);
  protected readonly enviandoImputacion = signal(false);
  protected readonly errorImputacion = signal<ErrorCobro | null>(null);
  /** Cuantas imputaciones entraron antes del rechazo. Es un pedido por deuda: puede ser parcial. */
  protected readonly imputadasAntesDelRechazo = signal(0);
  /**
   * Clave por deuda. Se descarta la de una deuda cuando se edita su importe; las demas se reusan,
   * asi reintentar despues de un fallo a mitad de camino no imputa dos veces las que ya entraron.
   */
  private clavesDeImputacion = new Map<number, string>();

  protected readonly deudasDelImputando = computed<readonly Obligacion[]>(() => {
    const cobro = this.imputando();
    return cobro === null ? [] : deudasImputables(cobro, this.obligaciones());
  });

  /** Las lineas con importe, ya en centavos. `null` en el importe si no se entiende. */
  private readonly lineasDeImputacion = computed(() => {
    const importes = this.importesDeImputacion();
    return this.deudasDelImputando()
      .filter((d) => d.id !== undefined && (importes[d.id] ?? '').trim() !== '')
      .map((d) => ({ deuda: d, centavos: centavosDeTexto(importes[d.id as number]) }));
  });

  /** Por que la imputacion no se puede mandar, o `null`. Todo en centavos enteros. */
  protected readonly problemaDeImputacion = computed<string | null>(() => {
    const cobro = this.imputando();
    if (cobro === null) {
      return null;
    }
    const lineas = this.lineasDeImputacion();
    if (lineas.length === 0) {
      return 'Escribi el importe a imputar en al menos una deuda.';
    }
    for (const { deuda, centavos } of lineas) {
      if (centavos === null || centavos <= 0) {
        return `El importe para "${deuda.snapshotNombre ?? 'la deuda'}" tiene que ser mayor que cero, con hasta dos decimales.`;
      }
      if (centavos > (aCentavos(deuda.saldo) ?? 0)) {
        return `El importe para "${deuda.snapshotNombre ?? 'la deuda'}" supera su saldo (${this.importe(deuda, deuda.saldo)}).`;
      }
    }
    const total = sumaDeCentavos(lineas.map((l) => l.centavos ?? 0));
    if (total > saldoAFavorEnCentavos(cobro)) {
      return `Entre todas suman mas que el saldo a favor del cobro (${importeEnPalabras(cobro.saldoAFavor, cobro.moneda)}).`;
    }
    return null;
  });

  // ------------------------------------------------------------------ En vivo

  /** Deudas y cobros que acaban de entrar o cambiar; `nuevos` son los cobros con etiqueta. */
  protected readonly deudasMarcadas = new MarcasTemporales<number>();
  protected readonly cobrosMarcados = new MarcasTemporales<number>();
  protected readonly nuevos = new MarcasTemporales<number>();
  protected readonly situacionMarcada = new MarcasTemporales<'situacion'>();
  protected readonly aviso = signal<AvisoFlotante | null>(null);
  /** Altas anunciadas que esperan la relectura; `true` si hay que avisarlas (no son propias). */
  private readonly altasPendientes = new Map<number, boolean>();
  private pedidos = new Subscription();

  constructor() {
    const enVivo = inject(CambiosEnVivo);
    enVivo
      .cambios('cobros')
      .pipe(
        filter((c) => c.personaIds.includes(Number(this.personaId()))),
        juntar(400),
        takeUntilDestroyed(),
      )
      .subscribe((lote) => this.alCambiarEnVivo(lote));
    enVivo.reconectado.pipe(takeUntilDestroyed()).subscribe(() => this.releer());
    inject(DestroyRef).onDestroy(() => {
      this.pedidos.unsubscribe();
      this.olvidarLoEnVivo();
    });
    // Lo de una persona o una sede no puede quedar marcado ni avisado en otra.
    effect(() => {
      this.personaId();
      this.tenantContext.claveDeContexto();
      untracked(() => this.olvidarLoEnVivo());
    });

    effect(() => {
      // Depende de la ruta y del contexto: cambiar de sede o de organizacion invalida todo lo que
      // hay abierto y todo lo que hay listado.
      this.personaId();
      this.tenantContext.contextEpoch();
      untracked(() => {
        this.cerrarPanel();
        this.cerrarImputacion();
        this.cargar();
      });
    });
  }

  // -------------------------------------------------------------------------------------
  // Carga
  // -------------------------------------------------------------------------------------

  protected cargar(): void {
    this.pedidos.unsubscribe();
    this.pedidos = new Subscription();
    const consultorioId = this.tenantContext.consultorioId();
    const personaId = this.numeroDePersona();
    if (consultorioId === null || personaId === null) {
      this.estado.set({
        tipo: 'error',
        mensaje:
          'Para ver Pagos y saldos hay que saber en que sede estas. Eligi una organización y ' +
          'un consultorio, y volvé a entrar. Tu sesión sigue abierta.',
        faltaContexto: true,
      });
      return;
    }

    this.estado.set({ tipo: 'cargando' });

    // La ficha se pide en paralelo y su fallo se descarta: es el encabezado, no el dato.
    this.api
      .verPersona(personaId)
      .pipe(catchError(() => of(null)))
      .subscribe((ficha) => this.persona.set(ficha));

    // Los cobros, para el saldo a favor. Tambien en paralelo y sin voltear la deuda si fallan.
    this.pedidos.add(
      this.api
        .cobrosDeLaPersona(consultorioId, personaId)
        .pipe(catchError(() => of(null)))
        .subscribe((cobros) => {
          this.cobros.set(cobros);
          this.atenderAltas(cobros);
        }),
    );

    const deudas = this.api.deLaPersona(consultorioId, personaId).subscribe({
      next: (obligaciones) => {
        this.estado.set({ tipo: 'listo', obligaciones });
        this.cargarFechasDeClases(consultorioId, obligaciones);
      },
      error: (error: unknown) => {
        const traducido = traducirErrorObligacion(error);
        this.estado.set({
          tipo: 'error',
          mensaje: traducido.mensaje,
          faltaContexto: traducido.causa === 'sin-contexto',
        });
      },
    });
    this.pedidos.add(deudas);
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
    this.releer();
  }

  /**
   * Relee deudas y cobros sin desmontar nada: ni "Cargando", ni paneles cerrados, ni otra pagina.
   * Marca lo que cambio. Un fallo deja la pantalla como esta.
   */
  private releer(): void {
    const consultorioId = this.tenantContext.consultorioId();
    const personaId = this.numeroDePersona();
    if (this.estado().tipo !== 'listo' || consultorioId === null || personaId === null) {
      this.cargar();
      return;
    }
    this.pedidos.unsubscribe();
    this.pedidos = forkJoin({
      obligaciones: this.api.deLaPersona(consultorioId, personaId),
      cobros: this.api.cobrosDeLaPersona(consultorioId, personaId).pipe(catchError(() => of(null))),
    }).subscribe({
      next: ({ obligaciones, cobros }) => this.aplicar(consultorioId, obligaciones, cobros),
      error: () => undefined,
    });
  }

  private aplicar(
    consultorioId: number,
    obligaciones: readonly Obligacion[],
    cobros: readonly Cobro[] | null,
  ): void {
    const deudasAntes = new Map(this.obligaciones().map((o) => [o.id, firmaDeDeuda(o)]));
    const cobrosAntes = this.cobros();
    const situacionAntes = this.situacion()?.texto;

    this.tabla.conservandoPagina(() => this.estado.set({ tipo: 'listo', obligaciones }));
    this.cargarFechasDeClases(consultorioId, obligaciones, true);
    this.deudasMarcadas.marcar(
      obligaciones.filter((o) => deudasAntes.get(o.id) !== firmaDeDeuda(o)).map((o) => o.id!),
    );
    if (this.situacion()?.texto !== situacionAntes) {
      this.situacionMarcada.marcar(['situacion']);
    }

    if (cobros === null) {
      return;
    }
    this.tablaAFavor.conservandoPagina(() => this.cobros.set(cobros));
    if (cobrosAntes !== null) {
      const antes = new Map(cobrosAntes.map((c) => [c.id, c.saldoAFavor]));
      this.cobrosMarcados.marcar(
        cobros.filter((c) => antes.get(c.id) !== c.saldoAFavor).map((c) => c.id!),
      );
    }
    this.atenderAltas(cobros);
  }

  /** Etiqueta lo que entro y avisa de lo ajeno. */
  private atenderAltas(cobros: readonly Cobro[] | null): void {
    if (cobros === null || this.altasPendientes.size === 0) {
      return;
    }
    const altas = new Map(this.altasPendientes);
    this.altasPendientes.clear();
    const entraron = cobros.filter((c) => altas.has(c.id!) && !estaAnulado(c));
    this.cobrosMarcados.marcar(entraron.map((c) => c.id!));
    this.nuevos.marcar(entraron.map((c) => c.id!));
    const ajenos = entraron.filter((c) => altas.get(c.id!));
    if (ajenos.length > 0) {
      this.aviso.set(
        avisoDeCobros(
          ajenos,
          (c) => importeEnPalabras(c.total, c.moneda),
          this.diaDeLaSede.zona(),
          this.diaDeLaSede.hoy(),
        ),
      );
    }
  }

  private olvidarLoEnVivo(): void {
    this.altasPendientes.clear();
    this.deudasMarcadas.limpiar();
    this.cobrosMarcados.limpiar();
    this.nuevos.limpiar();
    this.situacionMarcada.limpiar();
    this.aviso.set(null);
  }

  /**
   * La fecha de cada clase asistida que genero deuda, pedida a la sede de su obligacion (la
   * clase puede ser de otra sede del centro); la sede activa solo si la obligacion no la trae.
   * Su fallo no voltea nada: ver BillingApi.
   */
  private cargarFechasDeClases(
    consultorioId: number,
    obligaciones: readonly Obligacion[],
    enSilencio = false,
  ): void {
    const clases = obligaciones
      .filter(esDeClase)
      .filter((o): o is Obligacion & { claseId: number } => o.claseId !== undefined)
      .map((o) => ({ claseId: o.claseId, consultorioId: o.consultorioId ?? consultorioId }));
    // En una relectura las fechas ya puestas se quedan hasta que llegan las nuevas.
    if (!enSilencio) {
      this.inicioDeClases.set({});
    }
    if (clases.length === 0) {
      return;
    }
    this.api.inicioDeClases(clases).subscribe((inicios) => this.inicioDeClases.set(inicios));
  }

  // -------------------------------------------------------------------------------------
  // Importes
  // -------------------------------------------------------------------------------------

  /**
   * Un importe de esta obligacion, ya formateado.
   *
   * <p>La moneda sale de la propia fila y no de una constante: dos obligaciones podrian venir en
   * monedas distintas y un simbolo cableado diria una cosa mientras el numero es de otra.
   */
  protected importe(obligacion: Obligacion, valor: number | undefined): string {
    return importeEnPalabras(valor, obligacion.moneda);
  }

  /**
   * Mensaje del rechazo, con el importe ya cobrado cuando lo hay.
   *
   * <p>El numero se formatea aca —y no en el traductor de errores— porque la moneda vive en la
   * obligacion y no en el `ProblemDetail`. Sin el importe, "registra una devolucion" es una
   * instruccion sin monto.
   */
  protected mensajeDelRechazo(): string {
    const problema = this.errorAccion();
    if (problema === null) {
      return '';
    }
    const objetivo = this.objetivo();
    if (problema.yaCobrado === null || objetivo === null) {
      return problema.mensaje;
    }
    return `${problema.mensaje} Ya se cobraron ${importeEnPalabras(problema.yaCobrado, objetivo.moneda)} sobre esta deuda.`;
  }

  // -------------------------------------------------------------------------------------
  // Anulacion
  // -------------------------------------------------------------------------------------

  protected abrirAnulacion(obligacion: Obligacion): void {
    this.cerrarPanel();
    this.cerrarImputacion();
    this.objetivo.set(obligacion);
  }

  protected esObjetivo(obligacion: Obligacion): boolean {
    const abierta = this.objetivo();
    return abierta !== null && obligacion.id !== undefined && abierta.id === obligacion.id;
  }

  /**
   * Anula la deuda.
   *
   * <p>La `version` es la que se leyo. Ausente se manda `0`, que produce el 409 en vez de pisar en
   * silencio un cambio ajeno: el generado la declara opcional aunque el contrato la exija.
   */
  protected confirmarAnulacion(motivo: string): void {
    const consultorioId = this.tenantContext.consultorioId();
    const obligacion = this.objetivo();
    if (consultorioId === null || obligacion === null || obligacion.id === undefined) {
      return;
    }

    this.enviando.set(true);
    this.errorAccion.set(null);

    this.api.anular(consultorioId, obligacion.id, motivo, obligacion.version ?? 0).subscribe({
      next: (anulada) => {
        this.enviando.set(false);
        this.objetivo.set(null);
        this.avisos.exito(
          `Se anulo la deuda de ${this.importe(anulada, anulada.importeOriginal)}`,
          {
            descripcion:
              `"${anulada.snapshotNombre ?? 'la prestación'}". Queda registrada como anulada, ` +
              'con su motivo: no se borra.',
          },
        );
        this.cargar();
      },
      error: (error: unknown) => {
        this.enviando.set(false);
        this.errorAccion.set(traducirErrorObligacion(error));
      },
    });
  }

  protected cerrarPanel(): void {
    this.objetivo.set(null);
    this.errorAccion.set(null);
  }

  // -------------------------------------------------------------------------------------
  // Imputacion posterior del saldo a favor (F-3)
  // -------------------------------------------------------------------------------------

  protected abrirImputacion(cobro: Cobro): void {
    this.cerrarPanel();
    this.cerrarImputacion();
    this.imputando.set(cobro);
  }

  protected esElImputando(cobro: Cobro): boolean {
    const abierto = this.imputando();
    return abierto !== null && cobro.id !== undefined && abierto.id === cobro.id;
  }

  protected cerrarImputacion(): void {
    this.imputando.set(null);
    this.importesDeImputacion.set({});
    this.imputacionIntentada.set(false);
    this.errorImputacion.set(null);
    this.imputadasAntesDelRechazo.set(0);
    this.clavesDeImputacion = new Map();
  }

  protected importeTipeado(deuda: Obligacion): string {
    return deuda.id === undefined ? '' : (this.importesDeImputacion()[deuda.id] ?? '');
  }

  protected cambiarImporteDeImputacion(deuda: Obligacion, texto: string): void {
    if (deuda.id === undefined) {
      return;
    }
    this.importesDeImputacion.update((actual) => ({ ...actual, [deuda.id as number]: texto }));
    this.clavesDeImputacion.delete(deuda.id);
    this.errorImputacion.set(null);
  }

  /**
   * Imputa el saldo a favor, una deuda por pedido y en serie.
   *
   * <p>En serie y no en paralelo: el backend toma el lock del cobro en cada pedido, asi que en
   * paralelo se pelearian por el mismo saldo. Si uno falla, los siguientes no salen y la pantalla
   * dice cuantos entraron.
   */
  protected confirmarImputacion(): void {
    const consultorioId = this.tenantContext.consultorioId();
    const cobro = this.imputando();
    this.imputacionIntentada.set(true);
    if (
      consultorioId === null ||
      cobro === null ||
      cobro.id === undefined ||
      this.problemaDeImputacion() !== null
    ) {
      return;
    }
    const cobroId = cobro.id;

    const pedidos = this.lineasDeImputacion().map(({ deuda, centavos }) => {
      const obligacionId = deuda.id as number;
      let clave = this.clavesDeImputacion.get(obligacionId);
      if (clave === undefined) {
        clave = nuevaClaveDeIntento();
        this.clavesDeImputacion.set(obligacionId, clave);
      }
      return this.api
        .imputarSaldoAFavor(consultorioId, cobroId, {
          obligacionId,
          importe: deCentavos(centavos ?? 0),
          idempotencyKey: clave,
        })
        .pipe(tap(() => this.imputadasAntesDelRechazo.update((n) => n + 1)));
    });

    this.enviandoImputacion.set(true);
    this.errorImputacion.set(null);
    this.imputadasAntesDelRechazo.set(0);

    concat(...pedidos).subscribe({
      error: (error: unknown) => {
        this.enviandoImputacion.set(false);
        this.errorImputacion.set(traducirErrorCobro(error, 'imputar'));
      },
      complete: () => {
        this.enviandoImputacion.set(false);
        const cuantas = pedidos.length;
        this.cerrarImputacion();
        this.avisos.exito(
          `Se imputo el saldo a favor del comprobante N.º ${cobro.comprobanteNumero}`,
          {
            descripcion:
              `A ${cuantas === 1 ? 'una deuda' : `${cuantas} deudas`}. No se movio la caja: la ` +
              'plata entro cuando se cobro.',
          },
        );
        this.cargar();
      },
    });
  }

  /** Despues de un rechazo: cerrar y releer deuda y cobros, que pudieron cambiar a medias. */
  protected recargarTrasImputacion(): void {
    this.cerrarImputacion();
    this.cargar();
  }

  /** Tras un cobro registrado en el panel: en silencio, para marcar lo que movio. */
  protected alRegistrarCobro(): void {
    this.releer();
  }

  private numeroDePersona(): number | null {
    const id = Number(this.personaId());
    return Number.isFinite(id) && id > 0 ? id : null;
  }
}

/** Lo que se ve de una deuda y puede cambiar por un cobro. */
function firmaDeDeuda(deuda: Obligacion): string {
  return [deuda.estado, deuda.saldo, deuda.importeOriginal].join('|');
}
