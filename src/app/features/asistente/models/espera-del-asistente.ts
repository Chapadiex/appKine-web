/**
 * Lo que se muestra mientras el asistente responde. Los pasos los manda el servidor cuando de
 * verdad ocurren ("Buscando a Juan Pérez…", "Revisando la agenda"); las frases de compañía llenan
 * los silencios largos de un mismo paso y no afirman nada que el asistente no esté haciendo.
 */

/** Antes del primer paso del servidor: es lo que pasa desde que se envió la pregunta. */
export const PRIMERA_FRASE = 'Estoy procesando tu consulta';

/** Frases para un paso que tarda. Ninguna promete un tiempo ni nombra un dato. */
export const FRASES_DE_COMPANIA: readonly string[] = [
  'Bien, trabajando en ello',
  'Dame un momento, lo estoy buscando',
  'Juntando la información',
  'Cruzando los registros de la sede',
  'Ordenando lo que voy encontrando',
  'Chequeo que no se me escape nada',
  'Confirmo cada dato antes de mostrártelo',
  'Paso a paso, sin inventar nada',
  'Es una consulta con varios datos: sigo en eso',
  'Revisando con cuidado',
  'Un momento más, quiero que quede bien',
  'Lo estoy armando para que se entienda',
  'Sigo con tu consulta',
  'Todavía trabajando, no me olvidé',
  'Gracias por esperar',
];

/** Cuántos pasos terminados quedan a la vista, además del actual. */
export const PASOS_VISIBLES = 3;
/** Un paso sin cambios por este tiempo suma una frase de compañía. */
export const SILENCIO_MS = 4500;
/** Cada cuánto cambia la frase de compañía. */
export const CADA_FRASE_MS = 3800;
/** Desde cuándo se ofrece cancelar. */
export const CANCELAR_DESDE_MS = 30_000;

export interface VistaDeLaEspera {
  /** Los últimos pasos ya hechos, del más viejo al más nuevo. */
  readonly hechos: readonly string[];
  /** Lo que está haciendo ahora. */
  readonly actual: string;
  /** Cuántos pasos hechos quedaron fuera de la vista. */
  readonly ocultos: number;
}

/** El último paso es el actual; los anteriores, hechos. Sin pasos todavía, la primera frase. */
export function vistaDeLaEspera(pasos: readonly string[]): VistaDeLaEspera {
  if (pasos.length === 0) {
    return { hechos: [], actual: PRIMERA_FRASE, ocultos: 0 };
  }
  const hechos = pasos.slice(0, -1);
  return {
    hechos: hechos.slice(-PASOS_VISIBLES),
    actual: pasos[pasos.length - 1],
    ocultos: Math.max(0, hechos.length - PASOS_VISIBLES),
  };
}

/** La frase de compañía número `n` de esta espera: recorre todas antes de repetir. */
export function fraseDeCompania(n: number): string {
  return FRASES_DE_COMPANIA[n % FRASES_DE_COMPANIA.length];
}

/** Un id para seguir la consulta. `randomUUID` sólo existe en contextos seguros (https o localhost). */
export function nuevoIdDeConsulta(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === 'function') {
    return c.randomUUID();
  }
  const bytes = new Uint8Array(16);
  c.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
