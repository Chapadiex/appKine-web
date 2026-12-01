import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

import { trasRestaurarSesion } from '../../core/guards/tras-restaurar-sesion';
import { SessionService } from '../../core/services/session.service';

/**
 * Las rutas del portal del paciente: con contexto activo de rol `PACIENTE`. Cualquier otra cuenta
 * vuelve a la raiz, donde la landing la manda a su inicio. Vive en el chunk del portal y no en
 * `core/` para no sumar a la carga inicial, que está en el tope.
 */
export const pacienteGuard: CanActivateFn = (_ruta, estado) => {
  const session = inject(SessionService);
  const router = inject(Router);
  return trasRestaurarSesion(estado, () =>
    session.esPaciente() ? true : router.createUrlTree(['/']),
  );
};
