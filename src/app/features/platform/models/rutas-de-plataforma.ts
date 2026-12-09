/**
 * Rutas de la consola de plataforma (AKINE-A-7).
 *
 * <p>Viven aca y no sueltas en `app.routes.ts` ni en el menu por lo mismo que las de horarios:
 * el segmento que monta la feature y el enlace que la abre tienen que salir del mismo lugar.
 * Importar una constante de strings no rompe el lazy loading.
 */
export const SEGMENTO_PLATAFORMA = 'plataforma';

/** Bandeja de solicitudes al catalogo comun (RF-M06-005). */
export const RUTA_SOLICITUDES_DE_PLATAFORMA = `/${SEGMENTO_PLATAFORMA}/solicitudes`;

/** Suscripcion de un centro y cambio de plan (PLA-06, D3 del pre-QA del 14/10). */
export const RUTA_SUSCRIPCIONES_DE_PLATAFORMA = `/${SEGMENTO_PLATAFORMA}/suscripciones`;

/** Catalogo global de financiadores y planes (DP-43, U-12). */
export const RUTA_CATALOGO_FINANCIADORES_DE_PLATAFORMA = `/${SEGMENTO_PLATAFORMA}/catalogo-financiadores`;

/** Precios de la suscripcion y descuentos por meses (27/11/2026). */
export const RUTA_PRECIOS_DE_PLATAFORMA = `/${SEGMENTO_PLATAFORMA}/precios`;

/** Pedidos de prueba gratis que llegan desde la landing (18/11/2026). */
export const RUTA_PEDIDOS_DE_PRUEBA_DE_PLATAFORMA = `/${SEGMENTO_PLATAFORMA}/pedidos-de-prueba`;

/** Pedidos de cambio de plan de los centros (25/11/2026). */
export const RUTA_CAMBIOS_DE_PLAN_DE_PLATAFORMA = `/${SEGMENTO_PLATAFORMA}/cambios-de-plan`;

/** Pagos con Mercado Pago de los centros (27/11/2026). */
/** Bandeja única de pedidos de prueba y cambios de plan (01/12/2026). */
export const RUTA_SOLICITUDES_DE_CENTROS_DE_PLATAFORMA = `/${SEGMENTO_PLATAFORMA}/bandeja`;

/** Reporte de la plataforma en un solo tablero (01/12/2026). */
export const RUTA_REPORTE_DE_PLATAFORMA = `/${SEGMENTO_PLATAFORMA}/reportes`;

export const RUTA_PAGOS_DE_PLATAFORMA = `/${SEGMENTO_PLATAFORMA}/pagos`;

/** Alta de un centro desde la plataforma; con `?solicitud=<id>` aprueba un pedido de prueba. */
export const RUTA_ALTA_DE_CENTRO_DE_PLATAFORMA = `/${SEGMENTO_PLATAFORMA}/centros/nuevo`;
export const RUTA_INICIO_DE_PLATAFORMA = `/${SEGMENTO_PLATAFORMA}/inicio`;

/** Consumo de IA de los centros con IA integrada, mes por mes (F4). */
export const RUTA_CONSUMO_DE_IA_DE_PLATAFORMA = `/${SEGMENTO_PLATAFORMA}/consumo-de-ia`;

/** Historial completo de IA de un centro, paginado (F4). */
export function rutaHistorialDeIa(orgId: number): string {
  return `/${SEGMENTO_PLATAFORMA}/centros/${orgId}/consumo-de-ia`;
}

/**
 * Pantalla propia de la IA de un centro (09/12/2026): consumo y configuración con espacio. Se entra
 * desde el acordeón del listado o desde Gestionar, y "Volver" regresa al mismo lugar del listado.
 */
export function rutaIaDeCentro(orgId: number): string {
  return `/${SEGMENTO_PLATAFORMA}/centros/${orgId}/inteligencia-artificial`;
}
