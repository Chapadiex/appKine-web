import { Location, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Subscription, catchError, forkJoin, map, of } from 'rxjs';

import { AgendaOperativa } from '../../../../api/generated/model/agenda-operativa';
import { OfertaResponse } from '../../../../api/generated/model/oferta-response';
import { coincideConBusqueda } from '../../../../shared/utils/busqueda-local';
import { RecursoLibre } from '../../../../api/generated/model/recurso-libre';
import { TurnoDeCalendario } from '../../../../api/generated/model/turno-de-calendario';
import {
  PERMISO_AGENDA_EXCEPCIONES,
  PERMISO_AGENDA_HORARIO,
  PERMISO_TURNO_MANAGE,
} from '../../../../core/models/permisos';
import { RUTA_HORARIOS } from '../../../../core/models/rutas';
import { CambioEnVivo, CambiosEnVivo } from '../../../../core/services/cambios-en-vivo';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { FlujoDeTurnosStore } from '../../../../core/services/flujo-de-turnos.store';
import { PerfilPropioStore } from '../../../../core/services/perfil-propio.store';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import {
  AvisoEnVivo,
  AvisoFlotante,
} from '../../../../shared/components/aviso-en-vivo/aviso-en-vivo';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { Filtros } from '../../../../shared/components/filtros/filtros';
import { Icono } from '../../../../shared/components/icono/icono';
import { NavegadorDeFecha } from '../../../../shared/components/navegador-de-fecha/navegador-de-fecha';
import { Pestanas } from '../../../../shared/components/pestanas/pestanas';
import { PermisoDirective } from '../../../../shared/directives/permiso.directive';
import { juntar } from '../../../../shared/utils/juntar';
import { MarcasTemporales } from '../../../../shared/utils/marcas-temporales';
import { SessionService } from '../../../../core/services/session.service';
import { ErrorAgenda, nombreDeSede, traducirErrorAgenda } from '../../models/agenda-errors';
import {
  fechaEnPalabras,
  horaEnZona,
  hoyEnZona,
  sumarDias,
} from '../../models/etiquetas-de-agenda';
import {
  claseDeTonoOperativo,
  eraA,
  iconoDeEstadoOperativo,
  nombreDeEstadoOperativo,
  textoDeReprogramado,
} from '../../models/etiquetas-de-turno';
import { TurnoDelDia } from '../../../../api/generated/model/turno-del-dia';
import {
  AgrupacionDeAgenda,
  AvisoDeColumna,
  CeldaLibre,
  ColumnaDeAgenda,
  EventoDeGrilla,
  PASO_DE_CELDA_MIN,
  VistaDeAgenda,
  armarColumnas,
  minutosEnZona,
  pasoDeCelda,
  rangoDeHoras,
  turnosQueChocanConClase,
} from '../../models/grilla-de-agenda';
import {
  DIAS_POR_PEDIDO,
  DiaDelMes,
  primerDiaDelMes,
  rotuloDeMes,
  semanasDelMes,
  sumarMeses,
  unirAgendas,
  ventanasDePedido,
} from '../../models/mes-de-agenda';
import { ETIQUETA_PESTANAS_DE_AGENDA, pestanasDeAgenda } from '../../models/pestanas-de-agenda';
import { diaCorto, diaEnZona, esFecha, lunesDe, rotuloDeSemana } from '../../models/semana';
import { SchedulingApi } from '../../services/scheduling-api';
import { HuecosLiberadosStore } from '../../services/huecos-liberados.store';
import { VolverAlOrigen } from '../../../../shared/components/volver-al-origen/volver-al-origen';

/** Alto de un minuto en la grilla. 30 minutos son 36 px: entra una linea y media de tarjeta. */
const PX_POR_MINUTO = 1.2;

/** Debajo de este ancho la agenda es una lista: no se comprime una grilla en 375 px. */
const ANCHO_DE_LISTA = '(max-width: 767px)';

/** Los estados de la agenda que se pueden filtrar. Cancelado pide leerlos: no vienen por defecto. */
const ESTADOS = [
  'RESERVADO',
  'CONFIRMADO',
  'PRESENTE',
  'RETIRADO',
  'EN_ATENCION',
  'ATENDIDO',
  'AUSENTE',
  'CANCELADO',
] as const;

/**
 * Opcion del filtro de estado que no es un estado: los turnos que un bloqueo o un cambio de horario
 * dejaron fuera de la disponibilidad (`fueraDeDisponibilidad`, contrato 0.154.0).
 */
const A_REUBICAR = 'A_REUBICAR';

/** Cuanto se juntan los eventos en vivo antes de releer. */
const ESPERA_DE_EVENTOS_MS = 400;

/** Lo que de un turno se ve en la agenda: si cambia, la tarjeta se marca. */
function firmaDeTurno(turno: TurnoDeCalendario): string {
  const t = turno.turno;
  return [
    t?.estado,
    t?.operativo?.estadoOperativo,
    t?.inicio,
    t?.fin,
    t?.profesionalId,
    t?.espacioId,
  ].join('|');
}

/**
 * La agenda operativa de la sede: dia o semana, por profesional o por box (TURNO - Tecnico §14, §52 a
 * §59).
 *
 * <p>Es la pantalla desde donde recepcion trabaja, y por eso <b>no pierde el lugar</b>: despues de crear
 * o mover un turno relee en el sitio, sin vaciar la grilla ni tocar el scroll, la fecha o los filtros
 * (§86 a §88). La fecha, la vista y los filtros viven en la URL, asi un enlace copiado abre lo mismo.
 *
 * <p>La disponibilidad no se inventa aca: las celdas libres salen de las franjas que devuelve el backend
 * y son una invitacion. Lo que decide es el formulario, que valida contra el motor, y la reserva.
 *
 * <p><b>Un turno se dibuja por su estado operativo, con simbolo y texto</b>: el color nunca es la unica
 * senal (WCAG 1.4.1).
 */
@Component({
  selector: 'app-agenda-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    VolverAlOrigen,
    Alerta,
    AvisoEnVivo,
    Ayuda,
    CabeceraDePagina,
    EstadoVacio,
    Filtros,
    Icono,
    NavegadorDeFecha,
    NgTemplateOutlet,
    Pestanas,
    PermisoDirective,
    RouterLink,
  ],
  templateUrl: './agenda-page.html',
  styleUrls: [
    './agenda-page.css',
    '../../estados-de-turno.css',
    '../../../../shared/styles/en-vivo.css',
  ],
})
export class AgendaPage {
  private readonly api = inject(SchedulingApi);
  private readonly dia = inject(DiaDeLaSede);
  private readonly tenant = inject(TenantContextStore);
  private readonly session = inject(SessionService);
  private readonly location = inject(Location);
  private readonly injector = inject(Injector);
  private readonly elemento = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly flujo = inject(FlujoDeTurnosStore);
  private readonly permisos = inject(PermissionsStore);
  private readonly perfil = inject(PerfilPropioStore);

  /** De la query. El `transform` cubre el parametro ausente, que llega como `undefined`. */
  readonly fecha = input('', {
    transform: (valor: string | undefined) => valor ?? '',
  });
  readonly vista = input('', {
    transform: (valor: string | undefined) => valor ?? '',
  });
  readonly por = input('', {
    transform: (valor: string | undefined) => valor ?? '',
  });
  readonly profesional = input('', {
    transform: (valor: string | undefined) => valor ?? '',
  });
  readonly oferta = input('', {
    transform: (valor: string | undefined) => valor ?? '',
  });
  readonly estado = input('', {
    transform: (valor: string | undefined) => valor ?? '',
  });

  protected readonly PERMISO_TURNO_MANAGE = PERMISO_TURNO_MANAGE;
  protected readonly PERMISO_AGENDA_EXCEPCIONES = PERMISO_AGENDA_EXCEPCIONES;
  protected readonly PERMISO_AGENDA_HORARIO = PERMISO_AGENDA_HORARIO;
  protected readonly DIAS_POR_PEDIDO = DIAS_POR_PEDIDO;
  protected readonly rutaDeHorarios = RUTA_HORARIOS;
  protected readonly ESTADOS = ESTADOS;
  protected readonly A_REUBICAR = A_REUBICAR;
  protected readonly etiquetaDePestanas = ETIQUETA_PESTANAS_DE_AGENDA;
  protected readonly huecosLiberados = inject(HuecosLiberadosStore);
  protected readonly pestanas = computed(() =>
    pestanasDeAgenda(true, this.huecosLiberados.cantidad()),
  );
  protected readonly nombreDeEstadoOperativo = nombreDeEstadoOperativo;
  protected readonly iconoDeEstadoOperativo = iconoDeEstadoOperativo;
  protected readonly claseDeTonoOperativo = claseDeTonoOperativo;

  /** El turno cuyo detalle esta abierto: la tarjeta queda marcada como seleccion actual. */
  protected readonly turnoAbierto = computed(() => {
    const solicitud = this.flujo.solicitud();
    return solicitud?.tipo === 'detalle' ? solicitud.turnoId : null;
  });
  protected readonly textoDeReprogramado = textoDeReprogramado;
  protected readonly diaCorto = diaCorto;
  protected readonly PX_POR_MINUTO = PX_POR_MINUTO;
  /** Quitar un bloqueo pide motivo y muestra su impacto: lo resuelve Excepciones, no se repite aca. */
  protected readonly rutaDeBloqueos = `${RUTA_HORARIOS}/excepciones`;

  protected readonly fechaVisible = signal(this.dia.hoy());
  protected readonly vistaElegida = signal<VistaDeAgenda>('dia');
  protected readonly agrupacion = signal<AgrupacionDeAgenda>('profesional');
  protected readonly profesionalId = signal<number | null>(null);
  protected readonly ofertaId = signal<number | null>(null);
  protected readonly estadoElegido = signal('');
  /**
   * Busca en los turnos ya leidos, por nombre o documento. No va a la URL: es un dato del paciente, y
   * una direccion copiada o guardada en el historial no tiene por que llevarlo.
   */
  protected readonly paciente = signal('');

  protected readonly agenda = signal<AgendaOperativa | null>(null);
  protected readonly cargando = signal(false);
  protected readonly error = signal<ErrorAgenda | null>(null);
  protected readonly profesionales = signal<readonly RecursoLibre[]>([]);
  protected readonly ofertas = signal<readonly OfertaResponse[]>([]);
  protected readonly angosta = signal(false);
  /** "Proximo dia con turnos": buscando, y si no encontro ninguno en la ventana que se miro. */
  protected readonly buscandoProximo = signal(false);
  protected readonly sinProximo = signal(false);
  private pedidoDeProximo?: Subscription;
  /** Ahora, para la linea de la hora y las celdas que ya pasaron. */
  private readonly ahora = signal(new Date());

  private readonly grillaRef = viewChild<ElementRef<HTMLElement>>('grilla');
  private pedido: Subscription | null = null;
  private scrollInicialHecho = false;
  private primeraLecturaHecha = false;
  private ultimaUrl = '';
  /** La fecha sigue siendo el "hoy" que se supuso al abrir: sin `?fecha=` y sin que nadie la toque. */
  private fechaProvisoria = false;
  /** La agenda propia se preselecciona una sola vez: despues manda lo que elija el usuario. */
  private propiaPreseleccionada = false;

  private readonly enVivo = inject(CambiosEnVivo);
  /** Turnos que acaban de entrar (con etiqueta "Nuevo") o de cambiar (sin ella). */
  protected readonly nuevos = new MarcasTemporales<number>();
  protected readonly cambiados = new MarcasTemporales<number>();
  protected readonly aviso = signal<AvisoFlotante | null>(null);
  /** Altas anunciadas que esperan la relectura; `true` si hay que avisarlas (no son propias). */
  private readonly altasPendientes = new Map<number, boolean>();
  private pedidoDeAviso?: Subscription;
  /** Que se pidio para la agenda en pantalla: solo se comparan dos lecturas de lo mismo. */
  private lecturaEnPantalla = '';

  /**
   * Con `turno:manage` recortado a lo propio, el profesional opera solo sus turnos: las celdas libres
   * de otra columna no se ofrecen. Sin profesional (vista por box) se ofrecen: decide el backend.
   */
  protected readonly turnosPropios = computed(() => this.permisos.soloPropio(PERMISO_TURNO_MANAGE));
  protected puedeOperarEn(profesionalId: number | undefined): boolean {
    return (
      !this.turnosPropios() ||
      profesionalId === undefined ||
      profesionalId === this.perfil.membershipId()
    );
  }

  protected readonly timezone = computed(() => this.agenda()?.timezone ?? this.dia.zona());
  /** Primer dia de lo que se pide: el dia, el lunes de su semana o el primero de su mes. */
  protected readonly primerDia = computed(() => {
    switch (this.vistaEfectiva()) {
      case 'semana':
        return lunesDe(this.fechaVisible());
      case 'mes':
        return primerDiaDelMes(this.fechaVisible());
      default:
        return this.fechaVisible();
    }
  });
  /** Fin exclusivo de lo que se pide. */
  private readonly finDeVentana = computed(() => {
    switch (this.vistaEfectiva()) {
      case 'semana':
        return sumarDias(this.primerDia(), 7);
      case 'mes':
        return sumarMeses(this.primerDia(), 1);
      default:
        return sumarDias(this.primerDia(), 1);
    }
  });
  protected readonly vistaEfectiva = computed<VistaDeAgenda>(() =>
    this.angosta() ? 'dia' : this.vistaElegida(),
  );

  protected readonly rotuloDeFecha = computed(() => {
    switch (this.vistaEfectiva()) {
      case 'semana':
        return rotuloDeSemana(this.primerDia());
      case 'mes':
        return rotuloDeMes(this.primerDia());
      default:
        return fechaEnPalabras(this.fechaVisible());
    }
  });

  protected readonly hoy = computed(() =>
    this.timezone() === '' ? this.dia.hoy() : hoyEnZona(this.timezone()),
  );

  protected readonly filtrosActivos = computed(() => {
    const chips: { clave: string; texto: string; quitar: () => void }[] = [];
    const profesional = this.profesionalId();
    if (profesional !== null) {
      const nombre =
        this.profesionales().find((p) => p.id === profesional)?.nombre || 'Sin nombre cargado';
      chips.push({
        clave: 'profesional',
        texto: `Profesional: ${nombre}`,
        quitar: () => this.filtrarProfesional(''),
      });
    }
    const oferta = this.ofertaId();
    if (oferta !== null) {
      const nombre =
        this.ofertas().find((o) => o.id === oferta)?.nombreComercial || 'Sin nombre cargado';
      chips.push({
        clave: 'oferta',
        texto: `Práctica: ${nombre}`,
        quitar: () => this.filtrarOferta(''),
      });
    }
    if (this.estadoElegido() !== '') {
      chips.push({
        clave: 'estado',
        texto: `Estado: ${this.nombreDeFiltroDeEstado(this.estadoElegido())}`,
        quitar: () => this.filtrarEstado(''),
      });
    }
    if (this.paciente().trim() !== '') {
      chips.push({
        clave: 'paciente',
        texto: `Paciente: ${this.paciente().trim()}`,
        quitar: () => this.paciente.set(''),
      });
    }
    return chips;
  });

  /** Turnos que ya se pisan con una clase de la misma persona (contrato 0.156.0, `conflictos`). */
  private readonly chocanConClase = computed(() => turnosQueChocanConClase(this.agenda()));

  /** "Tambien disponible en la sede Norte en este horario": la marca de doble disponibilidad. */
  protected tituloDeAviso(aviso: AvisoDeColumna): string {
    const sede = nombreDeSede(this.session.contextos(), aviso.otraSedeConsultorioId);
    return sede === ''
      ? 'La persona tiene horario de atención en dos sedes a la vez en este tramo.'
      : `También tiene horario de atención en la sede ${sede} en este tramo.`;
  }

  protected chocaConClase(turno: TurnoDeCalendario | undefined): boolean {
    const id = turno?.turno?.id;
    return id !== undefined && this.chocanConClase().has(id);
  }

  private readonly filtroDeTurno = computed(() => {
    const estado = this.estadoElegido();
    const chocan = this.chocanConClase();
    const oferta = this.ofertaId();
    const paciente = this.paciente();
    return (turno: TurnoDeCalendario) =>
      (estado === '' ||
        (estado === A_REUBICAR
          ? turno.fueraDeDisponibilidad === true || chocan.has(turno.turno?.id ?? -1)
          : turno.turno?.operativo?.estadoOperativo === estado)) &&
      (oferta === null || turno.turno?.ofertaId === oferta) &&
      coincideConBusqueda(paciente, this.datosParaBuscar(turno));
  });

  /** Todo lo que el turno muestra en la agenda: paciente, DNI, horario, servicio, profesional, box, estado y marcas. */
  private datosParaBuscar(turno: TurnoDeCalendario): readonly (string | undefined)[] {
    const t = turno.turno;
    const operativo = t?.operativo;
    return [
      t?.personaNombre,
      t?.documento,
      this.hora(t?.inicio),
      this.hora(t?.fin),
      t?.ofertaNombre,
      turno.profesionalNombre,
      operativo?.profesionalNombre,
      operativo?.espacioNombre,
      this.lineaClinica(turno),
      nombreDeEstadoOperativo(operativo?.estadoOperativo),
      operativo?.sobreturno ? 'Sobreturno' : '',
      this.reprogramado(t),
      turno.fueraDeDisponibilidad ? 'A reubicar' : '',
      this.chocaConClase(turno) ? 'A reubicar' : '',
    ];
  }

  /** La grilla del mes: conteos por dia y por estado, con los mismos filtros que el resto. */
  protected readonly semanasDelMes = computed<readonly (readonly DiaDelMes[])[]>(() =>
    this.vistaEfectiva() === 'mes'
      ? semanasDelMes({
          primero: this.primerDia(),
          agenda: this.agenda(),
          filtroDeTurno: this.filtroDeTurno(),
          profesionalId: this.profesionalId(),
          estados: ESTADOS,
        })
      : [],
  );

  protected readonly columnas = computed<readonly ColumnaDeAgenda[]>(() => {
    const agenda = this.agenda();
    if (agenda === null || this.vistaEfectiva() === 'mes') {
      return [];
    }
    return armarColumnas({
      agenda,
      vista: this.vistaEfectiva(),
      agrupacion: this.agrupacion(),
      fecha: this.primerDia(),
      profesionalFiltrado: this.profesionalId(),
      filtroDeTurno: this.filtroDeTurno(),
      ahora: this.ahora(),
      pasoMin: pasoDeCelda(
        this.ofertas().map((oferta) => oferta.duracionMinutos),
        this.ofertas().find((oferta) => oferta.id === this.ofertaId())?.duracionMinutos,
      ),
    });
  });

  protected readonly rango = computed(() => rangoDeHoras(this.columnas()));

  protected readonly horas = computed(() => {
    const { inicioMin, finMin } = this.rango();
    const horas: { minuto: number; rotulo: string }[] = [];
    for (let minuto = inicioMin; minuto < finMin; minuto += 60) {
      horas.push({ minuto, rotulo: `${String(minuto / 60).padStart(2, '0')}:00` });
    }
    return horas;
  });

  protected readonly altoDeGrilla = computed(
    () => (this.rango().finMin - this.rango().inicioMin) * PX_POR_MINUTO,
  );

  protected readonly turnosVisibles = computed(() => {
    const zona = this.timezone();
    const fecha = this.fechaVisible();
    return (this.agenda()?.turnos ?? [])
      .filter(this.filtroDeTurno())
      .filter((t) => this.vistaEfectiva() !== 'dia' || diaEnZona(t.turno?.inicio, zona) === fecha)
      .sort((a, b) => (a.turno?.inicio ?? '').localeCompare(b.turno?.inicio ?? ''));
  });

  protected readonly sinHorarios = computed(
    () =>
      this.agenda() !== null &&
      // Sin columnas no es "sin horarios": es una sede sin profesionales o sin boxes, y se dice eso.
      this.columnas().length > 0 &&
      this.columnas().every((c) => c.franjas.length === 0 && c.eventos.length === 0),
  );

  /** Posicion de la linea de "ahora", si el dia que se ve es hoy. */
  protected readonly lineaDeAhora = computed(() => {
    if (this.vistaEfectiva() !== 'dia' || this.fechaVisible() !== this.hoy()) {
      return null;
    }
    const minuto = minutosEnZona(this.ahora().toISOString(), this.timezone());
    const { inicioMin, finMin } = this.rango();
    return minuto >= inicioMin && minuto <= finMin ? (minuto - inicioMin) * PX_POR_MINUTO : null;
  });

  constructor() {
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => {
      this.pedido?.unsubscribe();
      this.pedidoDeProximo?.unsubscribe();
      this.olvidarLoEnVivo();
    });

    this.enVivo
      .cambios('turnos')
      .pipe(juntar(ESPERA_DE_EVENTOS_MS), takeUntilDestroyed())
      .subscribe((lote) => this.alCambiarEnVivo(lote));
    this.enVivo.reconectado.pipe(takeUntilDestroyed()).subscribe(() => this.cargar(true));
    // Lo de una sede no puede quedar marcado ni avisado en otra.
    effect(() => {
      this.tenant.claveDeContexto();
      untracked(() => this.olvidarLoEnVivo());
    });

    // La URL manda al entrar o al navegar; adentro de la pantalla se reescribe con replaceState.
    effect(() => {
      const clave = [
        this.fecha(),
        this.vista(),
        this.por(),
        this.profesional(),
        this.oferta(),
        this.estado(),
      ].join('|');
      this.tenant.contextEpoch();
      untracked(() => {
        if (clave !== this.ultimaUrl) {
          this.ultimaUrl = clave;
          this.leerUrl();
        }
        this.cargarCatalogos();
        this.cargar();
      });
    });

    // Un profesional con turnos propios arranca en su agenda; puede mirar las demas igual.
    effect(() => {
      const membershipId = this.perfil.membershipId();
      const propios = this.turnosPropios();
      untracked(() => {
        if (
          this.propiaPreseleccionada ||
          !propios ||
          membershipId === null ||
          this.profesional() !== ''
        ) {
          return;
        }
        this.propiaPreseleccionada = true;
        if (this.profesionalId() === null) {
          this.filtrarProfesional(String(membershipId));
        }
      });
    });
    this.perfil.asegurarCargado();

    // Lo que hace el flujo se ve en el lugar: sin vaciar la grilla ni mover el scroll.
    let primera = true;
    effect(() => {
      this.flujo.cambios();
      if (primera) {
        primera = false;
        return;
      }
      untracked(() => this.cargar());
    });

    afterNextRender(() => {
      const consulta = window.matchMedia(ANCHO_DE_LISTA);
      this.angosta.set(consulta.matches);
      const aplicar = (): void => {
        this.angosta.set(consulta.matches);
        if (this.vistaElegida() !== 'dia') {
          this.cargar();
        }
      };
      consulta.addEventListener('change', aplicar);
      destroyRef.onDestroy(() => consulta.removeEventListener('change', aplicar));
      this.ajustarAlto();
      window.addEventListener('resize', this.ajustarAlto);
      destroyRef.onDestroy(() => window.removeEventListener('resize', this.ajustarAlto));
      // Abrir el embudo o sumar un chip corre la grilla: tiene que seguir entrando en la pantalla.
      if (typeof ResizeObserver !== 'undefined') {
        const observador = new ResizeObserver(() => this.ajustarAlto());
        observador.observe(this.elemento.nativeElement);
        destroyRef.onDestroy(() => observador.disconnect());
      }
      const reloj = window.setInterval(() => this.ahora.set(new Date()), 60_000);
      destroyRef.onDestroy(() => window.clearInterval(reloj));
    });
  }

  private leerUrl(): void {
    this.fechaProvisoria = !esFecha(this.fecha());
    this.fechaVisible.set(esFecha(this.fecha()) ? this.fecha() : this.dia.hoy());
    const vista = this.vista();
    this.vistaElegida.set(vista === 'semana' || vista === 'mes' ? vista : 'dia');
    this.agrupacion.set(this.por() === 'box' ? 'box' : 'profesional');
    this.profesionalId.set(numeroOVacio(this.profesional()));
    this.ofertaId.set(numeroOVacio(this.oferta()));
    this.estadoElegido.set([...ESTADOS, A_REUBICAR].includes(this.estado()) ? this.estado() : '');
  }

  private escribirUrl(): void {
    const parametros = new URLSearchParams();
    parametros.set('fecha', this.fechaVisible());
    if (this.vistaElegida() !== 'dia') {
      parametros.set('vista', this.vistaElegida());
    }
    if (this.agrupacion() !== 'profesional') {
      parametros.set('por', this.agrupacion());
    }
    if (this.profesionalId() !== null) {
      parametros.set('profesional', String(this.profesionalId()));
    }
    if (this.ofertaId() !== null) {
      parametros.set('oferta', String(this.ofertaId()));
    }
    if (this.estadoElegido() !== '') {
      parametros.set('estado', this.estadoElegido());
    }
    // `replaceState` y no una navegacion: navegar volveria a disparar el efecto que relee la URL.
    this.location.replaceState('/agenda', parametros.toString());
  }

  // -------------------------------------------------------------------------------------
  // Lectura
  // -------------------------------------------------------------------------------------

  private cargarCatalogos(): void {
    const consultorioId = this.tenant.consultorioId();
    if (consultorioId === null) {
      return;
    }
    this.api.profesionales(consultorioId).subscribe({
      next: (lista) => this.profesionales.set(lista),
      error: () => this.profesionales.set([]),
    });
    this.api.ofertasAgendables(consultorioId).subscribe({
      next: (lista) => this.ofertas.set(lista),
      error: () => this.ofertas.set([]),
    });
  }

  /**
   * Relee sin vaciar: la grilla sigue a la vista mientras llega la respuesta. En silencio (un cambio
   * en vivo) tampoco muestra "Actualizando…" ni un error: queda lo que habia.
   */
  protected cargar(enSilencio = false): void {
    const consultorioId = this.tenant.consultorioId();
    if (consultorioId === null) {
      return;
    }
    const desde = this.primerDia();
    const hasta = this.finDeVentana();
    // Con un pedido de la persona en vuelo, el que lo reemplaza responde por el.
    const silencioso =
      enSilencio && !this.cargando() && this.agenda() !== null && this.error() === null;
    this.pedido?.unsubscribe();
    if (!silencioso) {
      this.cargando.set(true);
      this.error.set(null);
    }
    this.ahora.set(new Date());
    const filtro = {
      profesionalId: this.profesionalId() ?? undefined,
      incluirCancelados: this.estadoElegido() === 'CANCELADO',
    };
    const pedida = [
      consultorioId,
      desde,
      hasta,
      filtro.profesionalId,
      filtro.incluirCancelados,
    ].join('|');
    // El mes no entra en un pedido (la agenda operativa admite catorce dias): va en tramos, en
    // paralelo, y se une. Es la unica lectura que trae bloqueos y estado operativo a la vez.
    const lectura =
      this.vistaEfectiva() === 'mes'
        ? forkJoin(
            ventanasDePedido(desde, hasta).map((ventana) =>
              this.api.agendaOperativa(consultorioId, { ...ventana, ...filtro }),
            ),
          ).pipe(map((partes) => unirAgendas(partes, desde, hasta)))
        : this.api.agendaOperativa(consultorioId, { desde, hasta, ...filtro });
    this.pedido = lectura.subscribe({
      next: (agenda) => {
        this.cargando.set(false);
        const previa = this.lecturaEnPantalla === pedida ? this.agenda() : null;
        this.lecturaEnPantalla = pedida;
        this.agenda.set(agenda);
        if (silencioso) {
          this.marcarCambiados(previa, agenda);
        } else if (this.alinearConLaSede(agenda.timezone)) {
          return;
        } else {
          this.alLlegarLaAgenda();
        }
        this.atenderAltas(consultorioId, agenda);
      },
      error: (error: unknown) => {
        this.cargando.set(false);
        if (!silencioso) {
          this.error.set(traducirErrorAgenda(error));
        }
      },
    });
  }

  // -------------------------------------------------------------------------------------
  // Cambios en vivo
  // -------------------------------------------------------------------------------------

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
    this.nuevos.limpiar();
    this.cambiados.limpiar();
    this.aviso.set(null);
  }

  /** Esta dibujado en lo que se mira: dentro de la ventana, con los filtros, y no en el mes. */
  private estaALaVista(turno: TurnoDeCalendario): boolean {
    const dia = diaEnZona(turno.turno?.inicio, this.timezone());
    return (
      this.vistaEfectiva() !== 'mes' &&
      dia >= this.primerDia() &&
      dia < this.finDeVentana() &&
      this.filtroDeTurno()(turno)
    );
  }

  /** Los que ya estaban y cambiaron, o entraron a la ventana: marca sin etiqueta y sin aviso. */
  private marcarCambiados(previa: AgendaOperativa | null, actual: AgendaOperativa): void {
    if (previa === null) {
      return;
    }
    const antes = new Map((previa.turnos ?? []).map((t) => [t.turno?.id, firmaDeTurno(t)]));
    this.cambiados.marcar(
      (actual.turnos ?? [])
        .filter((t) => this.estaALaVista(t) && antes.get(t.turno?.id) !== firmaDeTurno(t))
        .map((t) => t.turno?.id ?? 0)
        .filter((id) => !this.altasPendientes.has(id)),
    );
  }

  /** Marca las altas que se ven, lee las que no y avisa de las ajenas. */
  private atenderAltas(consultorioId: number, agenda: AgendaOperativa): void {
    if (this.altasPendientes.size === 0) {
      return;
    }
    const altas = [...this.altasPendientes];
    this.altasPendientes.clear();
    const porId = new Map((agenda.turnos ?? []).map((t) => [t.turno?.id, t]));
    this.nuevos.marcar(
      altas.map(([id]) => id).filter((id) => porId.has(id) && this.estaALaVista(porId.get(id)!)),
    );
    const aAvisar = altas.filter(([, avisar]) => avisar).map(([id]) => id);
    if (aAvisar.length === 0) {
      return;
    }
    const lecturas = aAvisar.map((id) => {
      const enAgenda = porId.get(id);
      return enAgenda !== undefined
        ? of(enAgenda)
        : this.api.verTurno(consultorioId, id).pipe(
            map((turno): TurnoDeCalendario => ({ turno })),
            // Sin permiso para leerlo (o ya no esta): de ese no se avisa.
            catchError(() => of(null)),
          );
    });
    this.pedidoDeAviso?.unsubscribe();
    this.pedidoDeAviso = forkJoin(lecturas).subscribe((turnos) => {
      const leidos = turnos.filter((t) => t !== null);
      if (leidos.length > 0) {
        this.aviso.set(this.avisoDeAltas(leidos));
      }
    });
  }

  private avisoDeAltas(turnos: readonly TurnoDeCalendario[]): AvisoFlotante {
    const fuera = turnos.filter((t) => !this.estaALaVista(t));
    if (turnos.length > 1) {
      return {
        titulo: `Entraron ${turnos.length} turnos nuevos`,
        detalle:
          fuera.length === 0
            ? 'Quedaron marcados en la agenda.'
            : fuera.length === turnos.length
              ? 'No están a la vista.'
              : 'Algunos no están a la vista.',
      };
    }
    const turno = turnos[0];
    const t = turno.turno;
    const zona = this.timezone();
    const fecha = diaEnZona(t?.inicio, zona);
    const profesional =
      turno.profesionalNombre ??
      t?.operativo?.profesionalNombre ??
      this.profesionales().find((p) => p.id === t?.profesionalId)?.nombre;
    const cuando = `${diaDeAviso(fecha)} a las ${this.hora(t?.inicio)}`;
    let detalle = [profesional ? `${cuando} con ${profesional}` : cuando, t?.ofertaNombre]
      .filter(Boolean)
      .join(' · ');
    const aviso = { titulo: `Turno nuevo: ${t?.personaNombre ?? 'sin nombre'}`, detalle };
    if (fuera.length === 0) {
      return aviso;
    }
    // En el dia que ya se mira, lo que lo esconde es un filtro: ir al dia no cambiaria nada.
    if (this.vistaEfectiva() === 'dia' && fecha === this.fechaVisible()) {
      return { ...aviso, detalle: `${detalle}. No entra en el filtro que estás usando.` };
    }
    if (this.vistaEfectiva() !== 'mes') {
      detalle += `. No está en ${this.vistaEfectiva() === 'semana' ? 'la semana' : 'el día'} que estás viendo.`;
    }
    return {
      ...aviso,
      detalle,
      accion: { etiqueta: 'Ir al día', ejecutar: () => this.abrirDia(fecha) },
    };
  }

  /**
   * Hasta conocer la zona, "hoy" es el dia del navegador: entre las 21 y las 24 de Cordoba, uno en UTC
   * ya esta en el dia siguiente. La respuesta trae la zona de la sede y, si el dia era otro y nadie lo
   * eligio, se corrige y se vuelve a pedir. Devuelve si lo hizo.
   */
  private alinearConLaSede(timezone: string | undefined): boolean {
    if (!this.fechaProvisoria) {
      return false;
    }
    this.fechaProvisoria = false;
    const deLaSede = timezone ? hoyEnZona(timezone) : this.fechaVisible();
    if (deLaSede === this.fechaVisible()) {
      return false;
    }
    this.fechaVisible.set(deLaSede);
    this.cargar();
    return true;
  }

  /**
   * La primera lectura ubica la grilla cerca de lo que importa; una relectura nunca la mueve: quien
   * acaba de dar un turno sigue donde estaba (TURNO - Tecnico §86).
   */
  private alLlegarLaAgenda(): void {
    const primera = !this.primeraLecturaHecha;
    this.primeraLecturaHecha = true;
    afterNextRender(
      () => {
        this.ajustarAlto();
        if (primera) {
          this.ubicarLaGrilla();
        }
      },
      { injector: this.injector },
    );
  }

  /** Una vez sola. Si todavia no hay grilla (por box, sin boxes), la ubica al aparecer. */
  private ubicarLaGrilla(): void {
    const grilla = this.grillaRef()?.nativeElement;
    if (this.scrollInicialHecho || grilla === undefined) {
      return;
    }
    this.scrollInicialHecho = true;
    grilla.scrollTop = this.scrollInicial();
  }

  /** La hora actual si se mira hoy; si no, el primer turno; si no hay, las 8 de la mañana. */
  private scrollInicial(): number {
    const linea = this.lineaDeAhora();
    if (linea !== null) {
      return Math.max(0, linea - 96);
    }
    const inicios = this.columnas().flatMap((c) => c.eventos.map((e) => e.inicioMin));
    return Math.max(0, this.arriba(inicios.length > 0 ? Math.min(...inicios) : 8 * 60) - 24);
  }

  /** La grilla usa todo el alto util y el scroll queda adentro (TURNO - Tecnico §59). */
  private readonly ajustarAlto = (): void => {
    const grilla = this.grillaRef()?.nativeElement;
    if (grilla === undefined) {
      return;
    }
    const arriba = grilla.getBoundingClientRect().top + window.scrollY;
    // En una tablet (modo táctil, 16/11/2026) los controles son más altos y la página no tiene que
    // scrollear: la grilla se achica más antes de rendirse. Plegar los filtros le devuelve el alto.
    const tactil =
      document.documentElement.dataset['puntero'] === 'tactil' ||
      window.matchMedia?.('(pointer: coarse)').matches === true;
    const minimo = tactil ? 240 : 320;
    const alto = Math.max(minimo, window.innerHeight - arriba - 16);
    grilla.style.setProperty('--alto-de-grilla', `${alto}px`);
    // Lo que el contenedor agrega abajo se descuenta: la pagina no tiene que crecer.
    const exceso = document.documentElement.scrollHeight - window.innerHeight;
    if (exceso > 0) {
      grilla.style.setProperty('--alto-de-grilla', `${Math.max(minimo, alto - exceso)}px`);
    }
  };

  // -------------------------------------------------------------------------------------
  // Navegacion y filtros
  // -------------------------------------------------------------------------------------

  protected mover(sentido: -1 | 1): void {
    this.fechaProvisoria = false;
    const vista = this.vistaEfectiva();
    this.fechaVisible.set(
      vista === 'mes'
        ? sumarMeses(this.fechaVisible(), sentido)
        : sumarDias(this.fechaVisible(), vista === 'semana' ? 7 * sentido : sentido),
    );
    this.alCambiarVentana();
  }

  /** Del mes al dia: el clic en un dia abre ese dia, con los mismos filtros. */
  protected abrirDia(fecha: string): void {
    this.fechaProvisoria = false;
    this.fechaVisible.set(fecha);
    this.vistaElegida.set('dia');
    this.alCambiarVentana();
  }

  protected descripcionDelDia(dia: DiaDelMes): string {
    const partes = [
      fechaEnPalabras(dia.fecha),
      dia.total === 1 ? '1 turno' : `${dia.total} turnos`,
      ...dia.porEstado.map((e) => `${e.cantidad} ${nombreDeEstadoOperativo(e.estado)}`),
    ];
    if (dia.bloqueos > 0) {
      partes.push(dia.bloqueos === 1 ? '1 bloqueo' : `${dia.bloqueos} bloqueos`);
    }
    return partes.join(', ');
  }

  protected numeroDeDia(fecha: string): number {
    return Number(fecha.slice(8, 10));
  }

  protected irAHoy(): void {
    this.fechaProvisoria = false;
    this.fechaVisible.set(this.hoy());
    this.alCambiarVentana();
  }

  protected irAFecha(valor: string): void {
    if (esFecha(valor)) {
      this.fechaProvisoria = false;
      this.fechaVisible.set(valor);
      this.alCambiarVentana();
    }
  }

  /** El rotulo de la fecha abre el calendario del navegador; donde no hay showPicker, el input lo abre solo. */
  protected abrirCalendario(input: HTMLInputElement): void {
    try {
      input.showPicker?.();
    } catch {
      // Sin gesto de usuario o en un navegador viejo: el clic ya llego al input.
    }
  }

  /**
   * Va al primer dia siguiente que tenga turnos, con los mismos filtros. Mira una ventana (lo que la
   * agenda operativa admite en un pedido); si no hay nada, lo dice y no se mueve.
   */
  protected irAlProximoDiaConTurnos(): void {
    const consultorioId = this.tenant.consultorioId();
    if (consultorioId === null || this.buscandoProximo()) {
      return;
    }
    // Desde el dia siguiente al que se mira; en la semana, desde el lunes que sigue.
    const desde =
      this.vistaEfectiva() === 'semana' ? this.finDeVentana() : sumarDias(this.fechaVisible(), 1);
    this.pedidoDeProximo?.unsubscribe();
    this.buscandoProximo.set(true);
    this.sinProximo.set(false);
    this.pedidoDeProximo = this.api
      .agendaOperativa(consultorioId, {
        desde,
        hasta: sumarDias(desde, DIAS_POR_PEDIDO),
        profesionalId: this.profesionalId() ?? undefined,
        incluirCancelados: this.estadoElegido() === 'CANCELADO',
      })
      .subscribe({
        next: (agenda) => {
          this.buscandoProximo.set(false);
          const zona = agenda.timezone ?? this.timezone();
          const dias = (agenda.turnos ?? [])
            .filter(this.filtroDeTurno())
            .map((t) => diaEnZona(t.turno?.inicio, zona))
            .filter((dia) => dia !== '' && dia >= desde)
            .sort();
          if (dias.length === 0) {
            this.sinProximo.set(true);
            return;
          }
          this.fechaProvisoria = false;
          this.fechaVisible.set(dias[0]);
          this.vistaElegida.set('dia');
          this.alCambiarVentana();
        },
        error: () => {
          this.buscandoProximo.set(false);
          this.sinProximo.set(true);
        },
      });
  }

  protected elegirVista(vista: VistaDeAgenda): void {
    this.vistaElegida.set(vista);
    this.alCambiarVentana();
  }

  protected elegirAgrupacion(agrupacion: AgrupacionDeAgenda): void {
    this.agrupacion.set(agrupacion);
    this.escribirUrl();
    afterNextRender(
      () => {
        this.ajustarAlto();
        this.ubicarLaGrilla();
      },
      { injector: this.injector },
    );
  }

  protected filtrarProfesional(valor: string): void {
    this.profesionalId.set(numeroOVacio(valor));
    this.alCambiarVentana();
  }

  protected limpiarFiltros(): void {
    const leiaCancelados = this.estadoElegido() === 'CANCELADO';
    const habiaProfesional = this.profesionalId() !== null;
    this.profesionalId.set(null);
    this.ofertaId.set(null);
    this.estadoElegido.set('');
    this.paciente.set('');
    this.escribirUrl();
    if (leiaCancelados || habiaProfesional) {
      this.cargar();
    }
  }

  protected filtrarOferta(valor: string): void {
    this.ofertaId.set(numeroOVacio(valor));
    this.escribirUrl();
  }

  protected filtrarEstado(valor: string): void {
    const antes = this.estadoElegido();
    this.estadoElegido.set(valor);
    this.escribirUrl();
    // Solo el estado cancelado cambia lo que hay que leer; el resto filtra lo que ya esta.
    if (antes === 'CANCELADO' || valor === 'CANCELADO') {
      this.cargar();
    }
  }

  private alCambiarVentana(): void {
    this.sinProximo.set(false);
    this.escribirUrl();
    this.cargar();
  }

  // -------------------------------------------------------------------------------------
  // Dibujo
  // -------------------------------------------------------------------------------------

  /** Lo que en esa columna queda fuera de sus franjas de atencion: se dibuja como no disponible. */
  protected fueraDeAtencion(
    columna: ColumnaDeAgenda,
  ): readonly { readonly inicioMin: number; readonly finMin: number }[] {
    const { inicioMin, finMin } = this.rango();
    const tramos: { inicioMin: number; finMin: number }[] = [];
    let desde = inicioMin;
    for (const franja of [...columna.franjas].sort((a, b) => a.inicioMin - b.inicioMin)) {
      if (franja.inicioMin > desde) {
        tramos.push({ inicioMin: desde, finMin: franja.inicioMin });
      }
      desde = Math.max(desde, franja.finMin);
    }
    if (desde < finMin) {
      tramos.push({ inicioMin: desde, finMin });
    }
    return tramos;
  }

  protected diaSiguiente(fecha: string): string {
    return sumarDias(fecha, 1);
  }

  protected arriba(minuto: number): number {
    return (minuto - this.rango().inicioMin) * PX_POR_MINUTO;
  }

  protected alto(desde: number, hasta: number): number {
    return Math.max(PASO_DE_CELDA_MIN * PX_POR_MINUTO * 0.6, (hasta - desde) * PX_POR_MINUTO);
  }

  protected tituloDeColumna(columna: ColumnaDeAgenda): string {
    return this.vistaEfectiva() === 'semana' ? diaCorto(columna.fecha) : columna.titulo;
  }

  protected esHoy(columna: ColumnaDeAgenda): boolean {
    return this.vistaEfectiva() === 'semana' && columna.fecha === this.hoy();
  }

  protected hora(instante: string | undefined): string {
    return horaEnZona(instante, this.timezone());
  }

  protected horaDeMinuto(minuto: number): string {
    return `${String(Math.floor(minuto / 60)).padStart(2, '0')}:${String(minuto % 60).padStart(2, '0')}`;
  }

  /** Lo que da contexto al turno sin saturar: el caso y la sesion, o la prestacion (TURNO.md §31). */
  protected lineaClinica(turno: TurnoDeCalendario): string {
    const operativo = turno.turno?.operativo;
    const partes: string[] = [];
    if (operativo?.numeroCaso) {
      partes.push(`Caso ${operativo.numeroCaso}`);
    }
    if (operativo?.sesionNumero) {
      partes.push(`Sesión ${operativo.sesionNumero}/${operativo.sesionesPlanificadas}`);
    }
    return partes.length > 0 ? partes.join(' · ') : (turno.turno?.ofertaNombre ?? '');
  }

  /** En la vista por profesional el profesional ya esta en la columna: se muestra el box, y al reves. */
  protected lineaDeRecurso(turno: TurnoDeCalendario): string {
    const operativo = turno.turno?.operativo;
    if (this.vistaEfectiva() === 'semana') {
      return [operativo?.profesionalNombre, operativo?.espacioNombre].filter(Boolean).join(' · ');
    }
    return (
      (this.agrupacion() === 'box' ? operativo?.profesionalNombre : operativo?.espacioNombre) ?? ''
    );
  }

  protected descripcion(evento: EventoDeGrilla): string {
    const turno = evento.turno;
    if (turno === undefined) {
      return `${evento.titulo}. ${evento.detalle}`;
    }
    const estado = nombreDeEstadoOperativo(turno.turno?.operativo?.estadoOperativo);
    return [
      `${this.hora(turno.turno?.inicio)} a ${this.hora(turno.turno?.fin)}`,
      turno.turno?.personaNombre,
      turno.turno?.ofertaNombre,
      this.lineaClinica(turno),
      turno.turno?.operativo?.profesionalNombre,
      turno.turno?.operativo?.espacioNombre,
      estado,
      turno.turno?.operativo?.sobreturno ? 'Sobreturno' : '',
      this.reprogramado(turno.turno),
      turno.fueraDeDisponibilidad ? 'A reubicar: quedó fuera de la disponibilidad' : '',
      this.chocaConClase(turno) ? 'A reubicar: choca con una clase' : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }

  /**
   * "Reprogramado, era 10:00": la marca de un turno que se movio, con la hora que tenia. Es un
   * indicador y no un estado (contrato 0.155.0). Vacio si nunca se movio.
   */
  protected reprogramado(turno: TurnoDelDia | undefined): string {
    const operativo = turno?.operativo;
    if (textoDeReprogramado(operativo?.reprogramaciones) === '') {
      return '';
    }
    const era = eraA(this.hora(operativo?.reprogramacion?.inicioOriginal));
    return era === '' ? 'Reprogramado' : `Reprogramado, ${era}`;
  }

  protected nombreDeFiltroDeEstado(valor: string): string {
    return valor === A_REUBICAR ? 'A reubicar' : nombreDeEstadoOperativo(valor);
  }

  protected claseDeEstado(evento: EventoDeGrilla): string {
    return `turno ${claseDeTonoOperativo(evento.turno?.turno?.operativo?.estadoOperativo)}`;
  }

  // -------------------------------------------------------------------------------------
  // Acciones
  // -------------------------------------------------------------------------------------

  protected nuevoTurno(): void {
    this.flujo.nuevoTurno({
      origen: 'AGENDA',
      fecha: this.fechaVisible(),
      profesionalId: this.profesionalId() ?? undefined,
      ofertaId: this.ofertaId() ?? undefined,
    });
  }

  /** Lo que la celda sabe no se vuelve a preguntar (TURNO - Tecnico §15). */
  protected nuevoTurnoEn(columna: ColumnaDeAgenda, celda: CeldaLibre): void {
    this.flujo.nuevoTurno({
      origen: 'AGENDA',
      fecha: columna.fecha,
      inicio: celda.inicio,
      profesionalId: columna.profesionalId,
      espacioId: columna.espacioId,
      ofertaId: this.ofertaId() ?? undefined,
    });
  }

  protected abrirTurno(evento: EventoDeGrilla): void {
    const id = evento.turno?.turno?.id;
    if (id !== undefined) {
      this.flujo.verTurno(id);
    }
  }

  protected bloquearAgenda(): void {
    this.flujo.bloqueoDeAgenda({
      origen: 'AGENDA',
      fecha: this.fechaVisible(),
      profesionalId: this.profesionalId() ?? undefined,
    });
  }
}

/** "Martes 15/12", para decir en el aviso cuando es el turno. */
function diaDeAviso(fecha: string): string {
  const dia = new Date(`${fecha}T00:00:00Z`);
  if (Number.isNaN(dia.getTime())) {
    return '';
  }
  const semana = new Intl.DateTimeFormat('es-AR', { weekday: 'long', timeZone: 'UTC' }).format(dia);
  return `${semana.charAt(0).toUpperCase()}${semana.slice(1)} ${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
}

function numeroOVacio(valor: string): number | null {
  const numero = Number(valor);
  return valor !== '' && Number.isFinite(numero) && numero > 0 ? numero : null;
}
