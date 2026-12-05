import { Signal, computed } from '@angular/core';

import { PERMISO_CLASE_READ, PERMISO_INSCRIPCION_READ } from '../../../core/models/permisos';
import { PermissionsStore } from '../../../core/services/permissions.store';
import { Pestana } from '../../../shared/components/pestanas/pestanas';
import { RUTA_CLASES } from './rutas-de-clases';

/** `aria-label` de las pestanas de la seccion de actividades. */
export const ETIQUETA_PESTANAS_DE_ACTIVIDADES = 'Pantallas de actividades';

const CLASES: Pestana = { etiqueta: 'Clases', ruta: RUTA_CLASES };
const ASISTENCIA: Pestana = { etiqueta: 'Asistencia', ruta: '/asistencia' };

/**
 * Las pantallas hermanas de Actividades (rediseño 19/11/2026): clases y asistencia, con las mismas
 * etiquetas que la barra lateral. Cada pestaña lleva el permiso que exige el `permissionGuard` de su
 * ruta: una pestaña que lleva a un 403 es peor que no tenerla. Ocultarla es UX: el backend rechaza
 * igual.
 *
 * <p>"Productos de pack" salió del menú y de estas pestañas el 04/12/2026, por pedido del usuario.
 * La pantalla sigue en `/productos`, y se llega desde el menú de una oferta que cobra POR_PACK.
 */
export function pestanasDeActividades(permisos: PermissionsStore): Signal<readonly Pestana[]> {
  return computed(() => [
    ...(permisos.tiene(PERMISO_CLASE_READ) ? [CLASES] : []),
    ...(permisos.tiene(PERMISO_INSCRIPCION_READ) ? [ASISTENCIA] : []),
  ]);
}
