import { Signal, computed } from '@angular/core';

import { PERMISO_CONSULTORIO_MANAGE } from '../../../core/models/permisos';
import { PermissionsStore } from '../../../core/services/permissions.store';
import { Pestana } from '../../../shared/components/pestanas/pestanas';

/** `aria-label` de las pestanas de configuracion de una oferta. */
export const ETIQUETA_PESTANAS_DE_OFERTA = 'Configuración de la actividad';

/**
 * Las pantallas de configuracion de una oferta. Prácticas no va: se cargan en el catálogo clínico
 * (02/12/2026).
 *
 * <p>Honorarios por clase solo con `consultorio:manage`, que es lo que exige su listado (es lo que
 * cobra un colega): sin él la pestaña terminaba en 403. Si el centro lo otorga, aparece.
 */
export function pestanasDeOferta(
  ofertaId: number,
  permisos: PermissionsStore,
): Signal<readonly Pestana[]> {
  const base = ['/servicios/ofertas', ofertaId];
  const honorarios: Pestana = {
    etiqueta: 'Honorarios por clase',
    ruta: [...base, 'honorarios'].join('/'),
    exacta: true,
  };
  return computed(() => [
    { etiqueta: 'Habilitaciones', ruta: [...base, 'habilitaciones'].join('/'), exacta: true },
    { etiqueta: 'Precios particulares', ruta: [...base, 'precios'].join('/'), exacta: true },
    ...(permisos.tiene(PERMISO_CONSULTORIO_MANAGE) ? [honorarios] : []),
  ]);
}

/** `aria-label` de las pestanas de la seccion de servicios. */
export const ETIQUETA_PESTANAS_DE_SERVICIOS = 'Pantallas de servicios';

/**
 * Las dos pantallas hermanas de Servicios (rediseño 19/11/2026): el catálogo (qué existe) y las
 * actividades de la sede (cómo se presta acá), con las mismas etiquetas que la barra lateral.
 * Ninguna de las dos rutas lleva `permissionGuard` (`offering.routes.ts`). Las ofertas no son
 * exactas: sus pantallas de configuración cuelgan de `/servicios/ofertas/:id/...` y la mantienen
 * marcada.
 */
export const PESTANAS_DE_SERVICIOS: readonly Pestana[] = [
  { etiqueta: 'Catálogo de servicios', ruta: '/servicios/catalogo' },
  { etiqueta: 'Actividades', ruta: '/servicios/ofertas' },
];
