import { Route } from '@angular/router';

import { ObrasSocialesPage } from './pages/obras-sociales/obras-sociales-page';
import { EstadoDeCuentaDeFinanciadorPage } from './pages/estado-de-cuenta-de-financiador/estado-de-cuenta-de-financiador-page';
import { PresentacionDetallePage } from './pages/presentacion-detalle/presentacion-detalle-page';
import { PresentacionesPage } from './pages/presentaciones/presentaciones-page';
import { routes } from './presentaciones.routes';
import { routes as rutasDeLaApp } from '../../app.routes';

describe('Rutas de /presentaciones', () => {
  it('estan montadas en la app y cada una resuelve a su pantalla con guards', async () => {
    const montada = rutasDeLaApp.find((r) => r.path === 'presentaciones') as Route;
    // Montada con `children`, no `loadChildren` (AKINE-LCP): la tabla de rutas va en el bundle
    // inicial y solo las pantallas son perezosas.
    expect(montada.children).toBe(routes);

    const [listado, obrasSociales, estadoDeCuenta, detalle] = routes;
    expect(await (listado.loadComponent as () => Promise<unknown>)()).toBe(PresentacionesPage);
    expect(obrasSociales.path).toBe('obras-sociales');
    expect(await (obrasSociales.loadComponent as () => Promise<unknown>)()).toBe(ObrasSocialesPage);
    expect(obrasSociales.canActivate?.length).toBe(2);
    // El estado de cuenta va ANTES del detalle: si no, ':presentacionId' se queda con "obras-sociales".
    expect(estadoDeCuenta.path).toBe('obras-sociales/:financiadorId');
    expect(await (estadoDeCuenta.loadComponent as () => Promise<unknown>)()).toBe(
      EstadoDeCuentaDeFinanciadorPage,
    );
    expect(detalle.path).toBe(':presentacionId');
    expect(await (detalle.loadComponent as () => Promise<unknown>)()).toBe(PresentacionDetallePage);
    expect(listado.canActivate?.length).toBe(2);
    expect(estadoDeCuenta.canActivate?.length).toBe(2);
    expect(detalle.canActivate?.length).toBe(2);
  });
});
