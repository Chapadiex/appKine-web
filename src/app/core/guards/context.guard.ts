import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

import { DiaDeLaSede } from '../services/dia-de-la-sede';
import { SessionService } from '../services/session.service';
import { PARAM_VOLVER_A, RUTA_LOGIN, RUTA_SELECTOR_CONTEXTO } from '../models/rutas';
import { TenantContextStore } from '../services/tenant-context.store';
import { trasRestaurarSesion } from './tras-restaurar-sesion';

/** Unica pantalla que un contexto sin acceso por falta de pago puede abrir. */
const RUTA_SUSCRIPCION = '/organizacion/suscripcion';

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
  const tenant = inject(TenantContextStore);

  return trasRestaurarSesion(estado, () => {
    const situacion = session.estado();

    if (situacion === 'activa') {
      // Centro sin acceso por falta de pago: el contexto solo alcanza las operaciones de pago
      // (cualquier otra ruta responderia 404), asi que se lo confina a la pantalla de Suscripcion.
      if (tenant.soloPago() && !estado.url.startsWith(RUTA_SUSCRIPCION)) {
        return router.createUrlTree([RUTA_SUSCRIPCION]);
      }
      // Ya con el contexto resuelto por la restauracion; se dispara y no se espera.
      diaDeLaSede.cargar();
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
