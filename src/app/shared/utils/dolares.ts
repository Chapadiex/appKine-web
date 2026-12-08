const FORMATO = new Intl.NumberFormat('es-AR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Un monto en dólares con formato argentino: "US$ 12,40". Vacío si no hay dato. */
export function formatearDolares(valor: number | null | undefined): string {
  return valor === null || valor === undefined || !Number.isFinite(valor)
    ? ''
    : `US$ ${FORMATO.format(valor)}`;
}

/** Un monto de cupo, entero cuando lo es: "US$ 20" o "US$ 12,50". */
export function formatearCupo(valor: number | null | undefined): string {
  return valor !== null && valor !== undefined && Number.isInteger(valor)
    ? `US$ ${valor}`
    : formatearDolares(valor);
}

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
