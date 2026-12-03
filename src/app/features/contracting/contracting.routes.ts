import { Routes } from '@angular/router';

import { ANCHO_AMPLIO, DATA_ANCHO } from '../../core/models/ancho-de-contenido';
import { contextGuard } from '../../core/guards/context.guard';
import { permissionGuard } from '../../core/guards/permission.guard';
import { PERMISO_CONVENIO_MANAGE, PERMISO_CONVENIO_READ } from '../../core/models/permisos';

/**
 * Rutas de la feature `contracting` (M15 y M16, etapas AKINE-03.03 y AKINE-03.05).
 *
 * <p>Se monta bajo `contratacion` desde `app.routes.ts` con `loadChildren`, segun ADR-0004.
 * <b>`authGuard` lo pone la ruta padre</b> y vale para las cinco: ninguna tiene sentido sin
 * sesion.
 *
 * <h2>`contextGuard` va en las cinco, y en dos de ellas no era obvio</h2>
 *
 * <p>Los convenios y los aranceles son de una <b>sede</b>: su URL empieza en
 * `/consultorios/{cid}` y sin sede no se puede ni armar la peticion. Hasta ahi no hay nada que
 * decidir.
 *
 * <p>El financiador y sus planes son de la <b>organizacion</b>, asi que en teoria alcanzaria con
 * tener una elegida. Se exige el contexto completo igual, por el mismo motivo que el padron de
 * personas: las mutaciones evaluan `convenio:manage` <b>con la sede del contexto</b> —lo declara
 * el registro de cierre de 03.03— y sin sede el backend responde 403 a cada boton. La pantalla
 * quedaria en modo solo-lectura sin poder explicar por que, que es peor que mandar al selector
 * una vez.
 *
 * <p><b>Las seis llevan `permissionGuard(PERMISO_CONVENIO_READ)`</b> (DP-36 / U-07): toda lectura
 * de `contracting` exige `convenio:read`, que tiene el personal —recepcion incluida, que es
 * quien necesita saber cuanto cobrar— y no el `PACIENTE`. No es `convenio:manage`: ese gobierna
 * las <b>acciones</b>, que van detras de `*akinePermiso`. Las dos cosas son UX; la autoridad
 * sigue siendo el backend.
 *
 * <h2>Por que las jerarquias cuelgan de su padre y no son rutas sueltas</h2>
 *
 * <p>`convenios/:convenioId/aranceles` sigue el
 * precedente de `ofertas/:ofertaId/habilitaciones`: un
 * arancel no existe sin su convenio —la vigencia del arancel tiene que estar contenida en la del
 * convenio—, asi que la URL tiene que poder compartirse con el padre puesto. Una pantalla de
 * "planes" suelta obligaria a elegir el financiador de nuevo en cada visita.
 *
 * <p><b>No hay `:orgId` ni `:consultorioId` en ninguna URL.</b> El tenant es el del contexto de
 * trabajo. Un id en la URL seria un segundo lugar desde donde elegir tenant, y el unico que el
 * token acota es el del contexto. Los ids que si estan —financiador, convenio— identifican una
 * fila dentro de ese tenant, que es otra cosa.
 *
 * <p>Las cinco piden <b>ancho amplio</b>: la grilla de aranceles tiene los tres importes, las dos
 * fechas de vigencia, el estado y las acciones, y a 46rem de ancho de lectura "Dar de baja" queda
 * detras del scroll horizontal, que para el usuario es lo mismo que no existir.
 */
export const routes: Routes = [
  {
    path: 'financiadores',
    canActivate: [contextGuard, permissionGuard(PERMISO_CONVENIO_READ)],
    loadComponent: () =>
      import('./pages/financiadores/financiadores-page').then((m) => m.FinanciadoresPage),
    title: 'AKINE - Obras sociales y planes',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },
  {
    // DP-43 (U-12): agregar al centro una entrada del catalogo global. Va antes de la ruta con
    // parametro para que "catalogo" no se lea como un `financiadorId`.
    path: 'financiadores/catalogo',
    canActivate: [contextGuard, permissionGuard(PERMISO_CONVENIO_READ)],
    loadComponent: () =>
      import('./pages/catalogo-de-financiadores/catalogo-de-financiadores-page').then(
        (m) => m.CatalogoDeFinanciadoresPage,
      ),
    title: 'AKINE - Catálogo de financiadores',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },
  {
    // REQ aranceles, coberturas y coseguro: arancel por práctica, reglas de cada obra social y el
    // coseguro que resulta, en una sola pantalla.
    path: 'coberturas',
    canActivate: [contextGuard, permissionGuard(PERMISO_CONVENIO_READ)],
    loadComponent: () => import('./pages/coberturas/coberturas-page').then((m) => m.CoberturasPage),
    title: 'AKINE - Aranceles y coseguro',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },
  {
    // Aranceles en lote (02/12/2026): todas las prácticas del catálogo con su arancel.
    path: 'coberturas/aranceles',
    canActivate: [contextGuard, permissionGuard(PERMISO_CONVENIO_MANAGE)],
    loadComponent: () =>
      import('./pages/carga-de-aranceles/carga-de-aranceles-page').then(
        (m) => m.CargaDeArancelesPage,
      ),
    title: 'AKINE - Cargar aranceles',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },
  {
    // Carga masiva (02/12/2026): una obra social, sus planes y varias prácticas de una vez.
    path: 'coberturas/carga-masiva',
    canActivate: [contextGuard, permissionGuard(PERMISO_CONVENIO_MANAGE)],
    loadComponent: () =>
      import('./pages/carga-masiva-de-coberturas/carga-masiva-de-coberturas-page').then(
        (m) => m.CargaMasivaDeCoberturasPage,
      ),
    title: 'AKINE - Carga masiva de coberturas',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },
  {
    path: 'convenios/:convenioId/aranceles',
    canActivate: [contextGuard, permissionGuard(PERMISO_CONVENIO_READ)],
    loadComponent: () =>
      import('./pages/aranceles-del-convenio/aranceles-del-convenio-page').then(
        (m) => m.ArancelesDelConvenioPage,
      ),
    title: 'AKINE - Aranceles del convenio',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },
  {
    path: 'convenios/:convenioId/aranceles/importar',
    canActivate: [contextGuard, permissionGuard(PERMISO_CONVENIO_READ)],
    loadComponent: () =>
      import('./pages/importar-aranceles/importar-aranceles-page').then(
        (m) => m.ImportarArancelesPage,
      ),
    title: 'AKINE - Importar aranceles',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },
  {
    // Entrar a `/contratacion` a secas cae en los financiadores (22/11/2026): desde que lo que
    // paga la obra social se carga en el plan, no hay pantalla de convenios por sede. Los
    // aranceles siguen colgando de `convenios/:convenioId`, que es el convenio del plan.
    path: '',
    pathMatch: 'full',
    redirectTo: 'financiadores',
  },
];
