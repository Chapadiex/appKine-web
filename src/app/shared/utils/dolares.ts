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
