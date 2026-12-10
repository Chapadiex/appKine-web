import { ChangeDetectionStrategy, Component, inject } from '@angular/core';

import { CabeceraDeFichaFijaStore } from '../../core/services/cabecera-de-ficha-fija.store';
import { CabeceraDeFichaVista } from '../../shared/components/cabecera-de-ficha/cabecera-de-ficha-vista';

/**
 * La banda de la ficha de una persona, montada en el layout raiz arriba del `router-outlet`
 * (09/12/2026). Sobrevive a la navegacion entre las pestanas de la ficha, asi la banda no se
 * rearma ni cambia de altura al pasar de una a otra. La pantalla le presta lo suyo con
 * `app-cabecera-de-ficha` (ver `CabeceraDeFichaFija` en `core/services`).
 *
 * <p>Llega en su propio chunk, como el resto del layout diferido: la carga inicial esta al borde
 * de su presupuesto.
 */
@Component({
  selector: 'app-cabecera-de-ficha-fija',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CabeceraDeFichaVista],
  template: `
    @let pantalla = fija.actual();
    @if (fija.modelo(); as modelo) {
      <app-cabecera-de-ficha-vista
        [modelo]="modelo"
        [titulo]="pantalla?.titulo() ?? null"
        [ayuda]="pantalla?.ayuda() ?? null"
        [acciones]="pantalla?.acciones() ?? null"
      />
    }
  `,
  // En `styles` y no en `host: { style }`: el <style> del componente lleva el nonce de la CSP, y un
  // atributo style estatico lo bloquea `style-src 'self' 'nonce-…'` (D1, 10/12/2026).
  styles: `
    :host {
      display: contents;
    }
  `,
})
export class CabeceraDeFichaFija {
  protected readonly fija = inject(CabeceraDeFichaFijaStore);
}
