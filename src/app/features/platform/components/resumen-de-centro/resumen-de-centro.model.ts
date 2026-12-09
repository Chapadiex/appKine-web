/**
 * Contrato del acordeón de "Centros y suscripciones" (09/12/2026): cada centro se despliega en
 * cuatro bloques de solo lectura (Suscripción, Contratado, IA y Organización). Versión compacta
 * (v3, 09/12/2026): cada bloque es un titular, una línea de datos cortos unidos con " · " y, solo
 * si hay algo pendiente, una línea de avisos en ámbar. Lo que está bien no ocupa frase propia
 * ("sin cargos" va dentro de los datos). El atajo, de una palabra, va en la esquina del bloque.
 */

/** Pestañas del panel "Gestionar" de la página de suscripciones. */
export type SeccionDelPanel =
  'suscripcion' | 'cobros' | 'datos' | 'administradores' | 'sedes' | 'arca' | 'ia';

export interface ContenidoDelBloque {
  /** Lo más importante, en pocas palabras ("Vence en 18 días", "US$ 0,36 de 20"). */
  readonly titular: string;
  /** Datos cortos, en minúscula salvo nombres propios; se muestran unidos con " · ". */
  readonly datos: readonly string[];
  /** Lo pendiente (ámbar, unido con " · "). Si hay alguno, el bloque lleva borde de atención. */
  readonly avisos: readonly string[];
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
