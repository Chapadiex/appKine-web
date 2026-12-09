/**
 * Contrato del acordeón de "Centros y suscripciones" (v6 simple, 09/12/2026): cinco bloques de solo
 * lectura (Suscripción, Contratado, Topes del plan, IA y Organización). Cada bloque contesta una
 * pregunta con una franja de estado (ícono + una o dos palabras: "Al día", "Faltan datos") y abajo,
 * como mucho, dos renglones cortos o una barra. Verde = bien, ámbar = pide acción, gris = neutro;
 * el estado nunca va solo con color (siempre ícono y palabra). El atajo va en la esquina.
 */

/** Pestañas del panel "Gestionar" de la página de suscripciones. */
export type SeccionDelPanel =
  'suscripcion' | 'cobros' | 'datos' | 'administradores' | 'sedes' | 'arca' | 'ia';

export type TonoDelEstado = 'ok' | 'alerta' | 'neutro';

export interface EstadoDelBloque {
  readonly tono: TonoDelEstado;
  /** Una o dos palabras: "Al día", "Cerca del cupo", "Faltan datos", "Plan Inicial". */
  readonly texto: string;
  /** Dato chico a la derecha de la franja ("vence en 14 días", "41 %"). */
  readonly detalle?: string | null;
}

export interface BarraDelBloque {
  readonly etiqueta: string;
  /** "US$ 4,10 de 10". */
  readonly valor: string;
  /** 0 a 100. */
  readonly porcentaje: number;
  readonly tono?: 'ia' | 'alerta';
}

export interface ContenidoDelBloque {
  readonly estado: EstadoDelBloque;
  /** Como mucho dos renglones cortos, sin punto final; en una línea cada uno. */
  readonly renglones: readonly string[];
  /** Una sola barra (el cupo de IA); si hay barra, va antes de los renglones. */
  readonly barra?: BarraDelBloque | null;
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
