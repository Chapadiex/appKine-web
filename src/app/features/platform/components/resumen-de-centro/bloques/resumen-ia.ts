import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';

import { PlatformOrganizationResponse } from '../../../../../api/generated/model/platform-organization-response';
import { BloqueDeResumen } from '../bloque-de-resumen';
import { LecturaDelBloque, SeccionDelPanel } from '../resumen-de-centro.model';

/** STUB: lo reemplaza el worker del bloque IA. */
@Component({
  selector: 'app-resumen-ia',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BloqueDeResumen],
  template: `
    <app-bloque-de-resumen
      titulo="IA"
      [idDelBloque]="idDelBloque()"
      [lectura]="lectura()"
      [atajo]="{ texto: 'Abrir Inteligencia artificial', seccion: 'ia', destacado: true }"
      (irA)="irA.emit($event)"
    />
  `,
})
export class ResumenIa {
  readonly centro = input.required<PlatformOrganizationResponse>();
  readonly idDelBloque = input.required<string>();
  readonly irA = output<SeccionDelPanel>();

  protected readonly lectura = signal<LecturaDelBloque>({ tipo: 'cargando' });
}
