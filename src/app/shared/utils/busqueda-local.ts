/**
 * Busqueda local de las tablas y listados cuya lista llega completa del servidor.
 *
 * <p>Un solo criterio para todas: el texto buscado se compara contra **todo lo que la fila muestra**
 * (nombre, documento, fechas, estados en espanol...), sin distinguir mayusculas ni acentos, y
 * varias palabras son un Y (cada palabra tiene que aparecer en algun dato de la fila, en cualquier
 * orden). Los listados que busca el servidor (`q`) no pasan por aca: ver `textoDeBusqueda`.
 */

/** Minusculas, sin acentos ni diacriticos y con los espacios colapsados. */
export function normalizarParaBuscar(valor: unknown): string {
  if (valor === null || valor === undefined) return '';
  return String(valor)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('es')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Un dato de la fila: lo que la tabla muestra (o `null` si la celda va vacia). */
export type DatoDeBusqueda = string | number | null | undefined;

/**
 * Las palabras de la busqueda ya normalizadas; lista vacia si no hay texto (no filtra).
 */
export function palabrasDeBusqueda(texto: string | null | undefined): readonly string[] {
  const limpio = normalizarParaBuscar(texto);
  return limpio === '' ? [] : limpio.split(' ');
}

/**
 * `true` si cada palabra del texto aparece en alguno de los datos de la fila.
 * Sin texto, todas las filas coinciden.
 */
export function coincideConBusqueda(
  texto: string | null | undefined,
  datos: readonly DatoDeBusqueda[],
): boolean {
  const palabras = palabrasDeBusqueda(texto);
  if (palabras.length === 0) return true;
  const pajar = datos.map(normalizarParaBuscar).join(' ');
  return palabras.every((palabra) => pajar.includes(palabra));
}

/**
 * Filtra una lista por el texto buscado. `datosDe` devuelve **todo lo que muestra la fila**.
 * Sin texto devuelve la misma lista (misma referencia).
 */
export function filtrarPorBusqueda<T>(
  filas: readonly T[],
  texto: string | null | undefined,
  datosDe: (fila: T) => readonly DatoDeBusqueda[],
): readonly T[] {
  const palabras = palabrasDeBusqueda(texto);
  if (palabras.length === 0) return filas;
  return filas.filter((fila) => {
    const pajar = datosDe(fila).map(normalizarParaBuscar).join(' ');
    return palabras.every((palabra) => pajar.includes(palabra));
  });
}
