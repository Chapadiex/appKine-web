import { ZONAS_DEL_CUERPO } from './zonas-del-cuerpo';
import {
  CerrarSesionAsistenciaEnum,
  CerrarSesionProximaConductaEnum,
  CerrarSesionToleranciaEnum,
} from '../../../api/generated/model/cerrar-sesion';
import {
  AvisoDeAtencion,
  AvisoDeAtencionCodigoEnum,
  AvisoDeAtencionConceptoEnum,
} from '../../../api/generated/model/aviso-de-atencion';
import { CasoAdministrativoResponse } from '../../../api/generated/model/caso-administrativo-response';
import { EvaluacionPrevia } from '../../../api/generated/model/evaluacion-previa';
import {
  GuardarEvaluacionDolorLateralidadEnum,
  GuardarEvaluacionEvolucionEnum,
  GuardarEvaluacionModoEnum,
} from '../../../api/generated/model/guardar-evaluacion';

/**
 * Textos, opciones y conversiones de la pantalla de atencion (M14, AKINE-06.01 y 06.02).
 *
 * <p>Vive en `features/` y no en `shared/`: sabe que es una evolucion clinica y que es una
 * lateralidad, o sea sabe de dominio.
 */

/** Una opcion de un grupo de eleccion, con su rotulo visible. */
export interface Opcion<T extends string> {
  readonly valor: T;
  readonly etiqueta: string;
}

/**
 * Los cuatro valores de evolucion, en el orden en que se leen.
 *
 * <p><b>`SIN_REFERENCIA` es el de la primera sesion</b> y por eso esta ultimo y rotulado como lo
 * que significa: decir "igual" cuando no hay contra que comparar seria inventar un dato clinico.
 */
export const EVOLUCIONES: readonly Opcion<GuardarEvaluacionEvolucionEnum>[] = [
  { valor: GuardarEvaluacionEvolucionEnum.MEJOR, etiqueta: 'Mejor' },
  { valor: GuardarEvaluacionEvolucionEnum.IGUAL, etiqueta: 'Igual' },
  { valor: GuardarEvaluacionEvolucionEnum.PEOR, etiqueta: 'Peor' },
  { valor: GuardarEvaluacionEvolucionEnum.SIN_REFERENCIA, etiqueta: 'Sin referencia' },
];

/**
 * Las cuatro lateralidades.
 *
 * <p><b>`NO_APLICA` no es lo mismo que dejarlo vacio</b>, y el rotulo lo dice: una zona central no
 * tiene lado. Vacio es "no lo cargue"; `NO_APLICA` es "no corresponde". Fundirlas perderia la
 * unica diferencia que hace consultable el dato.
 */
export const LATERALIDADES: readonly Opcion<GuardarEvaluacionDolorLateralidadEnum>[] = [
  { valor: GuardarEvaluacionDolorLateralidadEnum.IZQUIERDA, etiqueta: 'Izquierda' },
  { valor: GuardarEvaluacionDolorLateralidadEnum.DERECHA, etiqueta: 'Derecha' },
  { valor: GuardarEvaluacionDolorLateralidadEnum.BILATERAL, etiqueta: 'Bilateral' },
  {
    valor: GuardarEvaluacionDolorLateralidadEnum.NO_APLICA,
    etiqueta: 'No aplica (la zona no tiene lado)',
  },
];

/**
 * Zonas corporales sugeridas.
 *
 * <p>Es una <b>sugerencia y no una lista cerrada</b>: el contrato declara `dolorZona` como texto
 * libre, asi que un `select` de valores fijos le impediria al profesional escribir la zona que
 * efectivamente evaluo. Se ofrece como `datalist`, que autocompleta sin bloquear.
 */
export const ZONAS_SUGERIDAS: readonly string[] = ZONAS_DEL_CUERPO;

/** La escala visual analogica completa, 0 a 10. */
export const ESCALA_EVA: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/**
 * Las dos asistencias del cierre (AKINE-06.05).
 *
 * <p><b>`AUSENTE` es un cierre legitimo</b> y el rotulo lo dice sin rodeos: la ausencia tambien es
 * un hecho clinico, y es lo que evita que el turno quede abierto para siempre. Ofrecer solo
 * "presente" obligaria a dejar la atencion sin cerrar o a mentir.
 */
export const ASISTENCIAS: readonly Opcion<CerrarSesionAsistenciaEnum>[] = [
  { valor: CerrarSesionAsistenciaEnum.PRESENTE, etiqueta: 'Vino a la sesión' },
  { valor: CerrarSesionAsistenciaEnum.AUSENTE, etiqueta: 'No vino' },
];

/**
 * Como tolero el paciente lo que se le hizo.
 *
 * <p>Es <b>distinto del resultado</b>, y por eso es un campo aparte: se puede tolerar mal algo que
 * funciona. Fundirlo con la respuesta al tratamiento perderia justamente el dato que hace cambiar
 * la dosificacion de la sesion siguiente.
 */
export const TOLERANCIAS: readonly Opcion<CerrarSesionToleranciaEnum>[] = [
  { valor: CerrarSesionToleranciaEnum.BUENA, etiqueta: 'Buena' },
  { valor: CerrarSesionToleranciaEnum.REGULAR, etiqueta: 'Regular' },
  { valor: CerrarSesionToleranciaEnum.MALA, etiqueta: 'Mala' },
];

/**
 * Que sigue despues de esta sesion.
 *
 * <p>Es lo que convierte una sesion suelta en un tratamiento. Sigue siendo <b>opcional</b>: un
 * profesional que todavia no lo decidio no tiene por que inventarlo para poder cerrar.
 */
export const CONDUCTAS: readonly Opcion<CerrarSesionProximaConductaEnum>[] = [
  { valor: CerrarSesionProximaConductaEnum.CONTINUA, etiqueta: 'Continua el tratamiento' },
  { valor: CerrarSesionProximaConductaEnum.ALTA, etiqueta: 'Alta' },
  { valor: CerrarSesionProximaConductaEnum.DERIVA, etiqueta: 'Deriva' },
  { valor: CerrarSesionProximaConductaEnum.REEVALUA, etiqueta: 'Reevalua' },
];

/** Rotulo visible de un valor de catalogo, o el valor crudo si este cliente no lo conoce. */
export function etiquetaDe<T extends string>(
  catalogo: readonly Opcion<T>[],
  valor: string | undefined,
): string {
  if (valor === undefined || valor === '') {
    return '';
  }
  return catalogo.find((opcion) => opcion.valor === valor)?.etiqueta ?? valor;
}

/**
 * Convierte lo que vino en la sesion a la evolucion que se manda al guardar.
 *
 * <p>Existe porque el contrato genera <b>dos enums distintos</b> para el mismo valor:
 * `EvaluacionBase` es lo que se lee y `GuardarEvaluacion` es lo que se escribe. Validar contra el
 * catalogo en vez de castear evita que un valor que este cliente no conoce —el contrato puede
 * sumar uno sin romper nada— viaje de vuelta al servidor como si lo entendieramos.
 */
export function comoEvolucion(valor: unknown): GuardarEvaluacionEvolucionEnum | null {
  return enCatalogo(valor, EVOLUCIONES);
}

/** Misma conversion, para la lateralidad. */
export function comoLateralidad(valor: unknown): GuardarEvaluacionDolorLateralidadEnum | null {
  return enCatalogo(valor, LATERALIDADES);
}

/** Misma conversion, para el modo de carga. `RAPIDA` es el default de la pantalla. */
export function comoModo(valor: unknown): GuardarEvaluacionModoEnum {
  return valor === GuardarEvaluacionModoEnum.COMPLETA
    ? GuardarEvaluacionModoEnum.COMPLETA
    : GuardarEvaluacionModoEnum.RAPIDA;
}

/**
 * Fecha y hora legibles de un instante UTC.
 *
 * <p>Se formatea con la zona del navegador a proposito y no con la de la sede, a diferencia de la
 * agenda: esta pantalla la mira quien esta atendiendo, en la sede, ahora. Ademas la respuesta de
 * la sesion no trae `timezone`, asi que inventarla seria peor.
 */
/** Rotulo de un caso para elegirlo: numero y, si se sabe, desde cuando esta abierto. */
export function rotuloDeCaso(caso: CasoAdministrativoResponse): string {
  const desde = instanteEnPalabras(caso.abiertoEn);
  return `Caso ${caso.numeroCaso ?? ''}${desde ? `, abierto el ${desde}` : ''}`;
}

export function instanteEnPalabras(instante: string | undefined): string {
  if (instante === undefined || instante === '') {
    return '';
  }
  const fecha = new Date(instante);
  if (Number.isNaN(fecha.getTime())) {
    return '';
  }
  return fechaNumerica(fecha);
}

const FECHA_NUMERICA = new Intl.DateTimeFormat('es-AR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** "26/11/2026 21:37": siempre dd/mm/aaaa y la hora en 24 horas, sin la coma de Intl. */
export function fechaNumerica(fecha: Date): string {
  const partes = Object.fromEntries(
    FECHA_NUMERICA.formatToParts(fecha).map((parte) => [parte.type, parte.value]),
  );
  return `${partes['day']}/${partes['month']}/${partes['year']} ${partes['hour']}:${partes['minute']}`;
}

/**
 * Resumen de la evaluacion anterior, para ponerlo al lado del campo de dolor.
 *
 * <p><b>Es la razon por la que `previa` viaja dentro de la sesion y no en un endpoint aparte.</b>
 * Mostrar "la vez pasada tenia 7" mientras se carga el dolor de hoy es lo que hace que el
 * profesional registre una evolucion real y no la que recuerda.
 *
 * <p>Devuelve cadena vacia cuando no hay previa: la pantalla dice ahi que es la primera sesion,
 * que es una afirmacion clinica distinta de un espacio en blanco.
 */
export function resumenDePrevia(previa: EvaluacionPrevia | undefined): string {
  if (previa === undefined) {
    return '';
  }
  const partes: string[] = [];
  if (previa.dolorEva !== undefined) {
    partes.push(`dolor ${previa.dolorEva}/10`);
  }
  if (previa.evolucion !== undefined && previa.evolucion !== '') {
    partes.push(`evolucion ${previa.evolucion}`);
  }
  const cuando = instanteEnPalabras(previa.iniciadaEn);
  if (cuando !== '') {
    partes.push(`del ${cuando}`);
  }
  return partes.join(' · ');
}

function enCatalogo<T extends string>(valor: unknown, catalogo: readonly Opcion<T>[]): T | null {
  return catalogo.find((opcion) => opcion.valor === valor)?.valor ?? null;
}

/**
 * Las notas libres de la atencion, como el JSON que el contrato pide para el borrador.
 *
 * <p>`GuardarBorrador.contenido` es "como JSON" y la columna es `JSON` en MySQL: mandar el texto
 * crudo hacia que <b>todo</b> guardado de notas fallara con un 409 generico (la base rechazaba el
 * valor y el backend lo informaba como conflicto). Lo destapo el E2E contra el backend real; con
 * `HttpTestingController` nunca podia verse.
 */
export function borradorDeNotas(notas: string): string {
  return JSON.stringify({ notas });
}

/**
 * Las notas que trae un borrador. Tolera lo que pudiera haber quedado de otra forma —un JSON que
 * es un texto, o un valor que no es JSON—: mostrarlo tal cual es preferible a perderlo.
 */
export function notasDelBorrador(borrador: string | undefined | null): string {
  if (borrador === undefined || borrador === null || borrador === '') {
    return '';
  }
  try {
    const leido: unknown = JSON.parse(borrador);
    if (typeof leido === 'string') {
      return leido;
    }
    if (typeof leido === 'object' && leido !== null && 'notas' in leido) {
      const notas = (leido as { notas: unknown }).notas;
      return typeof notas === 'string' ? notas : '';
    }
    return borrador;
  } catch {
    return borrador;
  }
}

/** "24/10/2026": la fecha de apertura del caso, para la tarjeta del paso de caso. */
export function fechaDeCaso(caso: CasoAdministrativoResponse): string {
  return parteDelInstante(caso.abiertoEn, { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** "18:51": la hora de apertura del caso. */
export function horaDeCaso(caso: CasoAdministrativoResponse): string {
  return parteDelInstante(caso.abiertoEn, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

function parteDelInstante(
  instante: string | undefined,
  formato: Intl.DateTimeFormatOptions,
): string {
  const fecha = instante ? new Date(instante) : null;
  if (fecha === null || Number.isNaN(fecha.getTime())) {
    return '';
  }
  return new Intl.DateTimeFormat('es-AR', formato).format(fecha);
}

/**
 * Lo que el profesional lee de un aviso de `iniciarSesion` (contrato 0.240.0). Nunca bloquea: la
 * atencion ya esta abierta.
 *
 * <p>`FALTA_COBRAR_PREPAGO` se arma aca con el concepto y el importe ("Falta cobrar el coseguro de
 * $ 3.500. Avisale a recepción."): quien cobra es la recepcion, no el profesional. Un codigo que
 * este cliente no conoce muestra el `mensaje` del servidor, que viene listo para leer.
 */
export function textoDeAvisoDeAtencion(aviso: AvisoDeAtencion): string {
  if (aviso.codigo !== AvisoDeAtencionCodigoEnum.FALTA_COBRAR_PREPAGO) {
    return aviso.mensaje ?? '';
  }
  const concepto =
    aviso.concepto === AvisoDeAtencionConceptoEnum.COSEGURO
      ? 'el coseguro'
      : aviso.concepto === AvisoDeAtencionConceptoEnum.PARTICULAR
        ? 'la atención particular'
        : 'la atención';
  const importe = importeDeAviso(aviso.importe, aviso.moneda);
  return `Falta cobrar ${concepto}${importe === '' ? '' : ` de ${importe}`}. Avisale a recepción.`;
}

/** "$ 3.500" si es redondo, "$ 3.500,50" si no; vacío si no vino. */
function importeDeAviso(valor: number | undefined, moneda: string | undefined): string {
  if (valor === undefined || !Number.isFinite(valor)) {
    return '';
  }
  const decimales = Number.isInteger(valor) ? 0 : 2;
  try {
    return new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: moneda || 'ARS',
      minimumFractionDigits: decimales,
      maximumFractionDigits: decimales,
    }).format(valor);
  } catch {
    return `${valor.toFixed(decimales)} ${moneda}`;
  }
}
