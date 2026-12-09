import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  TemplateRef,
  inject,
  input,
  viewChild,
} from '@angular/core';

import { CabeceraDeFichaFijaStore } from '../../../core/services/cabecera-de-ficha-fija.store';
import type { ModeloDeCabeceraDeFicha } from './cabecera-de-ficha-vista';

/**
 * La banda de la ficha, vista desde la pantalla (09/12/2026).
 *
 * <p>No dibuja nada en su lugar: le presta el modelo, el titulo y lo proyectado a la banda fija
 * que dibuja el layout raiz (ver {@link CabeceraDeFichaFijaStore}). Asi la banda no se rearma al cambiar
 * de pestana y las pestanas quedan siempre a la misma altura. La pantalla la usa igual que antes:
 *
 * <pre>
 * &lt;app-cabecera-de-ficha [modelo]="cabecera()" titulo="Coberturas"&gt;
 *   &lt;app-ayuda titulo="Sobre esta pantalla"&gt;…&lt;/app-ayuda&gt;
 *   &lt;a class="enlace" …&gt;Una accion&lt;/a&gt;
 * &lt;/app-cabecera-de-ficha&gt;
 * </pre>
 *
 * <p><b>Dos ranuras.</b> `app-ayuda` va pegada al nombre (el "?"); el resto, a la derecha.
 *
 * <p><b>Una por pantalla, y fuera de un `@if` si se puede.</b> Se anota al construirse: arriba de
 * todo en la plantilla se construye junto con la pantalla y la banda ni se entera del cambio.
 */
@Component({
  selector: 'app-cabecera-de-ficha',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-template #ayuda><ng-content select="app-ayuda, akine-ayuda" /></ng-template>
    <ng-template #acciones>
      <ng-content select="[cabeceraAcciones]" />
      <ng-content />
    </ng-template>
  `,
  host: { hidden: '' },
})
export class CabeceraDeFicha {
  // Sin `required`: la banda lo lee apenas se anota, antes de que lleguen los inputs.
  readonly modelo = input<ModeloDeCabeceraDeFicha | null>(null);

  /** El titulo de la seccion en una pantalla hermana. Sin el, el titulo es el de la ficha. */
  readonly titulo = input<string | null>(null);

  private readonly ayuda = viewChild('ayuda', { read: TemplateRef });
  private readonly acciones = viewChild('acciones', { read: TemplateRef });

  constructor() {
    const borrar = inject(CabeceraDeFichaFijaStore).prestar({
      modelo: this.modelo,
      titulo: this.titulo,
      ayuda: this.ayuda,
      acciones: this.acciones,
    });
    inject(DestroyRef).onDestroy(borrar);
  }
}
