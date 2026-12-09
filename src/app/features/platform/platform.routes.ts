import { Routes } from '@angular/router';

import { ANCHO_AMPLIO, DATA_ANCHO } from '../../core/models/ancho-de-contenido';

/**
 * Consola de plataforma (AKINE-A-7). Se monta bajo `plataforma` desde `app.routes.ts`, que pone
 * `authGuard` y `platformAdminGuard`: ninguna de estas rutas pide contexto, porque quien las usa
 * no es miembro de ningun centro.
 */
export const routes: Routes = [
  {
    // Inicio de la consola (19/11/2026): estado general, lo que necesita atencion y la actividad.
    path: 'inicio',
    loadComponent: () =>
      import('./pages/inicio-de-plataforma/inicio-de-plataforma-page').then(
        (m) => m.InicioDePlataformaPage,
      ),
    title: 'AKINE - Inicio de la plataforma',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },
  {
    path: 'solicitudes',
    loadComponent: () =>
      import('./pages/solicitudes-catalogo/solicitudes-catalogo-page').then(
        (m) => m.SolicitudesCatalogoPage,
      ),
    title: 'AKINE - Solicitudes de catálogo',
    // Seis columnas con la de acciones: a 46rem "Revisar" queda detras del scroll horizontal.
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },
  {
    // Pedidos de prueba gratis de la landing (18/11/2026): nueve columnas con las acciones.
    path: 'pedidos-de-prueba',
    redirectTo: '/plataforma/bandeja?tipo=prueba',
  },
  {
    // Bandeja única de solicitudes de centros (01/12/2026): pedidos de prueba y cambios de plan.
    path: 'bandeja',
    loadComponent: () =>
      import('./pages/solicitudes-de-centros/solicitudes-de-centros-page').then(
        (m) => m.SolicitudesDeCentrosPage,
      ),
    title: 'AKINE - Solicitudes',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },
  {
    // Pedidos de cambio de plan de los centros (25/11/2026).
    path: 'cambios-de-plan',
    redirectTo: '/plataforma/bandeja?tipo=plan',
  },
  {
    // Pagos con Mercado Pago de los centros (27/11/2026).
    path: 'pagos',
    loadComponent: () => import('./pages/pagos/pagos-page').then((m) => m.PagosPage),
    title: 'AKINE - Pagos',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },
  {
    // Alta de un centro; con `?solicitud=<id>` aprueba un pedido de prueba.
    path: 'centros/nuevo',
    loadComponent: () =>
      import('./pages/alta-de-centro/alta-de-centro-page').then((m) => m.AltaDeCentroPage),
    title: 'AKINE - Dar de alta un centro',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },
  {
    path: 'suscripciones',
    loadComponent: () =>
      import('./pages/suscripcion-de-centro/suscripcion-de-centro-page').then(
        (m) => m.SuscripcionDeCentroPage,
      ),
    title: 'AKINE - Centros y suscripciones',
  },
  {
    // DP-43 (U-12): el catalogo global que los centros adoptan por copia.
    path: 'catalogo-financiadores',
    loadComponent: () =>
      import('./pages/catalogo-financiadores/catalogo-financiadores-page').then(
        (m) => m.CatalogoFinanciadoresPage,
      ),
    title: 'AKINE - Catálogo de financiadores',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },
  {
    // Consumo de IA de los clientes con IA integrada, mes por mes (F4).
    path: 'consumo-de-ia',
    loadComponent: () =>
      import('./pages/consumo-de-ia/consumo-de-ia-page').then((m) => m.ConsumoDeIaPage),
    title: 'AKINE - Consumo de IA',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },
  {
    // Historial completo de IA de un centro, paginado (F4).
    path: 'centros/:orgId/consumo-de-ia',
    loadComponent: () =>
      import('./pages/historial-de-ia/historial-de-ia-page').then((m) => m.HistorialDeIaPage),
    title: 'AKINE - Consumo de IA del centro',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },
  {
    // IA de un centro en pantalla propia (09/12/2026): antes era una pestaña del panel Gestionar.
    path: 'centros/:orgId/inteligencia-artificial',
    loadComponent: () =>
      import('./pages/ia-de-centro/ia-de-centro-page').then((m) => m.IaDeCentroPage),
    title: 'AKINE - Inteligencia artificial del centro',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },
  {
    // Precios de la suscripcion y descuentos por meses (27/11/2026, pago con Mercado Pago).
    path: 'precios',
    loadComponent: () => import('./pages/precios/precios-page').then((m) => m.PreciosPage),
    title: 'AKINE - Precios',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },
  {
    // Reporte de la plataforma en un solo tablero (01/12/2026).
    path: 'reportes',
    loadComponent: () =>
      import('./pages/reporte-de-plataforma/reporte-de-plataforma-page').then(
        (m) => m.ReporteDePlataformaPage,
      ),
    title: 'AKINE - Reportes',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },
  { path: '', pathMatch: 'full', redirectTo: 'inicio' },
];
