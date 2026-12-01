/**
 * Fechas del portal, siempre en la zona de la sede del turno y no en la del teléfono: alguien de
 * viaje tiene que ver la hora a la que tiene que estar en el centro.
 */
export function diaYHora(instante: string | undefined, zona: string | undefined): string {
  if (!instante) {
    return '';
  }
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: zona || 'America/Argentina/Cordoba',
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .format(new Date(instante))
    .replace(',', ' ·');
}

export function hora(instante: string | undefined, zona: string | undefined): string {
  if (!instante) {
    return '';
  }
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: zona || 'America/Argentina/Cordoba',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(instante));
}

/** "AAAA-MM-DD" del instante en esa zona: sirve para agrupar horarios por día. */
export function diaDeLaSede(instante: string, zona: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zona,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(instante));
}

/** "mié 2/12": para la tira de días del paso de reserva. */
export function fechaCorta(dia: string): { semana: string; numero: string } {
  const [a, m, d] = dia.split('-').map(Number);
  const fecha = new Date(Date.UTC(a, m - 1, d));
  const semana = new Intl.DateTimeFormat('es-AR', { weekday: 'short', timeZone: 'UTC' })
    .format(fecha)
    .replace('.', '');
  return { semana, numero: `${d}/${m}` };
}

export function fechaLarga(dia: string): string {
  const [a, m, d] = dia.split('-').map(Number);
  return new Intl.DateTimeFormat('es-AR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(a, m - 1, d)));
}
