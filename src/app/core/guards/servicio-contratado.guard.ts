import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

import { ContratacionStore, ServicioContratable } from '../services/contratacion.store';

/**
 * Deja entrar solo si el centro tiene el servicio contratado o en solo lectura, la misma regla con
 * la que el menú filtra sus entradas (`servicio` en `secciones.ts`). La API responde 409
 * `feature-not-available` a cualquier pedido de un servicio que el centro no tiene
 * (`ServicioContratadoInterceptor`), incluidas las lecturas.
 *
 * <p>Sin el servicio vuelve a la ficha de la persona si la ruta cuelga de una, y si no al inicio.
 * Mientras la contratación no se leyó, {@link ContratacionStore.tiene} responde que sí: deja pasar,
 * como el menú, y la pantalla muestra el 409 del servidor. Es UX: la autoridad es la API.
 */
export function servicioContratadoGuard(servicio: ServicioContratable): CanActivateFn {
  return (ruta) => {
    const contratacion = inject(ContratacionStore);
    if (contratacion.tiene(servicio) || contratacion.enLectura(servicio)) {
      return true;
    }
    const personaId = ruta.paramMap.get('personaId');
    return inject(Router).parseUrl(personaId === null ? '/' : `/pacientes/${personaId}`);
  };
}
