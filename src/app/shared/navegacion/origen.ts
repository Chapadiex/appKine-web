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
