import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import { PlatformOrganizationResponse } from '../../../../api/generated/model/platform-organization-response';
import { ResumenContratado } from './bloques/resumen-contratado';
import { ResumenIa } from './bloques/resumen-ia';
import { ResumenOrganizacion } from './bloques/resumen-organizacion';
import { ResumenSuscripcion } from './bloques/resumen-suscripcion';
import { SeccionDelPanel } from './resumen-de-centro.model';

/**
 * El acordeón de un centro en el listado de suscripciones (09/12/2026): cuatro bloques de solo
 * lectura, cada uno con su propia lectura, así que si uno falla los demás se ven igual. No edita
 * nada: cada atajo pide abrir "Gestionar" en una pestaña y la página decide.
 */
@Component({
  selector: 'app-resumen-de-centro',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ResumenSuscripcion, ResumenContratado, ResumenIa, ResumenOrganizacion],
  template: `
    <div class="resumen-de-centro" data-testid="resumen-de-centro">
      <app-resumen-suscripcion
        [centro]="centro()"
        [idDelBloque]="prefijo() + '-suscripcion'"
        (irA)="irA.emit($event)"
      />
      <app-resumen-contratado
        [centro]="centro()"
        [idDelBloque]="prefijo() + '-contratado'"
        (irA)="irA.emit($event)"
      />
      <app-resumen-ia
        [centro]="centro()"
        [idDelBloque]="prefijo() + '-ia'"
        (irA)="irA.emit($event)"
      />
      <app-resumen-organizacion
        [centro]="centro()"
        [idDelBloque]="prefijo() + '-organizacion'"
        (irA)="irA.emit($event)"
      />
    </div>
  `,
  styles: `
    /* Los bloques son elementos propios (inline por defecto): en bloque, para que la grilla los
       estire y queden todos de la misma altura. El de la contratación dibuja dos bloques
       (Contratado y Topes del plan) con la misma lectura: su host no ocupa celda. */
    .resumen-de-centro > * {
      display: block;
      min-width: 0;
    }
    .resumen-de-centro > app-resumen-contratado {
      display: contents;
    }
    .resumen-de-centro {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: var(--esp-3);
    }
    @media (max-width: 75rem) {
      .resumen-de-centro {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
    }
    @media (max-width: 40rem) {
      .resumen-de-centro {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class ResumenDeCentro {
  readonly centro = input.required<PlatformOrganizationResponse>();
  readonly irA = output<SeccionDelPanel>();

  protected readonly prefijo = computed(() => `resumen-${this.centro().id ?? 'centro'}`);
}
