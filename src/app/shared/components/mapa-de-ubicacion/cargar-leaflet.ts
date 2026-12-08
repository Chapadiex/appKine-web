import type * as Leaflet from 'leaflet';

/**
 * Baja Leaflet a demanda. Leaflet 1.x es CommonJS: con `ng build` el `import()` dinámico devuelve
 * sólo `{ default }`, mientras que `ng serve` (Vite) además expone los nombres. Tomar `default`
 * cuando viene hace que el mapa funcione en los dos, y en los tests que simulan el módulo sin él.
 */
export async function cargarLeaflet(): Promise<typeof Leaflet> {
  const modulo = (await import('leaflet')) as typeof Leaflet & { default?: typeof Leaflet };
  return 'default' in modulo && modulo.default ? modulo.default : modulo;
}
