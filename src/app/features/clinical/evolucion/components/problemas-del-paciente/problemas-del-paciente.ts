import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';

import { Chips, OpcionChip } from '../../../../../shared/components/chips/chips';
import { HISTORIAL, ProblemaDelPaciente, casos } from '../../modelos/evolucion-vista';

/**
 * «Problema» (maqueta 10/12/2026, punto 2): un botón por problema —zona y lado—, primero el que se
 * está tratando, y «Historial completo» al final. Se queda quieto al cambiar de problema: es el
 * control fijo de la pestaña.
 */
@Component({
  selector: 'app-problemas-del-paciente',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chips],
  template: `
    <app-chips
      etiqueta="Problema"
      [opciones]="opciones()"
      [deseleccionable]="false"
      [valor]="elegido()"
      (valorChange)="elegir($event)"
    />
  `,
})
export class ProblemasDelPaciente {
  readonly problemas = input.required<readonly ProblemaDelPaciente[]>();
  /** Todos los casos de la historia, para el chip del historial. */
  readonly cantidadDeCasos = input.required<number>();
  /** La clave del problema elegido, o `HISTORIAL`. */
  readonly elegido = model<string | null>(null);

  protected readonly opciones = computed((): OpcionChip[] => [
    ...this.problemas().map((p) => ({
      valor: p.clave,
      etiqueta: `${p.nombre} · ${p.detalle}`,
    })),
    { valor: HISTORIAL, etiqueta: `Historial completo · ${casos(this.cantidadDeCasos())}` },
  ]);

  protected elegir(valor: string | readonly string[] | null): void {
    if (typeof valor === 'string') {
      this.elegido.set(valor);
    }
  }
}
