import { AkineHttpError } from '../../../core/interceptors/error.interceptor';

/**
 * Traduccion de los errores de M23 (reportes, AKINE-07.06).
 *
 * <p>Sigue el patron de las demas features: el `problemType` decide la causa y el mensaje es el
 * del backend cuando lo hay (AGENT.md §8). El rango invalido agrega el `maximoDias` que el
 * servidor publica, para que nadie tenga que adivinar cuanto puede pedir.
 */
export type CausaReporte =
  'sin-contexto' | 'sin-permiso' | 'no-encontrado' | 'rango-invalido' | 'red' | 'otro';

export interface ErrorReporte {
  readonly mensaje: string;
  readonly causa: CausaReporte;
}

const MENSAJE_GENERICO = 'No se pudo generar el reporte. Volvé a intentar en un momento.';
const MENSAJE_DE_RED = 'No se pudo contactar al servidor. Revisa la conexion y volvé a intentar.';
const MENSAJE_SIN_CONTEXTO =
  'Los reportes son de una sede. Eligi una organización y un consultorio, y volvé a entrar.';
const MENSAJE_SIN_PERMISO =
  'No tenés permiso para ver reportes en esta sede (reporte:read). Pediselo a quien administra ' +
  'el centro.';
const MENSAJE_NO_ENCONTRADO = 'La sede no existe o no es de esta organización.';
const MENSAJE_RANGO = 'El periodo pedido no sirve para reportar.';

export function errorSinContexto(): ErrorReporte {
  return { mensaje: MENSAJE_SIN_CONTEXTO, causa: 'sin-contexto' };
}

export function traducirErrorReporte(error: unknown): ErrorReporte {
  if (!(error instanceof AkineHttpError)) {
    return { mensaje: MENSAJE_GENERICO, causa: 'otro' };
  }
  if (error.esDeRed) {
    return { mensaje: MENSAJE_DE_RED, causa: 'red' };
  }
  if (error.faltaContexto) {
    return errorSinContexto();
  }
  if (error.problemType === 'rango-de-reporte-invalido') {
    const maximo = error.numeroDeExtension('maximoDias');
    const base = error.detalle || MENSAJE_RANGO;
    const conMaximo =
      maximo !== null && !base.includes(String(maximo))
        ? `${base}. Un reporte abarca como máximo ${maximo} días.`
        : base;
    return { mensaje: conMaximo, causa: 'rango-invalido' };
  }
  if (error.status === 403) {
    return { mensaje: MENSAJE_SIN_PERMISO, causa: 'sin-permiso' };
  }
  if (error.status === 404) {
    return { mensaje: MENSAJE_NO_ENCONTRADO, causa: 'no-encontrado' };
  }
  return { mensaje: error.detalle || MENSAJE_GENERICO, causa: 'otro' };
}

/**
 * Rechazos de "Generar con IA": decide el `problemType` o el estado, nunca el texto del backend.
 * Cualquier 503 (IA caida, sin servicio, servicio no disponible) es transitorio y se dice igual.
 */
export function traducirErrorPedidoDeReporte(error: unknown): string {
  if (!(error instanceof AkineHttpError)) {
    return MENSAJE_PEDIDO_GENERICO;
  }
  if (error.esDeRed) {
    return MENSAJE_DE_RED;
  }
  if (error.problemType === 'asistente-deshabilitado') {
    return 'La IA no está activa en este centro.';
  }
  if (error.status === 503 || error.esServicioNoDisponible) {
    return 'La IA no está disponible ahora. Probá de nuevo en un rato.';
  }
  if (error.status === 403) {
    return 'No tenés permiso para usar el asistente.';
  }
  return MENSAJE_PEDIDO_GENERICO;
}

const MENSAJE_PEDIDO_GENERICO = 'No pudimos armar el reporte con IA. Probá de nuevo en un momento.';
