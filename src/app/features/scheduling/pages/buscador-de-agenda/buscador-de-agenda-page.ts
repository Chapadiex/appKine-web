import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

import { Agenda } from '../../../../api/generated/model/agenda';
import { DiaDeAgenda } from '../../../../api/generated/model/dia-de-agenda';
import { OfertaResponse } from '../../../../api/generated/model/oferta-response';
import { PERMISO_TURNO_MANAGE, PERMISO_TURNO_READ } from '../../../../core/models/permisos';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { RecursoLibre } from '../../../../api/generated/model/recurso-libre';
import { SlotDisponible } from '../../../../api/generated/model/slot-disponible';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { SchedulingApi } from '../../services/scheduling-api';
import { HuecosLiberadosStore } from '../../services/huecos-liberados.store';
import { Pestanas } from '../../../../shared/components/pestanas/pestanas';
import { ETIQUETA_PESTANAS_DE_AGENDA, pestanasDeAgenda } from '../../models/pestanas-de-agenda';
import { recortarVentana, traducirErrorAgenda } from '../../models/agenda-errors';
import {
  diaSinSlots,
  fechaEnPalabras,
  horaEnZona,
  hoyEnZona,
  rangoEnZona,
  slotCompleto,
  sumarDias,
  textoDeCupo,
  textoSinSlots,
} from '../../models/etiquetas-de-agenda';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { FlujoDeTurnosStore } from '../../../../core/services/flujo-de-turnos.store';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { Filtros } from '../../../../shared/components/filtros/filtros';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';

import { Alerta } from '../../../../shared/components/alerta/alerta';
import { NavegadorDeFecha } from '../../../../shared/components/navegador-de-fecha/navegador-de-fecha';

/**
 * Cuantos lugares hay y cuantos quedan en un dia, sumando a todos los profesionales (RQ-CAL-05). Sale de
 * los mismos slots que se dibujan, asi que coincide con lo que el servidor deja reservar. Vacio sin slots.
 */
function lugaresDe(
  slots: readonly { cupoTotal?: number; cupoLibre?: number; profesionalId?: number }[],
): string {
  if (slots.length === 0) {
    return '';
  }
  const total = slots.reduce((suma, slot) => suma + (slot.cupoTotal ?? 0), 0);
  const libres = slots.reduce((suma, slot) => suma + (slot.cupoLibre ?? 0), 0);
  const profesionales = new Set(
    slots.map((slot) => slot.profesionalId).filter((id) => id !== undefined),
  ).size;
  const lugares = `${libres === 1 ? 'Queda 1 lugar' : `Quedan ${libres} lugares`} de ${total}`;
  return profesionales > 1 ? `${lugares} · ${profesionales} profesionales` : lugares;
}

/** Ventana por defecto: una semana. `hasta` es exclusivo. */
const DIAS_POR_DEFECTO = 7;

/** Parte del dia que se mira. La filtra la pantalla: el backend trae el dia entero. */
type Franja = 'TODO' | 'MANANA' | 'TARDE';

/** Hora local de la sede en que termina la manana y empieza la tarde. */
const INICIO_DE_LA_TARDE = '13:00';

/**
 * El buscador de agenda (M12, AKINE-05.01).
 *
 * <p>Es la pantalla con la que el mostrador contesta "¿cuando lo puedo atender?". Elegis una
 * oferta, un rango de fechas y —si querés— un profesional, y ves dia por dia que huecos hay.
 *
 * <h2>1. Ningun dia de la ventana se omite</h2>
 *
 * <p>Es la decision que sostiene toda la pantalla. Un dia sin turnos <b>no se saltea</b>: se
 * dibuja con el motivo que el backend manda, y los nueve motivos tienen texto propio. Saltearlo
 * dejaria al operador frente a un salto de fechas indistinguible de un error del sistema, y un
 * "no hay turnos" generico no le dice si tiene que cargar un horario, habilitar un profesional o
 * simplemente probar otro dia.
 *
 * <h2>2. Un slot completo se muestra, no se esconde</h2>
 *
 * <p>Por lo mismo. Un hueco en la grilla el usuario lo lee como "no atiende a esa hora", que es
 * una afirmacion distinta de "a esa hora atiende y ya se lleno". El slot lleno se dibuja
 * deshabilitado y con la palabra completo.
 *
 * <h2>3. La ventana se recorta sola</h2>
 *
 * <p>El backend acepta 62 dias y responde 400 `ventana-demasiado-amplia` con `maxDays`. Con ese
 * numero la pantalla <b>recorta y reintenta</b> en vez de mostrar un cartel: el usuario pidio un
 * rango grande, no cometio un error. Se le avisa que se recorto, que es distinto de fallar.
 *
 * <h2>4. Los instantes son UTC y la sede puede estar en otro huso</h2>
 *
 * <p>`timezone` viaja en la respuesta y la pantalla lo <b>rotula</b>. Formatear con la zona del
 * navegador mostraria horarios corridos sin que nada falle, que es el peor tipo de bug de agenda:
 * silencioso y con consecuencias en la vida real de un paciente.
 *
 * <h2>5. Reservar es el flujo unico</h2>
 *
 * <p>Elegir el slot abre el flujo de turnos con lo que la grilla ya sabe, y ahi se elige la persona
 * y se confirma. No se reserva desde la grilla: sin resumen previo, un click de mas crea un turno.
 * El flujo es un panel sobre esta pantalla, asi que lo que reserva se relee en el lugar.
 *
 * <p><b>No hay cancelar.</b> AKINE-05.03 quedo fuera de alcance por DP-10 y el endpoint no
 * existe: un boton que promete algo que termina en 404 es peor que su ausencia.
 */
@Component({
  selector: 'app-buscador-de-agenda-page',
  imports: [
    Ayuda,
    CabeceraDePagina,
    EstadoVacio,
    Filtros,
    RouterLink,
    Pestanas,
    Alerta,
    NavegadorDeFecha,
  ],
  templateUrl: './buscador-de-agenda-page.html',
  styleUrl: '../../agenda.css',
})
export class BuscadorDeAgendaPage {
  private readonly api = inject(SchedulingApi);
  private readonly diaDeLaSede = inject(DiaDeLaSede);
  private readonly tenantContext = inject(TenantContextStore);
  private readonly flujo = inject(FlujoDeTurnosStore);

  private readonly permisos = inject(PermissionsStore);
  private readonly huecosLiberados = inject(HuecosLiberadosStore);

  /**
   * Verdadero si el contexto activo puede reservar.
   *
   * <p>Es UX y no seguridad: el backend rechaza igual. Se usa para decidir si el slot es un boton
   * o un texto, <b>nunca</b> para esconderlo.
   */
  protected readonly puedeReservar = computed(() => this.permisos.tiene(PERMISO_TURNO_MANAGE));
  /** Recepcion y series piden `turno:read` (E-8). UX: el backend rechaza igual. */
  protected readonly pestanas = computed(() =>
    pestanasDeAgenda(this.permisos.tiene(PERMISO_TURNO_READ), this.huecosLiberados.cantidad()),
  );
  protected readonly etiquetaDePestanas = ETIQUETA_PESTANAS_DE_AGENDA;
  protected readonly diaSinSlots = diaSinSlots;
  protected readonly fechaEnPalabras = fechaEnPalabras;
  protected readonly slotCompleto = slotCompleto;
  protected readonly textoDeCupo = textoDeCupo;
  protected readonly textoSinSlots = textoSinSlots;

  protected readonly ofertas = signal<readonly OfertaResponse[]>([]);
  protected readonly profesionales = signal<readonly RecursoLibre[]>([]);

  protected readonly ofertaId = signal<number | null>(null);
  protected readonly profesionalId = signal<number | null>(null);
  protected readonly desde = signal(this.diaDeLaSede.hoy());
  protected readonly hasta = signal(sumarDias(this.diaDeLaSede.hoy(), DIAS_POR_DEFECTO));
  protected readonly franja = signal<Franja>('TODO');

  /**
   * `true` mientras el borde sigue siendo el default calculado con el dia del NAVEGADOR.
   *
   * <p>El dia que vale es el de la sede, y su zona recien llega con la primera agenda. Entre las
   * 21:00 y las 24:00 de Cordoba un navegador en UTC ya esta en el dia siguiente: la ventana
   * arrancaba un dia tarde y el recorte a 62 dias terminaba un dia despues (lo destapo el E2E del
   * CI, que corre en UTC). Con la primera respuesta los bordes que nadie toco se mueven al dia de la
   * sede y se vuelve a pedir; los que el usuario eligio no se tocan.
   */
  private desdePorDefecto = true;
  private hastaPorDefecto = true;

  /**
   * La consulta de agenda en vuelo. Cada consulta nueva cancela la anterior: sin esto gana la
   * respuesta que llega ULTIMA y no la del pedido mas nuevo, y la ventana mas ancha —la que tarda
   * mas— pisaba la grilla de la que el usuario acababa de pedir. Lo destapo el E2E contra el
   * backend real (AKINE E-2).
   */
  private consultaEnVuelo: Subscription | null = null;

  protected readonly agenda = signal<Agenda | null>(null);
  protected readonly cargando = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly faltaContexto = signal(false);
  /** Aviso de que la ventana se recorto sola. No es un error: la consulta se hizo igual. */
  protected readonly avisoDeRecorte = signal<string | null>(null);

  protected readonly dias = computed<readonly DiaDeAgenda[]>(() => this.agenda()?.dias ?? []);
  protected readonly timezone = computed(() => this.agenda()?.timezone ?? '');

  /**
   * Lo que duran los turnos de la ventana. Sin filtro por profesional, los que tienen duracion propia
   * duran otra cosa: con mas de una no hay "la" duracion, y `0` deja cada slot diciendo su rango.
   */
  protected readonly duracion = computed(() => {
    const minutos = new Set(
      this.dias()
        .flatMap((dia) => dia.slots ?? [])
        .map((slot) => (Date.parse(slot.hasta ?? '') - Date.parse(slot.desde ?? '')) / 60_000),
    );
    if (minutos.size === 0) {
      return this.agenda()?.duracionMinutos ?? 0;
    }
    return minutos.size === 1 ? [...minutos][0] : 0;
  });

  /** `true` cuando toda la ventana quedo sin un solo slot: el resumen lo dice arriba. */
  protected readonly ventanaVacia = computed(
    () => this.dias().length > 0 && this.dias().every((dia) => diaSinSlots(dia)),
  );

  /** Cada dia con los slots de la franja elegida. El dia se conserva aunque se quede sin ninguno. */
  protected readonly diasDeLaFranja = computed(() =>
    this.dias().map((dia) => {
      const deLaFranja = (dia.slots ?? []).filter((slot) =>
        enFranja(slot, this.franja(), this.timezone()),
      );
      return { dia, slots: unoPorHorario(deLaFranja), lugares: lugaresDe(deLaFranja) };
    }),
  );

  /** Ningun horario libre a la vista: es cuando se ofrece la lista de espera (TURNO §20). */
  protected readonly sinHorarioLibre = computed(
    () => !this.diasDeLaFranja().some(({ slots }) => slots.some((slot) => !slotCompleto(slot))),
  );

  constructor() {
    effect(() => {
      // Cambiar de organizacion o de sede invalida todo: las ofertas, las habilitaciones y la
      // grilla son de la sede anterior. Dejarlas en pantalla es la fuga de tenant.
      this.tenantContext.contextEpoch();
      untracked(() => {
        this.ofertas.set([]);
        this.profesionales.set([]);
        this.ofertaId.set(null);
        this.profesionalId.set(null);
        this.agenda.set(null);
        this.limpiarAvisos();
        this.cargarOfertas();
      });
    });

    // Sin oferta elegida `buscar` no hace nada, asi que la primera corrida no pide nada.
    effect(() => {
      this.flujo.cambios();
      untracked(() => this.buscar());
    });
  }

  protected rango(slot: SlotDisponible): string {
    return rangoEnZona(slot, this.timezone());
  }

  // -------------------------------------------------------------------------------------
  // Ofertas y profesionales
  // -------------------------------------------------------------------------------------

  private cargarOfertas(): void {
    const consultorioId = this.tenantContext.consultorioId();
    if (consultorioId === null) {
      this.faltaContexto.set(true);
      this.error.set(
        'Para ver la agenda hay que tener un consultorio elegido: la agenda es de una sede.',
      );
      return;
    }

    this.api.ofertasAgendables(consultorioId).subscribe({
      next: (ofertas) => this.ofertas.set(ofertas),
      error: (error: unknown) => this.mostrarError(error),
    });
  }

  protected elegirOferta(valor: string): void {
    const id = Number(valor);
    this.profesionalId.set(null);
    this.profesionales.set([]);
    this.agenda.set(null);
    this.limpiarAvisos();

    if (!Number.isFinite(id) || id <= 0) {
      this.ofertaId.set(null);
      return;
    }

    this.ofertaId.set(id);
    const consultorioId = this.tenantContext.consultorioId();
    if (consultorioId === null) {
      return;
    }

    // Turno por practica (0.222.0): sin habilitaciones, cualquier profesional de la sede atiende
    // cualquier practica de la sede. El servidor dice quienes son, por nombre.
    this.api.profesionales(consultorioId, id).subscribe({
      next: (lista) => this.profesionales.set(lista),
      error: () => this.profesionales.set([]),
    });

    this.buscar();
  }

  protected elegirProfesional(valor: string): void {
    const id = Number(valor);
    this.profesionalId.set(Number.isFinite(id) && id > 0 ? id : null);
    this.buscar();
  }

  protected elegirFranja(valor: string): void {
    this.franja.set(valor === 'MANANA' || valor === 'TARDE' ? valor : 'TODO');
  }

  /**
   * Cambiar el rango descarta el aviso de recorte antes de volver a consultar.
   *
   * <p>El aviso habla de <b>una</b> ventana: la que el backend rechazo por ancha. Dejarlo dibujado
   * sobre la consulta siguiente afirma que esa tambien se recorto, y el usuario no tiene como
   * saber cual de las dos describe. No se limpia dentro de {@link buscar} porque el reintento
   * automatico pasa por ahi <b>despues</b> de poner el aviso, y lo borraria en el acto.
   */
  protected cambiarDesde(valor: string): void {
    this.avisoDeRecorte.set(null);
    this.desdePorDefecto = false;
    this.desde.set(valor);
    this.buscar();
  }

  protected cambiarHasta(valor: string): void {
    this.avisoDeRecorte.set(null);
    this.hastaPorDefecto = false;
    this.hasta.set(valor);
    this.buscar();
  }

  /**
   * ‹ y › del navegador del canvas: corre la ventana entera, con su mismo largo, hacia atras o
   * hacia adelante. Mueve los dos bordes a la vez y consulta una sola vez.
   */
  protected moverVentana(sentido: -1 | 1): void {
    const largo = Math.max(1, diasEntre(this.desde(), this.hasta()));
    this.fijarVentana(sumarDias(this.desde(), sentido * largo), largo);
  }

  /** "Hoy": la ventana arranca en el dia de la sede y conserva su largo. */
  protected irAHoy(): void {
    const largo = Math.max(1, diasEntre(this.desde(), this.hasta()));
    const tz = this.timezone();
    this.fijarVentana(tz === '' ? this.diaDeLaSede.hoy() : hoyEnZona(tz), largo);
  }

  private fijarVentana(desde: string, largo: number): void {
    this.avisoDeRecorte.set(null);
    this.desdePorDefecto = false;
    this.hastaPorDefecto = false;
    this.desde.set(desde);
    this.hasta.set(sumarDias(desde, largo));
    this.buscar();
  }

  /** `19 – 25 de octubre de 2026`: el rango de la ventana en palabras, con el ultimo dia incluido. */
  protected readonly etiquetaDeVentana = computed(() =>
    rangoEnPalabras(this.desde(), sumarDias(this.hasta(), -1)),
  );

  // -------------------------------------------------------------------------------------
  // La consulta
  // -------------------------------------------------------------------------------------

  protected buscar(): void {
    const consultorioId = this.tenantContext.consultorioId();
    const ofertaId = this.ofertaId();
    if (consultorioId === null || ofertaId === null) {
      return;
    }

    this.cargando.set(true);
    this.error.set(null);
    this.faltaContexto.set(false);

    this.consultaEnVuelo?.unsubscribe();
    this.consultaEnVuelo = this.api
      .buscarAgenda(consultorioId, ofertaId, {
        desde: this.desde(),
        hasta: this.hasta(),
        profesionalId: this.profesionalId() ?? undefined,
      })
      .subscribe({
        next: (agenda) => {
          if (this.corregirAlDiaDeLaSede(agenda.timezone ?? '')) {
            return;
          }
          this.agenda.set(agenda);
          this.cargando.set(false);
        },
        error: (error: unknown) => {
          this.cargando.set(false);
          const traducido = traducirErrorAgenda(error);

          // El unico error que la pantalla resuelve sola: el backend dijo cuanto acepta, asi que
          // se recorta y se vuelve a pedir. Sin `maxDays` no hay nada que recortar y se muestra.
          if (traducido.causa === 'ventana-demasiado-amplia') {
            const recortada = recortarVentana(this.desde(), traducido.maxDias);
            if (recortada !== null && recortada !== this.hasta()) {
              this.hasta.set(recortada);
              this.avisoDeRecorte.set(traducido.mensaje);
              this.buscar();
              return;
            }
          }

          this.agenda.set(null);
          this.error.set(traducido.mensaje);
          this.faltaContexto.set(traducido.causa === 'sin-contexto');
        },
      });
  }

  /**
   * Mueve al dia de la sede los bordes que siguen en su default del navegador y vuelve a pedir.
   * Devuelve `true` cuando la respuesta en mano es de otra ventana y hay que tirarla.
   */
  private corregirAlDiaDeLaSede(timezone: string): boolean {
    if (!this.desdePorDefecto || timezone === '') {
      return false;
    }
    this.desdePorDefecto = false;
    const deLaSede = hoyEnZona(timezone);
    if (deLaSede === this.desde()) {
      return false;
    }
    this.desde.set(deLaSede);
    // Un `hasta` elegido a mano se respeta, salvo que la ventana corrida quede vacia o invertida.
    if (this.hastaPorDefecto || this.hasta() <= deLaSede) {
      this.hasta.set(sumarDias(deLaSede, DIAS_POR_DEFECTO));
    }
    this.buscar();
    return true;
  }

  /** Abre el flujo unico con lo que la grilla ya sabe. */
  protected reservar(dia: DiaDeAgenda, slot: SlotDisponible): void {
    const ofertaId = this.ofertaId();
    if (ofertaId === null || slot.desde === undefined) {
      return;
    }

    this.flujo.nuevoTurno({
      origen: 'DISPONIBILIDAD',
      ofertaId,
      fecha: dia.fecha,
      inicio: slot.desde,
      // El del slot y no el del filtro: sin filtro la grilla trae los de todos los
      // profesionales, y el que atiende ese hueco es el que el slot declara.
      profesionalId: slot.profesionalId,
    });
  }

  protected agregarAListaDeEspera(): void {
    const ofertaId = this.ofertaId();
    if (ofertaId !== null) {
      this.flujo.listaDeEspera({
        origen: 'DISPONIBILIDAD',
        ofertaId,
        fecha: this.desde(),
        profesionalId: this.profesionalId() ?? undefined,
      });
    }
  }

  private limpiarAvisos(): void {
    this.error.set(null);
    this.faltaContexto.set(false);
    this.avisoDeRecorte.set(null);
  }

  private mostrarError(error: unknown): void {
    const traducido = traducirErrorAgenda(error);
    this.error.set(traducido.mensaje);
    this.faltaContexto.set(traducido.causa === 'sin-contexto');
  }
}

/** Si el slot empieza dentro de la franja, con la hora local de la sede y no la del navegador. */
/**
 * Una hora es un solo boton: repetirla por cada profesional, sin decir de quien es, no ayuda a elegir.
 * Libre si alguno la atiende. Con uno solo libre el turno ya es de esa persona; con varios, quien
 * atiende se elige en el panel, que pregunta cuales siguen libres.
 */
function unoPorHorario(slots: readonly SlotDisponible[]): readonly SlotDisponible[] {
  const porInicio = new Map<string | undefined, SlotDisponible[]>();
  for (const slot of slots) {
    porInicio.set(slot.desde, [...(porInicio.get(slot.desde) ?? []), slot]);
  }
  return [...porInicio.values()].map((grupo) => {
    const libres = grupo.filter((slot) => !slotCompleto(slot));
    if (libres.length === 0) {
      return grupo[0];
    }
    return libres.length === 1 ? libres[0] : { ...libres[0], profesionalId: undefined };
  });
}

function enFranja(slot: SlotDisponible, franja: Franja, timezone: string): boolean {
  if (franja === 'TODO') {
    return true;
  }
  const deManana = horaEnZona(slot.desde, timezone) < INICIO_DE_LA_TARDE;
  return franja === 'MANANA' ? deManana : !deManana;
}

/** Dias de calendario entre dos fechas locales `YYYY-MM-DD`. */
function diasEntre(desde: string, hasta: string): number {
  const ms = Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.round(ms / 86_400_000) : 0;
}

/** `19 – 25 de octubre de 2026`, o con los dos meses si el rango los cruza. */
function rangoEnPalabras(primero: string, ultimo: string): string {
  const a = new Date(`${primero}T00:00:00Z`);
  const b = new Date(`${ultimo}T00:00:00Z`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) {
    return '';
  }
  const formato = (opciones: Intl.DateTimeFormatOptions, dia: Date) =>
    new Intl.DateTimeFormat('es-AR', { ...opciones, timeZone: 'UTC' }).format(dia);
  const completo = formato({ day: 'numeric', month: 'long', year: 'numeric' }, b);
  if (primero === ultimo) {
    return completo;
  }
  const mismoMes = a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear();
  const inicio = mismoMes
    ? formato({ day: 'numeric' }, a)
    : formato({ day: 'numeric', month: 'long' }, a);
  return `${inicio} – ${completo}`;
}
