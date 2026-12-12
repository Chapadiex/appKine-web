/**
 * «← Volver a …» (maqueta del Resumen, 11/12/2026): el enlace aparece solo si se llegó a una
 * pantalla tocando un enlace de otra. El origen viaja en el estado de la navegación del router
 * (`history.state`), así que entrar por una pestaña, por el menú o recargando no lo trae.
 */
export interface OrigenDeNavegacion {
  /** El texto completo del enlace, con su artículo: «Volver al Resumen», «Volver a la Historia clínica». */
  readonly texto: string;
  /** La URL a la que vuelve si no se puede volver con el historial del navegador. */
  readonly url: string;
}

/** Estado para `[state]` de `routerLink` o para `router.navigate(..., { state })`. */
export interface EstadoConOrigen {
  readonly origen: OrigenDeNavegacion;
}

export function conOrigen(texto: string, url: string): EstadoConOrigen {
  return { origen: { texto, url } };
}

/** El origen de la navegación actual, o null si se entró sin tocar un enlace con origen. */
export function origenDeLaNavegacion(
  estado: unknown = globalThis.history?.state,
): OrigenDeNavegacion | null {
  const origen = (estado as Partial<EstadoConOrigen> | null)?.origen;
  return origen && typeof origen.texto === 'string' && typeof origen.url === 'string'
    ? origen
    : null;
}

/** El historial que lee y limpia `origen.ts`: solo lo que usa de `History`. */
interface HistorialConEstado {
  readonly state: unknown;
  readonly length: number;
  replaceState(estado: unknown, titulo: string): void;
}

/**
 * ¿La entrada anterior del historial es la pantalla de origen? El router numera cada navegación de
 * la sesión (`navigationId` en `history.state`). Con id 1 la página se cargó de cero (enlace
 * directo o recarga): no hay «anterior» dentro de la app. Con id mayor se llegó tocando algo de
 * esta sesión, y como el origen se guarda en esa misma navegación, la entrada anterior es el origen.
 */
export function puedeVolverAtras(
  estado: unknown = globalThis.history?.state,
  largoDelHistorial: number = globalThis.history?.length ?? 0,
): boolean {
  const id = (estado as { navigationId?: unknown } | null)?.navigationId;
  return typeof id === 'number' && id > 1 && largoDelHistorial > 1;
}

/**
 * Recarga: algunos navegadores conservan `history.state` y el enlace sobreviviría. Regla de la
 * maqueta: «si se recarga, el enlace desaparece». Quita el origen de la entrada actual, sin tocar
 * lo demás del estado del router.
 */
export function olvidarElOrigen(
  historial: HistorialConEstado | undefined = globalThis.history,
): void {
  const estado = historial?.state as Record<string, unknown> | null | undefined;
  if (!historial || !estado || !('origen' in estado)) {
    return;
  }
  const resto = { ...estado };
  delete resto['origen'];
  historial.replaceState(resto, '');
}
