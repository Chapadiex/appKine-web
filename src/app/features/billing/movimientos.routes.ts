import { Routes } from '@angular/router';

import { ANCHO_AMPLIO, DATA_ANCHO } from '../../core/models/ancho-de-contenido';
import { PERMISO_CAJA_OPERATE } from '../../core/models/permisos';
import { contextGuard } from '../../core/guards/context.guard';
import { permissionGuard } from '../../core/guards/permission.guard';

/**
 * Movimientos de la sede: la lista única de todo lo que movió plata y el lugar para registrar un
 * ingreso o un egreso. Se monta bajo `/movimientos` desde `app.routes.ts`; `authGuard` lo pone la
 * ruta padre.
 *
 * <p>`permissionGuard(caja:operate)`: es el permiso que el backend exige para leer los movimientos.
 * El guard es UX: el backend rechaza igual.
 */
export const routes: Routes = [
  {
    path: '',
    canActivate: [contextGuard, permissionGuard(PERMISO_CAJA_OPERATE)],
    loadComponent: () =>
      import('./pages/movimientos/movimientos-page').then((m) => m.MovimientosPage),
    title: 'AKINE - Movimientos',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },
];
