import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

import { DiaDeLaSede } from '../services/dia-de-la-sede';
import { SessionService } from '../services/session.service';
import { PARAM_VOLVER_A, RUTA_LOGIN, RUTA_PORTAL, RUTA_SELECTOR_CONTEXTO } from '../models/rutas';
import { trasRestaurarSesion } from './tras-restaurar-sesion';

function esDelPortal(url: string): boolean {
  return (
    url === RUTA_PORTAL || url.startsWith(`${RUTA_PORTAL}/`) || url.startsWith(`${RUTA_PORTAL}?`)
  );
}

/**
 * Las rutas del portal del paciente: con contexto activo de rol `PACIENTE`. Cualquier otra cuenta
 * vuelve a la raiz, donde la landing la manda a su inicio.
 */
export const pacienteGuard: CanActivateFn = (_ruta, estado) => {
  const session = inject(SessionService);
  const router = inject(Router);
  return trasRestaurarSesion(estado, () =>
    session.esPaciente() ? true : router.createUrlTree(['/']),
  );
};

/**
 * Sesion sin contexto elegido, al selector de Organizacion + Consultorio (DP-02).
 *
 * <p>Con un token `pre_context` <b>ningun</b> endpoint de negocio responde: el backend
 * corta con `403 missing-tenant-context`. Sin este guard, la pantalla se montaria entera
 * para llenarse de errores.
 *
 * <p><b>Esto es UX, no seguridad.</b> El backend valida el alcance del token en cada
 * request; que aca se deje pasar o no cambia lo que ve el usuario, nunca lo que puede
 * hacer.
 *
 * <p>Se usa junto a `authGuard`, no en su lugar: cubre el caso anonimo por si alguien lo
 * monta solo, pero el orden natural en las rutas es `[authGuard, contextGuard]`.
 *
 * <p><b>Con contexto, dispara la carga de la zona de la sede</b> ({@link DiaDeLaSede#cargar}) y deja
 * pasar sin esperarla: es el "hoy" de negocio, y esperarla sumaria un round-trip en serie antes
 * de la primera pintura. Las pantallas se corrigen cuando llega.
 */
export const contextGuard: CanActivateFn = (_ruta, estado) => {
  const session = inject(SessionService);
  const router = inject(Router);
  // Se inyecta aca y no adentro de la decision: tras la restauracion corre fuera del contexto de
  // inyeccion.
  const diaDeLaSede = inject(DiaDeLaSede);

  return trasRestaurarSesion(estado, () => {
    const situacion = session.estado();

    if (situacion === 'activa') {
      // Un paciente no tiene nada que hacer en las pantallas del equipo: su lugar es el portal.
      if (session.esPaciente() && !esDelPortal(estado.url)) {
        return router.createUrlTree([RUTA_PORTAL]);
      }
      // Ya con el contexto resuelto por la restauracion; se dispara y no se espera.
      if (!session.esPaciente()) {
        diaDeLaSede.cargar();
      }
      return true;
    }

    if (situacion === 'anonimo') {
      return router.createUrlTree([RUTA_LOGIN], {
        queryParams: { [PARAM_VOLVER_A]: estado.url },
      });
    }

    // Autenticado pero sin contexto: se recuerda a donde queria ir para que el selector lo
    // devuelva ahi una vez que el token quede acotado.
    return router.createUrlTree([RUTA_SELECTOR_CONTEXTO], {
      queryParams: { [PARAM_VOLVER_A]: estado.url },
    });
  });
};
