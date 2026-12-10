import { Signal, computed } from '@angular/core';

import { PERMISO_COLABORADOR_MANAGE } from '../../../core/models/permisos';
import { PermissionsStore } from '../../../core/services/permissions.store';
import { Pestana } from '../../../shared/components/pestanas/pestanas';

/** `aria-label` de las pestañas de la sección de colaboradores. */
export const ETIQUETA_PESTANAS_DE_COLABORADORES = 'Pantallas de colaboradores';

const COLABORADORES: Pestana = {
  etiqueta: 'Colaboradores',
  ruta: '/organizacion/colaboradores',
  exacta: true,
};
const INVITACIONES: Pestana = {
  etiqueta: 'Invitaciones',
  ruta: '/organizacion/colaboradores/invitaciones',
};
const NOTIFICACIONES: Pestana = {
  etiqueta: 'Notificaciones',
  ruta: '/organizacion/colaboradores/notificaciones',
};

/**
 * Las tres pantallas hermanas de la gestión del equipo, una al lado de la otra (canvas de
 * Organización).
 *
 * <p>Invitaciones exige `colaborador:manage` con cualquier alcance: quien administra una sede ve
 * las invitaciones de su sede. Notificaciones lo exige <b>de todo el centro</b>: la API las lista
 * sin sede (`colaborador:manage` sobre la organización), y con el de una sede terminaba en 403.
 * Apenas el centro otorga el permiso, la pestaña aparece.
 */
export function pestanasDeColaboradores(permisos: PermissionsStore): Signal<readonly Pestana[]> {
  return computed(() => [
    COLABORADORES,
    ...(permisos.tiene(PERMISO_COLABORADOR_MANAGE) ? [INVITACIONES] : []),
    ...(permisos.tieneEnTodoElCentro(PERMISO_COLABORADOR_MANAGE) ? [NOTIFICACIONES] : []),
  ]);
}
