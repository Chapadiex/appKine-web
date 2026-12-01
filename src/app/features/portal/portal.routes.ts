import { Routes } from '@angular/router';

import { pacienteGuard } from './paciente.guard';
import { PortalShell } from './shell/portal-shell';

/**
 * Pantallas del portal del paciente, debajo de su shell. Este archivo ya se carga diferido
 * (`loadChildren` en `app.routes.ts`), así que el shell puede importarse directo; cada pantalla
 * va igual en su propio chunk.
 */
export const rutasPortal: Routes = [
  {
    path: '',
    canActivate: [pacienteGuard],
    component: PortalShell,
    children: [
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () => import('./pages/inicio/inicio-page').then((m) => m.InicioPage),
        title: 'Mi portal',
      },
      {
        path: 'turnos',
        loadComponent: () => import('./pages/turnos/turnos-page').then((m) => m.TurnosPage),
        title: 'Mis turnos',
      },
      {
        path: 'reservar',
        loadComponent: () => import('./pages/reservar/reservar-page').then((m) => m.ReservarPage),
        title: 'Reservar turno',
      },
      {
        path: 'tratamiento',
        loadComponent: () =>
          import('./pages/tratamiento/tratamiento-page').then((m) => m.TratamientoPage),
        title: 'Mi tratamiento',
      },
      {
        path: 'clases',
        loadComponent: () => import('./pages/clases/clases-page').then((m) => m.ClasesPage),
        title: 'Mis clases',
      },
      {
        path: 'cuenta',
        loadComponent: () => import('./pages/mi-cuenta/mi-cuenta-page').then((m) => m.MiCuentaPage),
        title: 'Mi cuenta',
      },
    ],
  },
];
