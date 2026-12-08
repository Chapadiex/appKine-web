import { AkineHttpError } from '../../../core/interceptors/error.interceptor';
import { TurnoAfectadoPorDisponibilidadResponse } from '../../../api/generated/model/turno-afectado-por-disponibilidad-response';
import { ProblemDetailConflictoTipoEnum } from '../../../api/generated/model/problem-detail';
import {
  ConflictoDelProblema,
  conflictoDelProblema,
  conflictoEnOtraSede as enOtraSede,
  describirConflicto,
} from '../../../core/models/conflicto-de-agenda';

/**
 * Motivo por el que fallo una operacion de agenda o de reserva (M12, AKINE-05.01 y 05.02).
 *
 * <p>Se ramifica por `problemType` y <b>nunca</b> por el texto de `detail`, igual que en el resto
 * de las features: `detail` es prosa y cambia cuando alguien corrige una redaccion.
 *
 * <h2>Los cuatro conflictos de la reserva son cuatro pantallas distintas</h2>
 *
 * <p>Es la razon por la que este archivo existe y lo que el backend publico a proposito como
 * cuatro tipos y no como un `conflict` generico. Cada uno lleva a una accion distinta, y meterlos
 * en una bolsa comun le devuelve al usuario un "no se pudo" sin salida:
 *
 * <ul>
 *   <li><b>`slot-no-disponible`</b>: el hueco dejo de existir entre que se dibujo la grilla y se
 *       apreto confirmar. La accion es <b>recargar la agenda</b>. Viaja con `motivo`, que dice
 *       cual de todas las cosas cambio.</li>
 *   <li><b>`slot-completo`</b>: el horario sigue existiendo, lo que se acabo es el cupo. La accion
 *       es <b>ofrecer el turno siguiente</b>, no recargar: recargar mostraria el mismo horario
 *       lleno. Viaja con `cupoTotal`.</li>
 *   <li><b>`recurso-ocupado`</b>: el profesional o el box ya tienen otro turno que se cruza. La
 *       accion es <b>elegir otro horario o profesional</b>. Viaja con `recurso`, que dice cual de
 *       los dos.</li>
 *   <li><b>`persona-sin-perfil-paciente`</b>: la reserva es valida, lo que falta es el perfil
 *       clinico. La accion es <b>activar el perfil</b> desde el padron. No es un error de agenda
 *       y por eso no se resuelve en la agenda.</li>
 * </ul>
 *
 * <p>Y el quinto, que no es del usuario: <b>`idempotency-key-conflict`</b> significa que la misma
 * clave se mando con otro pedido. Es un bug del cliente —la clave tiene que ser una por intento y
 * estable entre reintentos de ese intento— y el unico remedio honesto es empezar el intento de
 * nuevo con una clave nueva.
 *
 * <h2>Y los dos del ciclo de vida (AKINE-05.03)</h2>
 *
 * <ul>
 *   <li><b>`turno-transicion-no-permitida`</b>: el turno ya cerro su ciclo, o su ventana temporal
 *       no admite la operacion. Viaja con `motivo`, que es lo que separa "ya esta cancelado" de
 *       "ya empezo". La accion es <b>releer el turno</b>.</li>
 *   <li><b>`turno-con-atencion`</b>: hay una Sesion registrada sobre ese turno. La accion es
 *       <b>ir a la atencion</b>, no reintentar: no hay nada que refrescar.</li>
 * </ul>
 *
 * <p><b>La version vieja llega como `concurrent-modification` (DP-21)</b>: desde el contrato
 * 0.80.0 el handler global del backend mapea asi el `OptimisticLockingFailureException` de las
 * transiciones que llevan `expectedVersion`, y `conflict` queda solo para conflictos de negocio.
 * Esta pantalla no le da causa propia a ninguno de los dos: cualquier 409 sin tipo propio cae en
 * la causa `conflicto`, con el `detail` del servidor, y manda a recargar la agenda —que es lo
 * correcto para los dos—.
 */
export type CausaAgenda =
  /** 400 `ventana-demasiado-amplia`. Ver `maxDays`: la pantalla recorta sola y reintenta. */
  | 'ventana-demasiado-amplia'
  /** 409 plan-limit-exceeded (MAX_PACIENTES) al activar el perfil de paciente desde la agenda. */
  | 'tope-de-pacientes'
  /** 409 plan-limit-exceeded con otro tope del plan (o sin `limitCode`). */
  | 'tope-del-plan'
  /** 400 validation-error. El backend nombra el campo. */
  | 'validacion'
  /** 403 missing-tenant-context: hay sesion, pero no hay sede elegida. NUNCA cerrar sesion. */
  | 'sin-contexto'
  /** 403 forbidden: falta `turno:read` para mirar la agenda o `turno:manage` para reservar. */
  | 'sin-permiso'
  /** 404: la sede, la oferta, la persona o el turno no existen, o son de otro tenant. */
  | 'no-encontrado'
  /** 409 `oferta-inactiva` / `oferta-no-agendable`: la oferta no se puede agendar en esa ventana. */
  | 'oferta-no-agendable'
  /** 409 `slot-no-disponible`: recargar la agenda. Ver `motivo`. */
  | 'slot-no-disponible'
  /** 409 `slot-completo`: ofrecer el turno siguiente. Ver `cupoTotal`. */
  | 'slot-completo'
  /** 409 `recurso-ocupado`: elegir otro horario o profesional. Ver `recurso`. */
  | 'recurso-ocupado'
  /** 409 `persona-sin-perfil-paciente`: activar el perfil desde el padron. */
  | 'persona-sin-perfil-paciente'
  /** 409 `idempotency-key-conflict`: la clave se reuso con otro pedido. Bug del cliente. */
  | 'clave-reusada'
  /**
   * 409 `turno-transicion-no-permitida`: el ciclo del turno no admite esa operacion (AKINE-05.03).
   *
   * <p>Un solo tipo para dos familias —"ya esta cancelado" y "ya empezo"—, con el detalle en
   * `motivo`. El backend lo publico asi a proposito: para la pantalla el desenlace es el mismo,
   * releer el turno y explicar por que no se puede.
   */
  | 'turno-transicion-no-permitida'
  /**
   * 409 `turno-con-atencion`: el turno tiene una Sesion registrada (AKINE-05.03, DP-05).
   *
   * <p><b>Tipo propio y no el de transicion</b>, porque lleva a otra parte: no hay nada que
   * refrescar, hay una atencion que resolver. Ninguna transicion administrativa puede borrar la
   * prueba de que la atencion ocurrio.
   */
  | 'turno-con-atencion'
  /** 409 `turno-con-atencion-cerrada`: la practica ya no se cambia; se corrige anulando la deuda. */
  | 'turno-con-atencion-cerrada'
  /**
   * 409 `recepcion-transicion-no-permitida`: el estado de la RECEPCION no admite esa transicion
   * (AKINE E-4, DP-16). Viaja con `motivo`. Distinto del de turno: lo que quedo viejo es la
   * recepcion, no la reserva.
   */
  | 'recepcion-transicion-no-permitida'
  /** 409 subscription-suspended: lo emite el filtro, antes del controller. */
  | 'plan-sin-sesiones'
  | 'contexto-clinico-invalido'
  | 'espacio-no-elegible'
  | 'lista-de-espera-cerrada'
  | 'bloqueo-con-turnos-afectados'
  | 'suscripcion-suspendida'
  /** Cualquier otro 409. Gana el `detail` del backend. */
  | 'conflicto'
  /** 429: hay que esperar. Ver `segundosDeEspera`. */
  | 'limite'
  /** El request nunca llego: sin red, CORS o servidor caido. */
  | 'red'
  | 'otro';

/**
 * Que puede hacer el usuario a continuacion.
 *
 * <p>Es lo que separa este traductor de los de las otras features: aca el tipo de error no solo
 * elige un texto, elige <b>un boton</b>. La pantalla ramifica por esto y no por la causa, asi que
 * dos causas que se resuelven igual comparten accion sin repetir la rama.
 */
export type AccionSugerida =
  /** Volver a pedir la agenda: lo que se ve en pantalla quedo viejo. */
  | 'recargar-agenda'
  /**
   * Volver a pedir la lista del dia de la recepcion (AKINE-05.04).
   *
   * <p>Tercera variante de "recarga" y no un lujo: son <b>tres lecturas distintas</b>. La agenda
   * son los huecos de una oferta, el turno es una fila con su version, y el dia es la lista de la
   * recepcion. Reusar `recargar-agenda` aca haria que el boton dijera "releer la agenda" en una
   * pantalla que no muestra ninguna.
   */
  | 'recargar-dia'
  /** Ofrecer el siguiente slot del mismo dia: el horario existe, lo que falta es cupo. */
  | 'ofrecer-siguiente'
  /** Volver al buscador a elegir otro horario o profesional. */
  | 'elegir-otro'
  /** Ir al padron a activar el perfil de paciente. */
  | 'activar-perfil'
  /**
   * Volver a leer el historial del turno: lo que la pantalla muestra quedo viejo.
   *
   * <p>Distinta de `recargar-agenda` porque recarga <b>otra cosa</b>. La agenda son los huecos de
   * una oferta; el turno es una fila con su propia version, y es la version la que quedo vieja.
   */
  | 'recargar-turno'
  /**
   * Ir a la atencion clinica de ese turno. La transicion administrativa no se destraba sola.
   *
   * <p>Es la unica accion honesta ante `turno-con-atencion`: la Sesion existe y hay que resolverla
   * ahi. Reintentar la cancelacion mil veces devuelve el mismo 409.
   */
  | 'resolver-atencion'
  /** Reintentar el mismo pedido con una clave de idempotencia nueva. */
  | 'reintentar-con-clave-nueva'
  /** Elegir contexto de trabajo. */
  | 'elegir-contexto'
  /** Nada que la pantalla pueda ofrecer: solo mostrar el mensaje. */
  | 'ninguna';

/** Error ya traducido a algo mostrable, con la accion que lo resuelve. */
export interface ErrorAgenda {
  readonly mensaje: string;
  readonly causa: CausaAgenda;
  readonly accion: AccionSugerida;
  /** Segundos a esperar antes de reintentar. 0 fuera de `limite`. */
  readonly segundosDeEspera: number;
  /** Ancho maximo de ventana que acepta el backend. 0 fuera de `ventana-demasiado-amplia`. */
  readonly maxDias: number;
  /** Cupo total del slot lleno. 0 fuera de `slot-completo`. */
  readonly cupoTotal: number;
  /** `'profesional'` o `'espacio'`. Vacio fuera de `recurso-ocupado`. */
  readonly recurso: string;
  /** Que cambio desde que se dibujo la grilla. Vacio fuera de `slot-no-disponible`. */
  readonly motivo: string;
  /** Con que choca un `recurso-ocupado`, si es un turno. */
  readonly turnoEnConflictoId: number;
  readonly conflictoInicio: string;
  readonly conflictoFin: string;
  /**
   * Con que choca un `recurso-ocupado` del profesional: `TURNO` o `CLASE` (contrato 0.156.0). Vacio
   * si el backend no lo dijo. Una clase no admite sobreturno: el backend responde 409 igual.
   */
  readonly conflictoTipo: string;
  /** Clase con la que choca, si es una clase. 0 si no. */
  readonly claseEnConflictoId: number;
  /** Sede del turno o la clase con que choca: puede ser otra de la organizacion. 0 si no vino. */
  readonly conflictoConsultorioId: number;
  /**
   * Todas las extensiones de conflicto (0.158.0): causa, sede por nombre, si es la misma, franja e
   * instructor. Vacio si el error no las trae.
   */
  readonly conflicto: ConflictoDelProblema;
  /** El `detail` del servidor, que redacta causa, sede y franja. Respaldo de la descripcion. */
  readonly detalleDelServidor: string;
  /** Sesiones que le quedan al plan, en `plan-sin-sesiones`. */
  readonly pendientes: number;
  /** Turnos que deja afuera un bloqueo, en `bloqueo-con-turnos-afectados`. */
  readonly turnosAfectados: number;
}

const MENSAJE_GENERICO = 'No pudimos completar la operación. Volvé a intentar en un momento.';
const MENSAJE_DE_RED = 'No se pudo contactar al servidor. Revisa tu conexion y volvé a intentar.';
const MENSAJE_LIMITE_SIN_PLAZO =
  'Demasiados intentos. Espera un momento antes de volver a intentar.';

const MENSAJE_SIN_CONTEXTO =
  'Para ver la agenda hay que saber en que centro estas. Eligi una organización y un consultorio, ' +
  'y volvé a entrar. Tu sesión sigue abierta.';

const MENSAJE_SIN_PERMISO =
  'No tenés permiso para consultar o reservar turnos en esta sede. Pediselo a quien administra el ' +
  'centro.';

const MENSAJE_NO_ENCONTRADO =
  'Eso ya no existe, o no es de esta sede. Volvé al buscador y elegí una actividad del listado ' +
  'actual.';

const MENSAJE_OFERTA_NO_AGENDABLE =
  'Esta actividad no se puede agendar: esta dada de baja, o su vigencia no toca las fechas que ' +
  'pediste. Elegí otra actividad, u otro rango de fechas.';

const MENSAJE_SLOT_NO_DISPONIBLE =
  'Ese horario dejo de estar disponible mientras lo mirabas. No reservamos nada. Recarga la ' +
  'agenda para ver los horarios que quedan.';

const MENSAJE_SLOT_COMPLETO =
  'Ese horario se lleno mientras lo mirabas. El horario sigue existiendo, lo que se agoto es el ' +
  'cupo: probá con el turno siguiente.';

const MENSAJE_BOX_OCUPADO =
  'Ese box ya tiene otro turno que se cruza con este intervalo. Elegí otro horario u otro box.';

const MENSAJE_RECURSO_OCUPADO =
  'Ya hay otro turno que se cruza con este intervalo. Elegí otro horario, o el mismo horario con ' +
  'otro profesional.';

/**
 * El profesional da una clase en ese horario (contrato 0.156.0); la sede la nombra la linea del
 * conflicto. Una clase no se pisa con un sobreturno: la salida es otro horario u otro profesional.
 */
const MENSAJE_CLASE_OCUPA =
  'El profesional tiene una clase que se cruza con este horario. Una clase no admite sobreturno: ' +
  'elegí otro horario u otro profesional.';

/**
 * El horario choca con un cierre o con la disponibilidad de la persona (0.158.0): no es que "se fue
 * mientras lo mirabas". Se ramifica por `conflictoTipo`, nunca por el texto.
 */
const MENSAJE_POR_CAUSA: Readonly<Record<string, string>> = {
  BLOQUEO:
    'El profesional tiene la agenda bloqueada en ese horario. No reservamos nada: elegí otro ' +
    'horario u otro profesional.',
  AUSENCIA:
    'El profesional tiene una ausencia registrada en ese horario. No reservamos nada: elegí otro ' +
    'horario u otro profesional.',
  CIERRE_DE_SEDE:
    'La sede está cerrada en ese horario. No reservamos nada: elegí otro horario u otra sede.',
  DISPONIBILIDAD:
    'El profesional ya ofrece ese horario en otra agenda y no puede atender en dos lugares a la ' +
    'vez. No reservamos nada: elegí otro horario u otro profesional.',
};

const MENSAJE_SIN_PERFIL_PACIENTE =
  'Esa persona todavía no tiene perfil de paciente, así que no se le puede reservar una atención. ' +
  'Activaselo desde el padron y volvé: no hay que volver a cargar ningún dato.';

/**
 * La clave de idempotencia se reuso con otro contenido.
 *
 * <p>Se lo dice al usuario sin culparlo y sin jerga inutil: no hizo nada mal y no hay nada que
 * corregir en el formulario. Lo unico que resuelve es empezar el intento con una clave nueva.
 */
const MENSAJE_CLAVE_REUSADA =
  'Hubo un problema tecnico con este intento de reserva: la clave que lo identifica ya se habia ' +
  'usado para otro pedido distinto. No se reservo nada y no es un error tuyo. Volvé a intentarlo: ' +
  'arrancamos el intento de cero.';

const MENSAJE_TOPE_DE_PACIENTES =
  'Tu plan no permite más pacientes activos. Para sumar más necesitás cambiar a un plan mayor.';

const MENSAJE_TOPE_DEL_PLAN =
  'Llegaste a un tope de tu plan. Para seguir necesitás cambiar a un plan mayor.';

const MENSAJE_SUSCRIPCION_SUSPENDIDA =
  'La suscripción de la organización esta suspendida, así que no se pueden reservar turnos. Se ' +
  'resuelve desde la pantalla de suscripción.';

/**
 * El ciclo del turno no admite la operacion.
 *
 * <p>El texto del backend viaja en `motivo` —"ya esta cancelado", "ya empezo y no se puede
 * mover"— y la pantalla lo muestra debajo. Sin el, este mensaje seria un "no se puede" sin decir
 * por que, que es exactamente lo que el tipo propio existe para evitar.
 */
const MENSAJE_TRANSICION_NO_PERMITIDA =
  'Este turno no admite esa operación en su estado actual: puede que otra persona lo haya ' +
  'cambiado, o que ya haya pasado su hora.';

/**
 * El turno tiene una Sesion registrada.
 *
 * <p>Es el mensaje que la etapa pidio explicitamente que no fuera un "error inesperado": el
 * operador tiene que entender que <b>hay una atencion clinica</b> y que el turno no se toca hasta
 * resolverla. DP-05 mantiene las dos maquinas de estado separadas y ninguna operacion
 * administrativa puede borrar la prueba de que la atencion ocurrio.
 */
const MENSAJE_TURNO_CON_ATENCION =
  'Este turno ya tiene una atención clínica registrada, así que no se puede cancelar, reprogramar ' +
  'ni marcar como ausente: eso borraria la prueba de que la atención ocurrio. Si la atención se ' +
  'abrio por error, resolvela desde la pantalla de atención clínica.';

/** Cambiar la practica con la atencion cerrada (0.222.0): la deuda ya se devengo. */
const MENSAJE_ATENCION_CERRADA = 'La atención ya se cerró: anulá la deuda para corregirla.';

const MENSAJE_CONFLICTO =
  'El servidor rechazo la operación por un conflicto con lo que ya hay guardado. Recarga la ' +
  'agenda para ver el estado actual.';

/** Traduce cualquier error de las dos pantallas de agenda. */
export function traducirErrorAgenda(error: unknown): ErrorAgenda {
  if (!(error instanceof AkineHttpError)) {
    return base(MENSAJE_GENERICO, 'otro', 'ninguna');
  }

  if (error.esDeRed) {
    return base(MENSAJE_DE_RED, 'red', 'ninguna');
  }

  if (error.esRateLimited) {
    const segundos = segundosDeEspera(error);
    return {
      ...base(
        segundos > 0
          ? `Demasiados intentos. Espera ${segundos} segundos y volvé a intentar.`
          : MENSAJE_LIMITE_SIN_PLAZO,
        'limite',
        'ninguna',
      ),
      segundosDeEspera: segundos,
    };
  }

  switch (error.problemType) {
    case 'missing-tenant-context':
      return base(MENSAJE_SIN_CONTEXTO, 'sin-contexto', 'elegir-contexto');
    case 'plan-limit-exceeded':
      // Sólo MAX_PACIENTES es "más pacientes activos"; otro tope lleva el texto general.
      return error.extension('limitCode') === 'MAX_PACIENTES'
        ? base(MENSAJE_TOPE_DE_PACIENTES, 'tope-de-pacientes', 'ninguna')
        : base(MENSAJE_TOPE_DEL_PLAN, 'tope-del-plan', 'ninguna');
    case 'subscription-suspended':
      return base(MENSAJE_SUSCRIPCION_SUSPENDIDA, 'suscripcion-suspendida', 'ninguna');
    case 'ventana-demasiado-amplia':
      return {
        ...base(mensajeDeVentana(error), 'ventana-demasiado-amplia', 'recargar-agenda'),
        maxDias: error.numeroDeExtension('maxDays') ?? 0,
      };
    case 'slot-no-disponible': {
      const conflicto = conflictoDelProblema(error);
      return {
        ...base(
          MENSAJE_POR_CAUSA[conflicto.conflictoTipo ?? ''] ?? MENSAJE_SLOT_NO_DISPONIBLE,
          'slot-no-disponible',
          'recargar-agenda',
        ),
        ...datosDelConflicto(error, conflicto),
        motivo: textoDeExtension(error, 'motivo'),
      };
    }
    case 'slot-completo':
      return {
        ...base(MENSAJE_SLOT_COMPLETO, 'slot-completo', 'ofrecer-siguiente'),
        cupoTotal: error.numeroDeExtension('cupoTotal') ?? 0,
      };
    case 'sobreturno-tope-alcanzado': {
      // Politica de agenda de la sede (0.201.0). El horario existe y esta lleno tambien de sobreturnos:
      // para la pantalla es el mismo desenlace que un horario sin cupo, elegir otro.
      const tope = error.numeroDeExtension('tope') ?? 0;
      return base(
        tope === 0
          ? 'Esta sede no admite sobreturnos. Elegí otro horario u otro profesional.'
          : `Ese horario ya tiene los ${tope} sobreturnos que la sede admite. Elegí otro horario u otro profesional.`,
        'slot-completo',
        'elegir-otro',
      );
    }
    case 'recurso-ocupado': {
      const recurso = textoDeExtension(error, 'recurso');
      const conflicto = conflictoDelProblema(error);
      const mensaje =
        recurso === 'espacio'
          ? MENSAJE_BOX_OCUPADO
          : conflicto.conflictoTipo === 'CLASE'
            ? MENSAJE_CLASE_OCUPA
            : (MENSAJE_POR_CAUSA[conflicto.conflictoTipo ?? ''] ?? MENSAJE_RECURSO_OCUPADO);
      return {
        ...base(mensaje, 'recurso-ocupado', 'elegir-otro'),
        ...datosDelConflicto(error, conflicto),
        recurso,
      };
    }
    case 'plan-sin-sesiones':
      return {
        ...base(
          error.detalle ?? 'El plan no tiene sesiones disponibles.',
          'plan-sin-sesiones',
          'ninguna',
        ),
        pendientes: error.numeroDeExtension('pendientes') ?? 0,
      };
    case 'contexto-clinico-invalido':
      return base(
        error.detalle ?? 'El caso o el plan no sirven para este turno.',
        'contexto-clinico-invalido',
        'ninguna',
      );
    case 'espacio-no-elegible':
      return base(
        'Ese box no se puede usar para esta práctica en ese horario. Elegí otro o dejá que se asigne solo.',
        'espacio-no-elegible',
        'elegir-otro',
      );
    case 'lista-de-espera-cerrada':
      return base(
        'Esta persona ya no está en la lista de espera: alguien más la resolvió.',
        'lista-de-espera-cerrada',
        'recargar-agenda',
      );
    case 'bloqueo-con-turnos-afectados':
      return {
        ...base(
          error.detalle ?? 'Este bloqueo afecta turnos.',
          'bloqueo-con-turnos-afectados',
          'ninguna',
        ),
        turnosAfectados: error.numeroDeExtension('turnosAfectados') ?? 0,
      };
    case 'persona-sin-perfil-paciente':
      return base(MENSAJE_SIN_PERFIL_PACIENTE, 'persona-sin-perfil-paciente', 'activar-perfil');
    case 'idempotency-key-conflict':
      return base(MENSAJE_CLAVE_REUSADA, 'clave-reusada', 'reintentar-con-clave-nueva');
    case 'turno-transicion-no-permitida':
      return {
        ...base(MENSAJE_TRANSICION_NO_PERMITIDA, 'turno-transicion-no-permitida', 'recargar-turno'),
        motivo: textoDeExtension(error, 'motivo'),
      };
    case 'recepcion-transicion-no-permitida':
      return {
        ...base(
          MENSAJE_RECEPCION_NO_PERMITIDA,
          'recepcion-transicion-no-permitida',
          'recargar-dia',
        ),
        motivo: textoDeExtension(error, 'motivo'),
      };
    case 'turno-con-atencion-cerrada':
      return base(MENSAJE_ATENCION_CERRADA, 'turno-con-atencion-cerrada', 'ninguna');
    case 'turno-con-atencion':
      return base(MENSAJE_TURNO_CON_ATENCION, 'turno-con-atencion', 'resolver-atencion');
    case 'oferta-inactiva':
    // Las dos dicen lo mismo para quien mira la agenda: esta oferta no se puede agendar.
    // falls through
    case 'oferta-no-agendable':
      return base(MENSAJE_OFERTA_NO_AGENDABLE, 'oferta-no-agendable', 'ninguna');
    case 'consultorio-sin-agenda':
      // La sede existe pero no esta habilitada para turnos (05/11/2026): lo cambia quien
      // administra la sede, no quien reserva.
      return base(
        'Esta sede todavía no está habilitada para agenda y turnos. Un administrador puede habilitarla desde Configuración › Sedes.',
        'conflicto',
        'ninguna',
      );
    default:
      break;
  }

  if (error.status === 403) {
    return base(MENSAJE_SIN_PERMISO, 'sin-permiso', 'ninguna');
  }

  if (error.status === 404) {
    // Inexistente y de otro tenant responden igual a proposito: distinguirlos permitiria
    // enumerar sedes ajenas probando ids.
    return base(MENSAJE_NO_ENCONTRADO, 'no-encontrado', 'recargar-agenda');
  }

  if (error.status === 409) {
    return base(conDetalle(error, MENSAJE_CONFLICTO), 'conflicto', 'recargar-agenda');
  }

  if (error.status === 400) {
    return base(conDetalle(error, MENSAJE_GENERICO), 'validacion', 'ninguna');
  }

  return base(conDetalle(error, MENSAJE_GENERICO), 'otro', 'ninguna');
}

/**
 * El turno ya no admite una llegada: esta cancelado o marcado ausente (AKINE E-4).
 *
 * <p>Con DP-16 este tipo solo lo devuelve el check-in: las demas transiciones del mostrador son de
 * la recepcion y tienen su propio tipo. El detalle del servidor viaja en `motivo`.
 */
const MENSAJE_LLEGADA_NO_APLICABLE =
  'Ese turno ya no admite registrar una llegada: puede que otra persona lo haya cancelado o ' +
  'marcado ausente desde otro puesto. Actualizamos la fila con lo que dice el servidor.';

/**
 * La recepcion no admite esa transicion en su estado actual (AKINE E-4, DP-16).
 *
 * <p>El caso tipico es el que la etapa 05.04 ya conocia con otro nombre: <b>anular no es
 * idempotente</b>. Registrar la llegada dos veces no es problema, pero anular lo ya anulado, o
 * llamar a alguien que otro puesto ya llamo, responde 409. El texto explica la asimetria en vez de
 * disculparse, y la fila se relee sola.
 */
const MENSAJE_RECEPCION_NO_PERMITIDA =
  'La recepción de ese turno ya no esta en el estado que esa acción necesita. Registrar la ' +
  'llegada dos veces no es un problema —es idempotente—, pero anular, llamar o pasar a espera ' +
  'si: puede que otra persona ya lo haya hecho desde otro puesto. Actualizamos la fila con lo ' +
  'que dice el servidor.';

/**
 * Traduce los errores de la <b>recepcion del dia</b> (M13, AKINE-05.04).
 *
 * <p>Delega en {@link traducirErrorAgenda}, que ya cubre los `problemType` que estas cuatro
 * operaciones pueden devolver, y corrige las <b>dos cosas que en esta pantalla estarian mal</b>:
 *
 * <ol>
 *   <li><b>El texto de `turno-transicion-no-permitida`.</b> El de la agenda manda a "releer el
 *       historial", que en la recepcion no se ve. Aca el caso concreto es el check-in, y el
 *       mensaje lo nombra.</li>
 *   <li><b>La accion.</b> Todo lo que alla resolvia recargando la agenda o el turno, aca se
 *       resuelve recargando <b>el dia</b>, que es lo unico que esta pantalla sabe pedir. Un boton
 *       que ofrezca recargar algo que no esta en pantalla es peor que no ofrecer nada.</li>
 * </ol>
 *
 * <p>Todo lo demas —red, 429, sin contexto, sin permiso, 404, suscripcion suspendida— pasa tal
 * cual: no cambia de significado por estar en otra pantalla, y duplicar esos textos garantizaria
 * que un dia digan cosas distintas.
 */
export function traducirErrorRecepcion(error: unknown): ErrorAgenda {
  const traducido = traducirErrorAgenda(error);

  if (traducido.causa === 'turno-transicion-no-permitida') {
    return { ...traducido, mensaje: MENSAJE_LLEGADA_NO_APLICABLE, accion: 'recargar-dia' };
  }

  // Los dos que llegan aca con `recargar-agenda`: el 404 —el turno se borro, o la sede es de otro
  // tenant— y cualquier 409 sin tipo propio, que incluye el `concurrent-modification` de la
  // version vieja (DP-21) y el `conflict` de negocio.
  if (traducido.accion === 'recargar-agenda') {
    return { ...traducido, accion: 'recargar-dia' };
  }

  return traducido;
}

/**
 * Ventana recortada al maximo que el backend acepta.
 *
 * <p>Devuelve el nuevo `hasta` <b>exclusivo</b>: `desde` + `maxDias`. Es lo que convierte el 400
 * en una accion en vez de un cartel — la pantalla reintenta sola con la ventana que si entra.
 *
 * <p>Con `maxDias` en cero o negativo devuelve `null`: sin el numero no hay nada que recortar y
 * inventar un ancho seria adivinar la regla del servidor.
 */
export function recortarVentana(desde: string, maxDias: number): string | null {
  if (!Number.isFinite(maxDias) || maxDias <= 0) {
    return null;
  }
  const inicio = new Date(`${desde}T00:00:00Z`);
  if (Number.isNaN(inicio.getTime())) {
    return null;
  }
  inicio.setUTCDate(inicio.getUTCDate() + Math.floor(maxDias));
  return inicio.toISOString().slice(0, 10);
}

function mensajeDeVentana(error: AkineHttpError): string {
  const maximo = error.numeroDeExtension('maxDays');
  return maximo === null
    ? 'El rango de fechas es demasiado amplio. Pedi menos días.'
    : `El rango de fechas era demasiado amplio: la agenda se consulta de a ${maximo} días como ` +
        'máximo. Lo recortamos y volvimos a pedirla.';
}

function base(mensaje: string, causa: CausaAgenda, accion: AccionSugerida): ErrorAgenda {
  return {
    mensaje,
    causa,
    accion,
    segundosDeEspera: 0,
    maxDias: 0,
    cupoTotal: 0,
    recurso: '',
    motivo: '',
    turnoEnConflictoId: 0,
    conflictoInicio: '',
    conflictoFin: '',
    conflictoTipo: '',
    claseEnConflictoId: 0,
    conflictoConsultorioId: 0,
    conflicto: {},
    detalleDelServidor: '',
    pendientes: 0,
    turnosAfectados: 0,
  };
}

/** Las extensiones de conflicto de un 409 de reserva, planas y juntas. */
function datosDelConflicto(
  error: AkineHttpError,
  conflicto: ConflictoDelProblema,
): Partial<ErrorAgenda> {
  return {
    turnoEnConflictoId: error.numeroDeExtension('turnoEnConflictoId') ?? 0,
    conflictoInicio: conflicto.conflictoInicio ?? '',
    conflictoFin: conflicto.conflictoFin ?? '',
    conflictoTipo: conflicto.conflictoTipo ?? '',
    claseEnConflictoId: error.numeroDeExtension('claseEnConflictoId') ?? 0,
    conflictoConsultorioId: conflicto.conflictoConsultorioId ?? 0,
    conflicto,
    detalleDelServidor: error.problem === null ? '' : (error.detalle ?? ''),
  };
}

/**
 * Extension de texto, o cadena vacia.
 *
 * <p>`extension()` devuelve `unknown` a proposito: el contrato no tipa estas claves. Validar en
 * vez de confiar evita que un `motivo` numerico termine impreso como `[object Object]`.
 */
function textoDeExtension(error: AkineHttpError, clave: string): string {
  const valor = error.extension(clave);
  return typeof valor === 'string' ? valor : '';
}

/** El mensaje del backend, o el de respaldo si el cuerpo no traia `ProblemDetail`. */
function conDetalle(error: AkineHttpError, respaldo: string): string {
  return error.problem === null ? respaldo : error.mensaje;
}

/** Espera declarada en `Retry-After`, o `0`. Sin header no se inventa un numero. */
function segundosDeEspera(error: AkineHttpError): number {
  const segundos = error.reintentarEnSegundos;
  if (segundos === null || !Number.isFinite(segundos) || segundos <= 0) {
    return 0;
  }
  return Math.ceil(segundos);
}

/**
 * La lista de turnos que trae el 409 `bloqueo-con-turnos-afectados` desde el contrato 0.154.0 (la
 * misma forma que el impacto previo), o vacia si no vino. Se verifica la forma: la extension no esta
 * tipada en el contrato.
 */
export function turnosDelRechazo(
  error: unknown,
): readonly TurnoAfectadoPorDisponibilidadResponse[] {
  if (!(error instanceof AkineHttpError)) {
    return [];
  }
  const turnos = error.extension('turnos');
  return Array.isArray(turnos)
    ? turnos.filter(
        (t): t is TurnoAfectadoPorDisponibilidadResponse => typeof t === 'object' && t !== null,
      )
    : [];
}

/**
 * Con que choca un 409 de reserva, en una linea: "Clase en la sede Norte, 10:00 a 11:00" o "Agenda
 * bloqueada en la sede Centro, 09:00 a 12:00" (0.158.0). Nombra la sede que manda el backend, o la
 * de los contextos de la cuenta; si no puede nombrarla, devuelve el `detail` del servidor, que la
 * redacta. Vacio si el error no trae conflicto. Nunca lleva datos de paciente.
 */
export function detalleDelConflicto(
  error: ErrorAgenda,
  consultorioActual: number | null,
  nombreDeSede: (consultorioId: number) => string,
  hora: (instante: string) => string,
): string {
  if (error.conflicto.conflictoTipo === undefined && error.conflictoInicio === '') {
    return '';
  }
  // Antes de 0.158.0 un intervalo sin tipo era siempre un turno.
  const conflicto: ConflictoDelProblema = {
    ...error.conflicto,
    conflictoTipo: error.conflicto.conflictoTipo ?? ProblemDetailConflictoTipoEnum.TURNO,
  };
  return (
    describirConflicto(conflicto, { hora, consultorioActual, nombreDeSede }) ||
    error.detalleDelServidor
  );
}

/** `true` si el choque es con algo de otra sede: su detalle no se puede leer desde esta. */
export function conflictoEnOtraSede(error: ErrorAgenda, consultorioActual: number | null): boolean {
  return enOtraSede(error.conflicto, consultorioActual);
}

/** Nombre de una sede entre los contextos de la cuenta (vive en `core/`: lo usan otras features). */
export { nombreDeSede } from '../../../core/models/conflicto-de-agenda';
