import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  input,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

import { LlamadaDeHerramientaDelAsistente } from '../../../../api/generated/model/llamada-de-herramienta-del-asistente';
import { OpcionDePersonaDelAsistente } from '../../../../api/generated/model/opcion-de-persona-del-asistente';
import { RespuestaAsistenteResponse } from '../../../../api/generated/model/respuesta-asistente-response';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { FuncionesIaStore } from '../../../../core/services/funciones-ia.store';
import { ManualStore } from '../../../../core/services/manual.store';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import {
  PERMISO_BIBLIOTECA_CONSULTAR,
  PERMISO_BIBLIOTECA_MANAGE,
} from '../../../../core/models/permisos';
import {
  CapturaAmpliada,
  MarkdownSeguro,
} from '../../../../shared/components/markdown-seguro/markdown-seguro';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { FuentesDeBibliografia } from '../../../../shared/components/fuentes-de-bibliografia/fuentes-de-bibliografia';
import { Icono, type NombreDeIcono } from '../../../../shared/components/icono/icono';
import { formatearInstante } from '../../../../shared/utils/instantes';
import { rutaDePantalla } from '../../../../shared/utils/ruta-de-pantalla';
import { traducirErrorAsistente } from '../../models/asistente-errors';
import { nuevoIdDeConsulta } from '../../models/espera-del-asistente';
import { TurnoPrevioRequest } from '../../../../api/generated/model/turno-previo-request';
import {
  idDePersonaEnRuta,
  parsearTextoDelAgente,
  personasEnlazadas,
} from '../../models/texto-del-agente';
import { AsistenteApi } from '../../services/asistente-api';
import { EsperaDelAsistente } from '../espera-del-asistente/espera-del-asistente';
import { TextoDelAgente } from '../texto-del-agente/texto-del-agente';
import { Dictado } from '../../../../shared/dictado/dictado.directive';
import { TarjetaDeAccion } from '../tarjeta-de-accion/tarjeta-de-accion';

let siguienteId = 0;
/** Una consulta entra en 300; una atención dictada con su nota necesita más. */
const MAX_PREGUNTA = 600;
/** El servidor usa los últimos cinco: mandar más es ruido. */
const MAX_TURNOS = 5;
const MAX_FILAS_VISIBLES = 10;
const AVISO_BASE = 'Responde con los datos de la sede activa y con tus permisos.';
const AVISO_BASE_CON_BIBLIOTECA =
  'Responde con los datos de la sede activa, con tus permisos y con la bibliografía del centro.';
const AVISO_SOLO_CONSULTA = 'Sólo consulta: no modifica nada.';
/** Desde que el servidor propone una acción: ya no es sólo consulta, pero nada se graba sin confirmar. */
const AVISO_CON_ACCIONES =
  'Antes de grabar algo te muestra qué entendió y esperás vos para confirmar.';

/** Lo que se puede preguntar, como punto de partida. */
export const SUGERENCIAS: readonly string[] = [
  '¿Quiénes vienen hoy?',
  '¿Cuánto se facturó este mes?',
  '¿Cuántos turnos se cancelaron este mes?',
];
/** Se suma a las anteriores para quien puede consultar la bibliografía del centro. */
export const SUGERENCIA_DE_BIBLIOTECA = '¿Qué dice la bibliografía sobre la lumbalgia crónica?';

/** Claves de las filas que no se muestran en la tabla: son ids internos. */
const CLAVES_OCULTAS = new Set([
  'personaId',
  'turnoId',
  'sesionId',
  'claseId',
  'persona_id',
  'turno_id',
  'sesion_id',
  'clase_id',
]);
/** El servidor admite hasta 10 personas y 2500 caracteres por turno del historial. */
const MAX_PERSONAS_POR_TURNO = 10;
const MAX_RESPUESTA_EN_HISTORIAL = 2500;

/** Cada herramienta del agente, en palabras, para "Ver cómo lo resolví". */
const HERRAMIENTAS: Readonly<Record<string, string>> = {
  buscar_persona: 'Buscó la persona',
  turnos: 'Turnos',
  ausentes: 'Ausentes',
  practicas_aplicadas: 'Prácticas aplicadas',
  arancel_vigente: 'Arancel vigente',
  deudas_persona: 'Deudas',
  datos_persona: 'Datos de la persona',
  casos_persona: 'Casos',
  buscar_oferta: 'Ofertas',
  buscar_en_bibliografia: 'Buscar en la bibliografía',
  ficha_paciente: 'Ficha del paciente',
  ficha_practica: 'Ficha de la práctica',
  agenda_del_dia: 'Ficha de la agenda del día',
  consulta_sql: 'Consulta a la base',
  consulta_sql_clinica: 'Consulta a la base',
  como_se_hace: 'Manual',
  reporte: 'Reporte',
  clases: 'Clases',
};

/** Una llamada a herramienta lista para mostrar. */
export interface PasoDelAgente {
  readonly etiqueta: string;
  /** La entrada en "clave: valor", separada por " · "; vacía si no tuvo. */
  readonly entrada: string;
  readonly sinPermiso: boolean;
  readonly filas: number;
}

export function pasoDelAgente(llamada: LlamadaDeHerramientaDelAsistente): PasoDelAgente {
  const entrada = Object.entries(llamada.entrada ?? {})
    .filter(([, valor]) => valor !== null && valor !== undefined && valor !== '')
    .map(([clave, valor]) => `${clave.replaceAll('_', ' ')}: ${valorCompacto(valor)}`)
    .join(' · ');
  return {
    etiqueta: HERRAMIENTAS[llamada.herramienta] ?? llamada.herramienta.replaceAll('_', ' '),
    entrada,
    sinPermiso: llamada.sinPermiso,
    filas: llamada.filas,
  };
}

function valorCompacto(valor: unknown): string {
  if (Array.isArray(valor)) {
    return valor.map(valorCompacto).join(', ');
  }
  if (typeof valor === 'object' && valor !== null) {
    return JSON.stringify(valor);
  }
  return String(valor);
}
const ETIQUETAS: Readonly<Record<string, string>> = {
  inicio: 'Fecha y hora',
  estado: 'Estado',
  oferta: 'Servicio',
  profesional: 'Profesional',
  paciente: 'Paciente',
  clase: 'Clase',
  estadoClase: 'Estado de la clase',
  participante: 'Participante',
  resultado: 'Asistencia',
  seccion: 'Sección',
  etiqueta: 'Indicador',
  tipo: 'Tipo',
  valor: 'Valor',
  moneda: 'Moneda',
};

/** La tabla de una respuesta, ya armada: se calcula una vez al llegar y no en cada render. */
/**
 * Los valores de estado que manda el backend, en palabras. Locales a esta pantalla: ADR-0004 no deja
 * importar los formateadores de turnos, asistencia ni reportes desde otra funcionalidad.
 */
const VALORES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  estado: {
    RESERVADO: 'reservado',
    CONFIRMADO: 'confirmado',
    PRESENTE: 'presente, esperando',
    EN_ATENCION: 'en atención',
    ATENDIDO: 'atendido',
    AUSENTE: 'ausente',
    RETIRADO: 'se retiró sin atenderse',
    CANCELADO: 'cancelado',
  },
  resultado: { PRESENTE: 'presente', PRESENTE_TARDE: 'llegó tarde', AUSENTE: 'ausente' },
  estadoClase: {
    PROGRAMADA: 'programada',
    EN_CURSO: 'en curso',
    REALIZADA: 'realizada',
    CANCELADA: 'cancelada',
  },
  tipo: { DINERO: 'dinero', CONTEO: 'cantidad', PORCENTAJE: 'porcentaje' },
};
const NUMERO = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
const INSTANTE_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

export interface TablaDeDatos {
  readonly columnas: readonly string[];
  readonly filas: readonly (readonly string[])[];
  readonly total: number;
}

export interface MensajeDelAsistente {
  readonly rol: 'usuario' | 'asistente';
  readonly texto: string;
  readonly estado: 'esperando' | 'listo' | 'error';
  /** El error es falta de servicio o de cupo: se avisa como advertencia, no como falla. */
  readonly esAdvertencia?: boolean;
  /** La pregunta que originó la respuesta: una opción elegida la reenvía con el `personaId`. */
  readonly pregunta?: string;
  readonly respuesta?: RespuestaAsistenteResponse;
  readonly tabla?: TablaDeDatos;
  /** Las herramientas que llamó el agente, para "Ver cómo lo resolví". */
  readonly pasos?: readonly PasoDelAgente[];
  /** La consulta en curso, para seguir su progreso mientras se espera. */
  readonly espera?: { consultorioId: number; consultaId: string };
}

/**
 * Charla con el asistente de datos, la de la pantalla y la del panel flotante. Vive sólo en memoria: se pierde al salir, al cambiar de sede o
 * con "Nueva charla". El servidor no la guarda; el historial viaja en cada pregunta.
 */
@Component({
  selector: 'app-charla-del-asistente',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Dictado,
    EsperaDelAsistente,
    EstadoVacio,
    FuentesDeBibliografia,
    Icono,
    MarkdownSeguro,
    RouterLink,
    TarjetaDeAccion,
    TextoDelAgente,
  ],
  host: { class: 'charla', '[class.charla--compacta]': 'compacta()' },
  templateUrl: './charla-del-asistente.html',
  styleUrl: './charla-del-asistente.css',
})
export class CharlaDelAsistente {
  private readonly api = inject(AsistenteApi);
  private readonly router = inject(Router);
  private readonly manual = inject(ManualStore);
  private readonly tenantContext = inject(TenantContextStore);
  private readonly diaDeLaSede = inject(DiaDeLaSede);
  private readonly permisos = inject(PermissionsStore);
  private readonly funcionesIa = inject(FuncionesIaStore);

  /** En el panel flotante: lista más baja y sin tarjeta propia. */
  readonly compacta = input(false);

  /** Único por instancia: la pantalla y el panel flotante pueden convivir en el DOM. */
  protected readonly idPregunta = `asistente-pregunta-${++siguienteId}`;

  /** Hubo al menos una propuesta en esta charla: el aviso deja de decir "sólo consulta". */
  private readonly huboAcciones = signal(false);
  /** El mismo criterio con el que el menú muestra "Consultar bibliografía". */
  private readonly consultaBiblioteca = computed(
    () =>
      this.permisos.tiene(PERMISO_BIBLIOTECA_CONSULTAR) && this.funcionesIa.activa('BIBLIOTECA'),
  );
  protected readonly puedeAbrirLibros = computed(() =>
    this.permisos.tiene(PERMISO_BIBLIOTECA_MANAGE),
  );
  protected readonly aviso = computed(() => {
    const base = this.consultaBiblioteca() ? AVISO_BASE_CON_BIBLIOTECA : AVISO_BASE;
    return `${base} ${this.huboAcciones() ? AVISO_CON_ACCIONES : AVISO_SOLO_CONSULTA}`;
  });
  protected readonly sede = this.tenantContext.consultorioId;
  protected readonly maxPregunta = MAX_PREGUNTA;
  protected readonly sugerencias = computed(() =>
    this.consultaBiblioteca() ? [...SUGERENCIAS, SUGERENCIA_DE_BIBLIOTECA] : SUGERENCIAS,
  );
  protected readonly maxFilas = MAX_FILAS_VISIBLES;

  protected readonly mensajes = signal<readonly MensajeDelAsistente[]>([]);
  protected readonly texto = signal('');
  protected readonly deshabilitado = signal(false);
  protected readonly anuncio = signal('');

  /** `true` mientras se espera la respuesta; el botón flotante lo muestra como «pensando». */
  readonly enCurso = computed(() => this.mensajes().at(-1)?.estado === 'esperando');
  protected readonly puedeEnviar = computed(
    () => !this.deshabilitado() && !this.enCurso() && this.texto().trim().length > 0,
  );

  private readonly lista = viewChild<ElementRef<HTMLElement>>('lista');
  private suscripcion: Subscription | null = null;
  /** Burbuja que se está escribiendo y cuántos caracteres ya se ven. */
  private readonly escritura = signal<{ indice: number; largo: number } | null>(null);
  private temporizador: ReturnType<typeof setInterval> | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.abortar());
    // Cambiar de sede corta la charla: las respuestas y el historial son de la sede anterior.
    let sede: number | null | undefined;
    effect(() => {
      const actual = this.tenantContext.consultorioId();
      untracked(() => {
        if (sede !== undefined && sede !== actual) {
          this.nuevaCharla();
          this.deshabilitado.set(false);
        }
        sede = actual;
      });
    });
    effect(() => {
      this.mensajes();
      this.escritura();
      const el = this.lista()?.nativeElement;
      if (el) {
        queueMicrotask(() => {
          el.scrollTop = el.scrollHeight;
        });
      }
    });
  }

  protected alEscribir(evento: Event): void {
    this.texto.set((evento.target as HTMLTextAreaElement).value);
  }

  protected alTeclear(evento: KeyboardEvent): void {
    if (evento.key === 'Enter' && !evento.shiftKey && !evento.isComposing) {
      evento.preventDefault();
      this.enviar();
    }
  }

  protected enviar(): void {
    if (!this.puedeEnviar()) {
      return;
    }
    const pregunta = this.texto().trim();
    this.texto.set('');
    this.preguntar(pregunta, pregunta);
  }

  protected usarSugerencia(pregunta: string): void {
    if (this.deshabilitado() || this.enCurso()) {
      return;
    }
    this.preguntar(pregunta, pregunta);
  }

  /** Reenvía la pregunta de la aclaración con la persona elegida. */
  protected elegirOpcion(mensaje: MensajeDelAsistente, opcion: OpcionDePersonaDelAsistente): void {
    if (this.enCurso() || !mensaje.pregunta) {
      return;
    }
    this.preguntar(mensaje.pregunta, opcion.etiqueta, opcion.personaId);
  }

  /** Deja escrita una pregunta que viene de otra pantalla (la ayuda), para que la persona la envíe. */
  escribirPregunta(texto: string): void {
    this.texto.set(texto);
  }

  /** Qué dice y con qué ícono el botón que lleva a la pantalla del enlace. */
  protected destinoDelEnlace(
    enlace: string,
    delManual: boolean,
  ): { texto: string; icono: NombreDeIcono } {
    return destinoDelEnlace(enlace, delManual);
  }

  /**
   * Una respuesta que cita una ficha del manual: su texto es el Markdown de la ficha (con capturas).
   * El resto lo redacta el agente y va con el formato liviano de `app-texto-del-agente`.
   */
  protected esDelManual(m: MensajeDelAsistente): boolean {
    return m.respuesta ? this.fichaDelManual(m.respuesta) !== null : false;
  }

  /** La ficha citada por una respuesta del manual, o null. */
  protected fichaDelManual(r: RespuestaAsistenteResponse): string | null {
    const ficha = r.filas[0]?.['manualFicha'];
    return typeof ficha === 'string' ? ficha : null;
  }

  protected verFicha(id: string): void {
    this.manual.verFicha(id);
  }

  protected verCaptura(captura: CapturaAmpliada): void {
    window.open(captura.src, '_blank', 'noopener');
  }

  nuevaCharla(): void {
    this.abortar();
    this.mensajes.set([]);
    this.texto.set('');
  }

  /** La persona dejó de esperar: se corta la consulta y queda el aviso, sin respuesta ni historial. */
  protected dejarDeEsperar(): void {
    if (!this.enCurso()) {
      return;
    }
    this.abortar();
    this.cambiarUltimo((m) => ({
      ...m,
      estado: 'listo',
      texto: 'Dejé de esperar la respuesta. Podés volver a preguntar cuando quieras.',
      espera: undefined,
    }));
    this.anuncio.set('Consulta cancelada');
  }

  private preguntar(pregunta: string, visible: string, personaId?: number): void {
    const sede = this.tenantContext.consultorioId();
    if (sede === null) {
      return;
    }
    const consultaId = nuevoIdDeConsulta();
    const historial = this.historial();
    this.mensajes.update((ms) => [
      ...ms,
      { rol: 'usuario', texto: visible, estado: 'listo' },
      {
        rol: 'asistente',
        texto: '',
        estado: 'esperando',
        pregunta,
        espera: { consultorioId: sede, consultaId },
      },
    ]);
    this.anuncio.set('Trabajando en tu consulta');
    this.abortar();
    this.suscripcion = this.api
      .consultar(sede, pregunta, historial, personaId, rutaDePantalla(this.router.url), consultaId)
      .subscribe({
        next: (respuesta) => {
          const tabla =
            respuesta.filas.length > 0 && this.fichaDelManual(respuesta) === null
              ? this.armarTabla(respuesta)
              : undefined;
          const pasos = (respuesta.herramientas ?? []).map(pasoDelAgente);
          if (respuesta.accion) {
            this.huboAcciones.set(true);
          }
          this.cambiarUltimo((m) => ({
            ...m,
            estado: 'listo',
            texto: respuesta.texto,
            respuesta,
            tabla,
            pasos,
          }));
          this.anuncio.set('Respuesta lista');
          this.escribir(this.mensajes().length - 1, respuesta.texto.length);
        },
        error: (error: unknown) => this.fallar(error),
      });
  }

  /** Texto de la burbuja: mientras se escribe, sólo lo que ya apareció. */
  protected textoVisible(m: MensajeDelAsistente, indice: number): string {
    const escritura = this.escritura();
    return escritura?.indice === indice ? m.texto.slice(0, escritura.largo) : m.texto;
  }

  protected escribiendo(indice: number): boolean {
    return this.escritura()?.indice === indice;
  }

  /**
   * Efecto de escritura: la respuesta ya llegó entera (sin streaming) y se revela de a
   * poco, en texto plano; el formato aparece al terminar, en no más de ~1,5 s. Sin animación si el usuario pidió movimiento reducido.
   * Los datos, opciones y enlace aparecen al terminar.
   */
  private escribir(indice: number, total: number): void {
    this.terminarEscritura();
    const reducido =
      typeof window.matchMedia !== 'function' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducido || total === 0) {
      return;
    }
    const paso = Math.max(2, Math.ceil(total / 75));
    this.escritura.set({ indice, largo: 0 });
    this.temporizador = setInterval(() => {
      const actual = this.escritura();
      if (!actual || actual.largo + paso >= total) {
        this.terminarEscritura();
      } else {
        this.escritura.set({ indice, largo: actual.largo + paso });
      }
    }, 20);
  }

  private terminarEscritura(): void {
    if (this.temporizador !== null) {
      clearInterval(this.temporizador);
      this.temporizador = null;
    }
    this.escritura.set(null);
  }

  /**
   * Las últimas preguntas con el texto que respondió el agente y las personas que nombró, para que
   * "¿y la semana pasada?" o "¿y qué debe?" se entiendan. Nunca filas: el servidor vuelve a pedir
   * cada dato.
   */
  private historial(): TurnoPrevioRequest[] {
    const turnos: TurnoPrevioRequest[] = [];
    for (const m of this.mensajes()) {
      if (m.rol === 'asistente' && m.estado === 'listo' && m.pregunta && m.respuesta) {
        turnos.push({
          pregunta: m.pregunta,
          respuesta: m.respuesta.texto.slice(0, MAX_RESPUESTA_EN_HISTORIAL),
          personaIds: personasDeLaRespuesta(m.respuesta),
        });
      }
    }
    return turnos.slice(-MAX_TURNOS);
  }

  /** Columnas con dato en las primeras filas (sin ids internos), y fechas en la zona de la sede. */
  private armarTabla(respuesta: RespuestaAsistenteResponse): TablaDeDatos {
    const visibles = respuesta.filas.slice(0, MAX_FILAS_VISIBLES) as Record<string, unknown>[];
    const claves = [
      ...new Set(
        visibles.flatMap((fila) =>
          Object.entries(fila)
            .filter(
              ([clave, valor]) =>
                !CLAVES_OCULTAS.has(clave) && valor !== null && valor !== undefined,
            )
            .map(([clave]) => clave),
        ),
      ),
    ];
    const zona = this.diaDeLaSede.zona();
    const celda = (fila: Record<string, unknown>, clave: string): string => {
      const valor = fila[clave];
      if (valor === null || valor === undefined) {
        return '—';
      }
      // Instantes ISO (de las intenciones y de las consultas libres) en la zona de la sede.
      if (typeof valor === 'string' && INSTANTE_ISO.test(valor)) {
        return formatearInstante(valor, zona) ?? valor;
      }
      if (typeof valor === 'number') {
        return NUMERO.format(valor);
      }
      if (typeof valor === 'boolean') {
        return valor ? 'sí' : 'no';
      }
      return VALORES[clave]?.[String(valor)] ?? String(valor);
    };
    return {
      columnas: claves.map((clave) => ETIQUETAS[clave] ?? clave.replaceAll('_', ' ')),
      filas: visibles.map((fila) => claves.map((clave) => celda(fila, clave))),
      total: respuesta.filas.length,
    };
  }

  private abortar(): void {
    this.terminarEscritura();
    this.suscripcion?.unsubscribe();
    this.suscripcion = null;
  }

  private cambiarUltimo(cambio: (m: MensajeDelAsistente) => MensajeDelAsistente): void {
    this.mensajes.update((actuales) => {
      const ultimo = actuales.at(-1);
      return ultimo ? [...actuales.slice(0, -1), cambio(ultimo)] : actuales;
    });
  }

  private fallar(error: unknown): void {
    const traducido = traducirErrorAsistente(error);
    if (traducido.causa === 'deshabilitado') {
      this.deshabilitado.set(true);
      this.mensajes.set([]);
      return;
    }
    const esAdvertencia = traducido.causa === 'sin-servicio';
    this.cambiarUltimo((m) => ({ ...m, estado: 'error', esAdvertencia, texto: traducido.mensaje }));
    this.anuncio.set(esAdvertencia ? 'El asistente no puede responder' : 'Error en la respuesta');
  }
}

/**
 * Las personas que nombró una respuesta: las opciones de una aclaración, el enlace a su ficha, las
 * filas con id de persona y los enlaces del texto. Sin repetidos y hasta lo que admite el servidor.
 */
export function personasDeLaRespuesta(r: RespuestaAsistenteResponse): number[] {
  const ids = new Set<number>();
  const sumar = (id: unknown): void => {
    const n = typeof id === 'string' ? Number(id) : id;
    if (typeof n === 'number' && Number.isSafeInteger(n) && n > 0) {
      ids.add(n);
    }
  };
  r.opciones.forEach((o) => sumar(o.personaId));
  if (r.enlace) {
    sumar(idDePersonaEnRuta(r.enlace));
  }
  for (const fila of r.filas as Record<string, unknown>[]) {
    sumar(fila['persona_id'] ?? fila['personaId']);
  }
  personasEnlazadas(parsearTextoDelAgente(r.texto)).forEach(sumar);
  return [...ids].slice(0, MAX_PERSONAS_POR_TURNO);
}

/** Texto e ícono del botón según la primera parte de la ruta del enlace. */
/**
 * Qué dice y con qué ícono el botón que lleva a la pantalla del enlace. La evolución del paciente
 * (`/historia-clinica/personas/{id}/evolucion`) se nombra aparte: su primer tramo es el de la
 * historia, pero la persona va a ver la evolución.
 */
export function destinoDelEnlace(
  enlace: string,
  delManual: boolean,
): { texto: string; icono: NombreDeIcono } {
  if (delManual) {
    return { texto: 'Ir a esa pantalla', icono: 'operacion' };
  }
  const partes = enlace
    .split(/[?#]/)[0]
    .split('/')
    .filter((parte) => parte !== '');
  if (partes.at(-1) === 'evolucion') {
    return { texto: 'Ver la evolución', icono: 'pacientes' };
  }
  return DESTINOS[partes[0] ?? ''] ?? { texto: 'Abrir la pantalla', icono: 'operacion' };
}

const DESTINOS: Record<string, { texto: string; icono: NombreDeIcono }> = {
  pacientes: { texto: 'Abrir la ficha del paciente', icono: 'pacientes' },
  personas: { texto: 'Abrir la ficha de la persona', icono: 'pacientes' },
  agenda: { texto: 'Abrir la agenda', icono: 'calendario' },
  recepcion: { texto: 'Abrir la recepción', icono: 'calendario' },
  caja: { texto: 'Abrir la caja', icono: 'economia' },
  cobros: { texto: 'Abrir los cobros', icono: 'economia' },
  reportes: { texto: 'Abrir los reportes', icono: 'documento' },
  clases: { texto: 'Abrir las clases', icono: 'actividades' },
  servicios: { texto: 'Abrir los servicios', icono: 'servicios' },
};
