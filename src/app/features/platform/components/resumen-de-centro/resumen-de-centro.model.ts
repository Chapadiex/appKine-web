/**
 * Contrato del acordeón de "Centros y suscripciones" (09/12/2026): cada centro se despliega en
 * cuatro bloques de solo lectura (Suscripción, Contratado, IA y Organización). Cada bloque se arma
 * con un titular, una bajada opcional y hasta tres frases cortas; lo que pide atención va primero
 * y en ámbar. Los atajos abren el panel "Gestionar" directo en la pestaña que corresponde.
 */

/** Pestañas del panel "Gestionar" de la página de suscripciones. */
export type SeccionDelPanel =
  'suscripcion' | 'cobros' | 'datos' | 'administradores' | 'sedes' | 'arca' | 'ia';

/** Tono de la marca de estado del bloque: son las clases `marca-estado--*` del sistema de diseño. */
export type TonoDeEstado = 'activa' | 'info' | 'neutra' | 'suspendida' | 'revocada';

export interface EstadoDelBloque {
  readonly texto: string;
  readonly tono: TonoDeEstado;
}

export interface FraseDelResumen {
  readonly texto: string;
  /** Algo que pide atención: va primero y en ámbar. */
  readonly aviso?: boolean;
}

export interface ContenidoDelBloque {
  /** Marca de la esquina del bloque ("Al día", "Funcionando", "1 pendiente"). */
  readonly estado?: EstadoDelBloque | null;
  /** La respuesta principal, en grande ("Vence en 18 días"). */
  readonly titular: string;
  /** Una línea de contexto debajo del titular ("el 31/12/2026 · período de 1 mes"). */
  readonly bajada?: string | null;
  /** Hasta tres frases que se leen de corrido. Si un dato no existe, la frase no va. */
  readonly frases: readonly FraseDelResumen[];
  /** Marca el bloque con borde ámbar. Si no se indica, vale `true` cuando alguna frase es aviso. */
  readonly atencion?: boolean;
}

export type LecturaDelBloque =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'error'; readonly mensaje: string }
  | { readonly tipo: 'listo'; readonly contenido: ContenidoDelBloque };

export interface AtajoDelBloque {
  readonly texto: string;
  readonly seccion: SeccionDelPanel;
  /** Se muestra como botón (el de IA) en lugar de enlace. */
  readonly destacado?: boolean;
}

/** Las frases con aviso primero, conservando el orden dentro de cada grupo; como mucho tres. */
export function ordenarFrases(frases: readonly FraseDelResumen[]): readonly FraseDelResumen[] {
  return [...frases.filter((f) => f.aviso), ...frases.filter((f) => !f.aviso)].slice(0, 3);
}

export function pideAtencion(contenido: ContenidoDelBloque): boolean {
  return contenido.atencion ?? contenido.frases.some((f) => f.aviso);
}
