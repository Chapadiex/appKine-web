import { AkineHttpError } from '../../../core/interceptors/error.interceptor';

/**
 * Textos para el paciente. Voseo, sin jerga y con una salida: si no puede hacerlo desde el
 * portal, le decimos que llame al centro.
 */
const MENSAJES: Partial<Record<string, string>> = {
  'portal-sin-acceso': 'Tu acceso al portal no está activo. Consultá con tu centro.',
  'portal-oferta-no-reservable':
    'Este servicio no se reserva desde el portal. Consultá con tu centro.',
  'portal-fuera-de-ventana': 'Ese horario está fuera de lo que se puede reservar desde el portal.',
  'portal-tope-de-turnos':
    'Ya tenés el máximo de turnos reservados desde el portal. Cancelá uno o llamá al centro.',
  'portal-cancelacion-fuera-de-plazo':
    'Este turno ya no se puede cancelar desde el portal. Llamá al centro.',
  'portal-plan-sin-sesiones':
    'Tu plan de tratamiento no tiene sesiones disponibles para este servicio. Consultá con tu profesional.',
  'slot-no-disponible': 'Ese horario se acaba de ocupar. Elegí otro.',
  'slot-completo': 'Ese horario se acaba de ocupar. Elegí otro.',
  'recurso-ocupado': 'Ese horario se acaba de ocupar. Elegí otro.',
  'turno-con-atencion': 'Ese turno ya se atendió y no se puede cancelar.',
  'turno-transicion-no-permitida': 'Ese turno ya no se puede cancelar.',
};

/** El texto para mostrar de cualquier error del portal. */
export function mensajeDelPortal(error: unknown): string {
  if (error instanceof AkineHttpError) {
    if (error.esDeRed) {
      return 'No hay conexión. Revisá tu internet y probá de nuevo.';
    }
    const tipo = error.problemType;
    if (tipo && MENSAJES[tipo]) {
      return MENSAJES[tipo] as string;
    }
    if (error.status === 404) {
      return 'No encontramos lo que buscabas.';
    }
  }
  return 'Algo salió mal. Probá de nuevo en un momento.';
}

/**
 * Si el error dice que la cuenta ya no tiene acceso: el portal cierra la sesión. Con la membership
 * dada de baja el backend responde 404 antes de llegar al portal; con el portal apagado, 403.
 */
export function esSinAcceso(error: unknown): boolean {
  return (
    error instanceof AkineHttpError &&
    (error.problemType === 'portal-sin-acceso' || error.status === 404)
  );
}
