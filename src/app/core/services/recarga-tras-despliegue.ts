import { DOCUMENT, inject } from '@angular/core';
import { NavigationError } from '@angular/router';

/** Marca en sessionStorage de la ultima recarga por version vieja: evita un bucle si el archivo falta de verdad. */
export const CLAVE_RECARGA = 'akine.recarga-tras-despliegue';

/** Una recarga por destino cada este tiempo como mucho. */
const VENTANA_MS = 30_000;

/**
 * Mensajes con los que los navegadores rechazan el import dinamico de un archivo que ya no existe.
 * Chrome y Edge: "Failed to fetch dynamically imported module"; Firefox: "error loading dynamically
 * imported module"; Safari: "Importing a module script failed".
 */
const MENSAJES = [
  /failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /importing a module script failed/i,
];

/** Si el error es el de una pantalla que se pidio a una version de la app que ya no esta desplegada. */
export function esModuloDeOtraVersion(error: unknown): boolean {
  const mensaje =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : String(error ?? '');
  return MENSAJES.some((patron) => patron.test(mensaje));
}

/**
 * Manejador de errores de navegacion del router (09/12/2026).
 *
 * <p>Cada pantalla se carga en un archivo con hash propio. Despues de un despliegue, una pestana
 * que ya estaba abierta sigue con el `index.html` viejo y, al navegar, pide archivos que la
 * version nueva ya no tiene: el servidor responde 404 y la pantalla queda en blanco. Ahi lo unico
 * que sirve es recargar: el `index.html` nuevo trae los nombres nuevos. Se recarga a la URL a la
 * que se queria ir, asi el usuario llega donde apunto.
 *
 * <p>Una sola vez por destino cada {@link VENTANA_MS}: si despues de recargar el archivo sigue
 * faltando, el problema es otro y se deja ver el error en lugar de recargar sin fin.
 */
export function recargarTrasDespliegue(evento: NavigationError): void {
  if (!esModuloDeOtraVersion(evento.error)) {
    return;
  }
  const ventana = inject(DOCUMENT).defaultView;
  if (!ventana) {
    return;
  }
  const destino = evento.url;
  const ahora = Date.now();
  try {
    const previa = JSON.parse(ventana.sessionStorage.getItem(CLAVE_RECARGA) ?? 'null') as {
      destino?: string;
      en?: number;
    } | null;
    if (
      previa?.destino === destino &&
      typeof previa.en === 'number' &&
      ahora - previa.en < VENTANA_MS
    ) {
      return;
    }
    ventana.sessionStorage.setItem(CLAVE_RECARGA, JSON.stringify({ destino, en: ahora }));
  } catch {
    // Sin sessionStorage no hay como saber si ya se recargo: mejor el error a la vista que un bucle.
    return;
  }
  ventana.location.assign(destino);
}
