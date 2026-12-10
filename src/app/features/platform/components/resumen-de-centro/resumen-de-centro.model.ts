/**
 * Contrato del acordeón de "Centros y suscripciones" (v7, 09/12/2026): cinco bloques de solo
 * lectura (Suscripción, Contratado, Topes del plan, IA y Organización). Cada bloque es un titular
 * en texto y unos pocos renglones cortos, sin cajas de color. El ámbar y el ícono de advertencia
 * aparecen SOLO cuando algo pide acción (titular con `atencion` y renglones con `aviso`). Todo
 * texto empieza con mayúscula. El atajo va en la esquina.
 */

/** Pestañas del panel "Gestionar" de la página de suscripciones. */
export type SeccionDelPanel =
  'suscripcion' | 'cobros' | 'datos' | 'administradores' | 'sedes' | 'arca' | 'ia';

export interface RenglonDelBloque {
  /** Empieza con mayúscula, sin punto final, entra en una línea (~30 caracteres). */
  readonly texto: string;
  /** Parte en negrita, antes del texto ("20" + " pacientes") o después si `fuerteAlFinal`. */
  readonly fuerte?: string | null;
  readonly fuerteAlFinal?: boolean;
  /** Pide acción: va en ámbar. */
  readonly aviso?: boolean;
}

export interface ContenidoDelBloque {
  /** Lo principal en pocas palabras ("Plan Inicial", "US$ 4,10 de 10"); null = sin titular. */
  readonly titular: string | null;
  /** Dato chico a la derecha del titular ("41 %"). */
  readonly detalle?: string | null;
  /** El titular pide acción: ámbar, con ícono de advertencia y borde del bloque. */
  readonly atencion?: boolean;
  /** Barra fina debajo del titular (cupo de IA): 0 a 100. */
  readonly barra?: { readonly porcentaje: number; readonly alerta?: boolean } | null;
  /** Como mucho tres renglones. */
  readonly renglones: readonly RenglonDelBloque[];
}

export type LecturaDelBloque =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'error'; readonly mensaje: string }
  | { readonly tipo: 'listo'; readonly contenido: ContenidoDelBloque };

export interface AtajoDelBloque {
  /** Una palabra: "Cobros", "Cambiar", "Abrir", "Datos". */
  readonly texto: string;
  readonly seccion: SeccionDelPanel;
  /** Con el color de la IA. */
  readonly destacado?: boolean;
  /** Nombre accesible completo ("Abrir la inteligencia artificial del centro"). */
  readonly etiqueta?: string;
}
