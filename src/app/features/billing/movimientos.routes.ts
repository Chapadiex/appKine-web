import { Routes } from '@angular/router';

/**
 * `/movimientos` quedó dentro de la Caja diaria (08/12/2026): Caja y Movimientos son una sola
 * pantalla con una sola tabla. La ruta vieja redirige para no romper marcadores ni enlaces.
 */
export const routes: Routes = [{ path: '', redirectTo: '/caja', pathMatch: 'full' }];
