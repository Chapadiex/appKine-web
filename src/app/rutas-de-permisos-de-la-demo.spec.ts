import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  CanActivateFn,
  Route,
  RouterStateSnapshot,
  UrlTree,
  provideRouter,
} from '@angular/router';

import { contextGuard } from './core/guards/context.guard';
import { RUTA_SIN_PERMISO } from './core/models/rutas';
import { PermissionsStore } from './core/services/permissions.store';
import { SessionService } from './core/services/session.service';
import { routes as rutasClinicas } from './features/clinical/clinical.routes';
import { routes as rutasDeOffering } from './features/offering/offering.routes';
import { routes as rutasDeOrganizacion } from './features/organization/organization.routes';

/**
 * Guards de las pantallas que la web ofrecía y la API negaba (correcciones de la demo, 10/12/2026).
 *
 * <p>Cada ruta pide lo mismo que su endpoint: suscripción `tenant:read`, honorarios por clase
 * `consultorio:manage` de la sede, notificaciones `colaborador:manage` y política de enmienda
 * `consultorio:manage`, estas dos de todo el centro. Se corren los guards reales (salvo
 * `contextGuard`) y se mira a dónde empujan: son UX, la API rechaza igual.
 */
type Caso = 'sinNada' | 'deLaSede' | 'delCentro';

/** Permisos de cada caso: los de la sede no incluyen los de todo el centro. */
const PERMISOS: Record<Caso, { sede: readonly string[]; centro: readonly string[] }> = {
  sinNada: { sede: [], centro: [] },
  deLaSede: { sede: ['consultorio:manage', 'colaborador:manage'], centro: [] },
  delCentro: {
    sede: ['tenant:read', 'consultorio:manage', 'colaborador:manage'],
    centro: ['tenant:read', 'consultorio:manage', 'colaborador:manage'],
  },
};

function hija(rutas: readonly Route[], path: string): Route {
  const ruta = rutas.find((r) => r.path === path);
  if (ruta === undefined) throw new Error(`No existe la ruta '${path}'`);
  return ruta;
}

const RUTAS: readonly { url: string; ruta: Route; entran: readonly Caso[] }[] = [
  {
    url: '/organizacion/suscripcion',
    ruta: hija(rutasDeOrganizacion, 'suscripcion'),
    entran: ['delCentro'],
  },
  {
    url: '/servicios/ofertas/9/honorarios',
    ruta: hija(rutasDeOffering, 'ofertas/:ofertaId/honorarios'),
    entran: ['deLaSede', 'delCentro'],
  },
  {
    url: '/organizacion/colaboradores/notificaciones',
    ruta: hija(rutasDeOrganizacion, 'colaboradores/notificaciones'),
    entran: ['delCentro'],
  },
  {
    url: '/organizacion/colaboradores/invitaciones',
    ruta: hija(rutasDeOrganizacion, 'colaboradores/invitaciones'),
    entran: ['deLaSede', 'delCentro'],
  },
  {
    url: '/atencion/politica-de-enmienda',
    ruta: hija(rutasClinicas, 'politica-de-enmienda'),
    entran: ['delCentro'],
  },
];

describe('Guards de las pantallas con permiso de la demo', () => {
  let caso: Caso;

  beforeEach(() => {
    caso = 'sinNada';
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: SessionService,
          useValue: { estado: () => 'activa', restaurando: () => false, esPaciente: () => false },
        },
        {
          provide: PermissionsStore,
          useValue: {
            cargados: () => true,
            tieneAlguno: (...pedidos: string[]) =>
              pedidos.some((p) => PERMISOS[caso].sede.includes(p)),
            tieneEnTodoElCentro: (p: string) => PERMISOS[caso].centro.includes(p),
          },
        },
      ],
    });
  });

  for (const actual of Object.keys(PERMISOS) as Caso[]) {
    it(`${actual}: entra a lo que su permiso alcanza y lo demás termina en /sin-permiso`, () => {
      caso = actual;
      for (const { url, ruta, entran } of RUTAS) {
        const resultado = decidir(ruta, url);
        if (entran.includes(actual)) {
          expect(resultado, `${actual} entra a ${url}`).toBe(true);
        } else {
          expect(resultado, `${actual} no entra a ${url}`).toBeInstanceOf(UrlTree);
          expect((resultado as UrlTree).toString()).toBe(RUTA_SIN_PERMISO);
        }
      }
    });
  }

  /** Corre los guards de permiso de la ruta en orden, sin `contextGuard`. */
  function decidir(ruta: Route, url: string): boolean | UrlTree {
    const guards = (ruta.canActivate ?? []).filter((g) => g !== contextGuard) as CanActivateFn[];
    for (const guard of guards) {
      const resultado = TestBed.runInInjectionContext(() =>
        guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
      );
      if (resultado !== true) return resultado as boolean | UrlTree;
    }
    return true;
  }
});
