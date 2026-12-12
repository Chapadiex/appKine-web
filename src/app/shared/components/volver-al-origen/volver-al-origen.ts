import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router } from '@angular/router';

import {
  OrigenDeNavegacion,
  olvidarElOrigen,
  origenDeLaNavegacion,
  puedeVolverAtras,
} from '../../navegacion/origen';

/**
 * «← Volver a …» (maqueta del Resumen): un enlace discreto arriba del contenido que aparece solo si
 * se llegó a la pantalla tocando un enlace con origen (`conOrigen`). Entrando por una pestaña, por el
 * menú o recargando, no pinta nada.
 *
 * <p>Vuelve con el historial del navegador cuando la entrada anterior es el origen (así la pantalla
 * y el scroll quedan como estaban); si no, navega a la URL del origen. Se lee una vez, al crearse.
 */
@Component({
  selector: 'app-volver-al-origen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './volver-al-origen.css',
  template: `
    @if (origen; as o) {
      <button type="button" class="volver-al-origen" (click)="volver(o)">
        <span aria-hidden="true">←</span> {{ o.texto }}
      </button>
    }
  `,
})
export class VolverAlOrigen {
  private readonly router = inject(Router);
  private readonly ubicacion = inject(Location);

  /** Se lee al crearse: tocar el enlace o navegar no lo cambia. */
  protected readonly origen: OrigenDeNavegacion | null = this.leer();

  protected volver(origen: OrigenDeNavegacion): void {
    if (puedeVolverAtras()) {
      this.ubicacion.back();
    } else {
      this.router.navigateByUrl(origen.url).catch(() => undefined);
    }
  }

  private leer(): OrigenDeNavegacion | null {
    // La primera navegación de la sesión es una carga de cero (recarga o enlace directo): ahí el
    // origen, si el navegador conservó el estado, ya no vale.
    if (this.router.currentNavigation()?.id === 1) {
      olvidarElOrigen();
      return null;
    }
    return origenDeLaNavegacion();
  }
}
