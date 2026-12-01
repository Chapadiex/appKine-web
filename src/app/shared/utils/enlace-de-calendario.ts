/**
 * Enlace "Agregar a Google Calendar" de un turno o una clase (26/11/2026).
 *
 * <p>Usa la plantilla pública de Google (`action=TEMPLATE`): no pide cuenta ni clave del lado de
 * AKINE. Quien lo abre lo guarda en su propio calendario. Es el mismo enlace que el backend pone en
 * el correo del turno, armado acá para que el personal pueda abrirlo o mandárselo al paciente.
 *
 * <p>Sólo lo que el correo ya dice: ni el profesional ni el título de una clase, que puede nombrar
 * una condición de salud.
 */
export interface EventoDeCalendario {
  readonly titulo: string;
  /** Instante ISO 8601 (el `inicio` del turno o la clase). */
  readonly inicio: string;
  /** Instante ISO 8601. */
  readonly fin: string;
  readonly lugar?: string | null;
  readonly detalle?: string | null;
}

/** `null` si alguna fecha no es válida: un enlace con fechas rotas abre un evento vacío. */
export function enlaceAgregarAGoogleCalendar(evento: EventoDeCalendario): string | null {
  const inicio = instanteDeCalendario(evento.inicio);
  const fin = instanteDeCalendario(evento.fin);
  if (inicio === null || fin === null) {
    return null;
  }
  const partes = [
    'action=TEMPLATE',
    `text=${encodeURIComponent(evento.titulo)}`,
    `dates=${inicio}/${fin}`,
  ];
  if (evento.detalle) {
    partes.push(`details=${encodeURIComponent(evento.detalle)}`);
  }
  if (evento.lugar) {
    partes.push(`location=${encodeURIComponent(evento.lugar)}`);
  }
  return `https://calendar.google.com/calendar/render?${partes.join('&')}`;
}

/** `2027-03-01T12:00:00Z` → `20270301T120000Z`, siempre en UTC. */
function instanteDeCalendario(iso: string): string | null {
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) {
    return null;
  }
  return fecha
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
}
