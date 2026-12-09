import { Route, Router, UrlTree, provideRouter } from '@angular/router';
import { TestBed } from '@angular/core/testing';

import { EgresoDetallePage } from './pages/egreso-detalle/egreso-detalle-page';
import { LiquidacionDeHonorariosPage } from './pages/liquidacion-de-honorarios/liquidacion-de-honorarios-page';
import { LiquidacionDetallePage } from './pages/liquidacion-detalle/liquidacion-detalle-page';
import { routes } from './egresos.routes';
import { routes as rutasDeLaApp } from '../../app.routes';
import { SECCIONES } from '../../layout/navegacion-principal/secciones';

describe('Rutas de /egresos', () => {
  it('estan montadas en la app, con guards, y el menu ya no tiene Egresos por pagar', async () => {
    const montada = rutasDeLaApp.find((r) => r.path === 'egresos') as Route;
    expect(montada.children).toBe(routes);

    const [listado, honorarios, liquidacion, detalle] = routes;
    // Egresos por pagar es una pestaña de la Caja desde el 08/12/2026: la ruta vieja redirige.
    TestBed.resetTestingModule().configureTestingModule({ providers: [provideRouter([])] });
    const destino = TestBed.runInInjectionContext(() => (listado.redirectTo as () => UrlTree)());
    expect(TestBed.inject(Router).serializeUrl(destino)).toBe('/caja?vista=por-pagar');
    // Las de honorarios van antes de `:egresoId`, que si no las tomaria por un id.
    expect(honorarios.path).toBe('honorarios');
    expect(await (honorarios.loadComponent as () => Promise<unknown>)()).toBe(
      LiquidacionDeHonorariosPage,
    );
    expect(liquidacion.path).toBe('honorarios/liquidaciones/:liquidacionId');
    expect(await (liquidacion.loadComponent as () => Promise<unknown>)()).toBe(
      LiquidacionDetallePage,
    );
    expect(detalle.path).toBe(':egresoId');
    expect(await (detalle.loadComponent as () => Promise<unknown>)()).toBe(EgresoDetallePage);
    for (const ruta of routes.slice(1)) {
      expect(ruta.canActivate?.length).toBe(2);
    }

    expect(SECCIONES.find((s) => s.ruta === '/egresos')).toBeUndefined();
    expect(SECCIONES.find((s) => s.ruta === '/caja')?.permisos).toEqual(['caja:operate']);
  });
});
