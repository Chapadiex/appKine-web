import { Pestana } from '../../../shared/components/pestanas/pestanas';
import {
  RUTA_ALTA_DE_CENTRO_DE_PLATAFORMA,
  RUTA_CONSUMO_DE_IA_DE_PLATAFORMA,
  RUTA_CATALOGO_FINANCIADORES_DE_PLATAFORMA,
  RUTA_PAGOS_DE_PLATAFORMA,
  RUTA_PRECIOS_DE_PLATAFORMA,
  RUTA_SOLICITUDES_DE_CENTROS_DE_PLATAFORMA,
  RUTA_SOLICITUDES_DE_PLATAFORMA,
  RUTA_SUSCRIPCIONES_DE_PLATAFORMA,
} from './rutas-de-plataforma';

/** `aria-label` de las pestañas de la consola de plataforma. */
export const ETIQUETA_PESTANAS_DE_PLATAFORMA = 'Pantallas de la plataforma';

/**
 * Las pantallas de la consola de plataforma (UX-01). Antes cada una enlazaba a las otras con
 * enlaces sueltos al final de su descripcion; ahora todas muestran las mismas pestanas. El alta de
 * un centro no es pestana: es la accion principal de los pedidos de prueba y de las suscripciones.
 */
/**
 * Desde el 19/11/2026 la consola tiene barra lateral con dos grupos, y cada grupo sus pestañas: antes
 * una sola fila mezclaba centros y catálogo.
 */
export const PESTANAS_DE_CENTROS: readonly Pestana[] = [
  { etiqueta: 'Centros y suscripciones', ruta: RUTA_SUSCRIPCIONES_DE_PLATAFORMA },
  { etiqueta: 'Dar de alta un centro', ruta: RUTA_ALTA_DE_CENTRO_DE_PLATAFORMA },
];

/** Lo que espera una respuesta de la plataforma (01/12/2026). */
export const PESTANAS_DE_PENDIENTES: readonly Pestana[] = [
  { etiqueta: 'Solicitudes de centros', ruta: RUTA_SOLICITUDES_DE_CENTROS_DE_PLATAFORMA },
  { etiqueta: 'Solicitudes de catálogo', ruta: RUTA_SOLICITUDES_DE_PLATAFORMA },
];

/** Lo cobrado y lo que se cobra (01/12/2026). */
export const PESTANAS_DE_COBROS: readonly Pestana[] = [
  { etiqueta: 'Pagos', ruta: RUTA_PAGOS_DE_PLATAFORMA },
  { etiqueta: 'Precios', ruta: RUTA_PRECIOS_DE_PLATAFORMA },
  { etiqueta: 'Consumo de IA', ruta: RUTA_CONSUMO_DE_IA_DE_PLATAFORMA },
];

/** Los catálogos globales (01/12/2026). */
export const PESTANAS_DE_CATALOGOS: readonly Pestana[] = [
  { etiqueta: 'Catálogo de servicios', ruta: '/servicios/catalogo' },
  { etiqueta: 'Catálogo de financiadores', ruta: RUTA_CATALOGO_FINANCIADORES_DE_PLATAFORMA },
];

/** @deprecated Los grupos de la consola cambiaron el 01/12/2026: usar los de arriba. */
export const PESTANAS_DE_CATALOGO_DE_PLATAFORMA = PESTANAS_DE_CATALOGOS;
