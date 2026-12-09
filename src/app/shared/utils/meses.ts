const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/** "2026-12" → "diciembre de 2026". Lo que no tiene esa forma vuelve igual. */
export function nombreDelMes(mes: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(mes);
  const nombre = m ? MESES[Number(m[2]) - 1] : undefined;
  return m && nombre ? `${nombre} de ${m[1]}` : mes;
}

/** El mes siguiente, para "se renueva el 1 de …": "2026-12" → "enero". */
export function mesSiguiente(mes: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(mes);
  const nombre = m ? MESES[Number(m[2]) % 12] : undefined;
  return nombre ?? '';
}

/** "2026-12-24" → "24/12". */
export function diaYMes(fecha: string | undefined): string {
  const m = fecha ? /^\d{4}-(\d{2})-(\d{2})/.exec(fecha) : null;
  return m ? `${m[2]}/${m[1]}` : '';
}
