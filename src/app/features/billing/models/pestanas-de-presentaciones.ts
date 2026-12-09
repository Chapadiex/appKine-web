import { Pestana } from '../../../shared/components/pestanas/pestanas';

/**
 * Las dos vistas de Presentaciones (09/12/2026): los lotes, y las obras sociales con quien esta al
 * dia y quien debe. Exactas: `/presentaciones` es prefijo de la otra.
 */
export const PESTANAS_DE_PRESENTACIONES: readonly Pestana[] = [
  { etiqueta: 'Lotes', ruta: '/presentaciones', exacta: true },
  { etiqueta: 'Obras sociales', ruta: '/presentaciones/obras-sociales', exacta: true },
];
