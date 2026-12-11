import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  RouterStateSnapshot,
  UrlTree,
  convertToParamMap,
  provideRouter,
} from '@angular/router';

import { ContratacionStore, ServicioContratable } from '../services/contratacion.store';
import { servicioContratadoGuard } from './servicio-contratado.guard';

/** Coberturas y órdenes son de KINESIOLOGIA: en un centro de solo actividades la API da 409. */
describe('servicioContratadoGuard', () => {
  let contratados: readonly ServicioContratable[];
  let enLectura: readonly ServicioContratable[];

  beforeEach(() => {
    contratados = [];
    enLectura = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: ContratacionStore,
          useValue: {
            tiene: (s: ServicioContratable) => contratados.includes(s),
            enLectura: (s: ServicioContratable) => enLectura.includes(s),
          },
        },
      ],
    });
  });

  function correr(params: Record<string, string>): boolean | UrlTree {
    const ruta = { paramMap: convertToParamMap(params) } as ActivatedRouteSnapshot;
    return TestBed.runInInjectionContext(() =>
      servicioContratadoGuard('KINESIOLOGIA')(ruta, {} as RouterStateSnapshot),
    ) as boolean | UrlTree;
  }

  it('sin el servicio vuelve a la ficha de la persona', () => {
    contratados = ['ACTIVIDADES'];
    const resultado = correr({ personaId: '96' });
    expect(resultado).toBeInstanceOf(UrlTree);
    expect((resultado as UrlTree).toString()).toBe('/pacientes/96');
  });

  it('fuera de una ficha, sin el servicio, va al inicio', () => {
    expect((correr({}) as UrlTree).toString()).toBe('/');
  });

  it('con el servicio contratado o en solo lectura deja pasar', () => {
    contratados = ['KINESIOLOGIA'];
    expect(correr({ personaId: '96' })).toBe(true);
    contratados = [];
    enLectura = ['KINESIOLOGIA'];
    expect(correr({ personaId: '96' })).toBe(true);
  });
});
