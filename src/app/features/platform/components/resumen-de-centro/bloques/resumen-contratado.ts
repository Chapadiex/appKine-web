import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';

import { PlatformOrganizationResponse } from '../../../../../api/generated/model/platform-organization-response';
import { BloqueDeResumen } from '../bloque-de-resumen';
import { LecturaDelBloque, SeccionDelPanel } from '../resumen-de-centro.model';

/** STUB: lo reemplaza el worker del bloque Contratado. */
@Component({
  selector: 'app-resumen-contratado',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BloqueDeResumen],
  template: `
    <app-bloque-de-resumen
      titulo="Contratado"
      [idDelBloque]="idDelBloque()"
      [lectura]="lectura()"
      [atajo]="{ texto: 'Cambiar la contratación', seccion: 'suscripcion' }"
      (irA)="irA.emit($event)"
    />
  `,
})
export class ResumenContratado {
  readonly centro = input.required<PlatformOrganizationResponse>();
  readonly idDelBloque = input.required<string>();
  readonly irA = output<SeccionDelPanel>();

  protected readonly lectura = signal<LecturaDelBloque>({ tipo: 'cargando' });
}
