import { Routes } from '@angular/router';

import { ANCHO_AMPLIO, DATA_ANCHO } from '../../core/models/ancho-de-contenido';
import { permissionGuard } from '../../core/guards/permission.guard';
import { PERMISO_CATALOGO_READ } from '../../core/models/permisos';

/**
 * Rutas de la feature `catalog` (catalogo clinico M06, etapa AKINE-02.05).
 *
 * <p>Se monta bajo `catalogo` desde `app.routes.ts` con `loadChildren`, segun ADR-0004.
 * <b>`authGuard` y `contextGuard` los pone la ruta padre</b> y valen para las cuatro de aca.
 *
 * <p><b>Las tres llevan `permissionGuard(PERMISO_CATALOGO_READ)`</b> (DP-36 / U-08): leer el
 * catalogo, sus vigencias y los pedidos de alta exige `catalogo:read`, que tiene todo el equipo
 * —que es quien consulta que practicas existen al registrar una sesion— y no el `PACIENTE`. Las
 * acciones de cada fila van detras de `*akinePermiso` con `catalogo:manage`. Las dos cosas son
 * UX; la autoridad sigue siendo el backend.
 *
 * <p><b>No hay `:orgId` en ninguna URL.</b> La organizacion es la del contexto de trabajo.
 * Un id en la URL seria un segundo lugar desde donde elegir tenant, y el unico que el token
 * acota es el del contexto.
 *
 * <p><b>Las estaticas van antes que la parametrica.</b> `:tipo` se comeria
 * `nomencladores/:id/vigencias` si estuviera primero.
 *
 * <p><b>Sin pedidos a la plataforma</b> (11/11/2026): el usuario saco la pantalla
 * `/catalogo/solicitudes` y todo camino hacia ella. El centro carga sus conceptos propios.
 */
export const routes: Routes = [
  {
    // Definiciones de medida del examen fisico y su sentido de mejora (M06, M31 RF-M31-003).
    path: 'mediciones',
    canActivate: [permissionGuard(PERMISO_CATALOGO_READ)],
    loadComponent: () => import('./pages/mediciones/mediciones-page').then((m) => m.MedicionesPage),
    title: 'AKINE - Medidas del examen físico',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },
  // Nomencladores y Especialidades salen de la pantalla (02/12/2026): sus rutas llevan a Practicas.
  // Las especialidades vienen precargadas y se eligen al dar de alta una practica.
  { path: 'especialidades', redirectTo: 'practicas', pathMatch: 'full' },
  { path: 'nomencladores', redirectTo: 'practicas', pathMatch: 'full' },
  { path: 'nomencladores/:nomencladorId/vigencias', redirectTo: 'practicas' },
  {
    path: ':tipo',
    canActivate: [permissionGuard(PERMISO_CATALOGO_READ)],
    loadComponent: () => import('./pages/catalogos/catalogos-page').then((m) => m.CatalogosPage),
    title: 'AKINE - Prácticas',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },
  {
    // Entrar a `/catalogo` a secas lleva a Practicas, la primera pestaña (02/12/2026).
    path: '',
    pathMatch: 'full',
    redirectTo: 'practicas',
  },
];
