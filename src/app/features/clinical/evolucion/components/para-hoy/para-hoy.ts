import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { Icono } from '../../../../../shared/components/icono/icono';
import { EvolucionDelCasoItemParaHoy } from '../../../../../api/generated/model/evolucion-del-caso-item-para-hoy';

/**
 * «Para hoy» (maqueta 10/12/2026, punto 1): una línea fija con la tendencia del dolor, la sesión
 * del plan, las autorizaciones, la reevaluación y el turno de hoy. Los textos y qué pide hacer algo
 * los decide el servidor; acá solo va en ámbar, con su ícono, lo que tiene `requiereAccion`.
 */
@Component({
  selector: 'app-para-hoy',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icono],
  styleUrl: './para-hoy.css',
  template: `
    @if (items().length > 0) {
      <section class="para-hoy" aria-labelledby="para-hoy-titulo">
        <h2 id="para-hoy-titulo" class="para-hoy__titulo">Para hoy</h2>
        <ul class="para-hoy__lista">
          @for (item of items(); track $index) {
            <li class="para-hoy__item" [class.para-hoy__item--accion]="item.requiereAccion">
              @if (item.requiereAccion) {
                <app-icono nombre="advertencia" />
                <span class="visualmente-oculto">Pide hacer algo: </span>
              }
              {{ item.texto }}
            </li>
          }
        </ul>
      </section>
    }
  `,
})
export class ParaHoy {
  readonly items = input<readonly EvolucionDelCasoItemParaHoy[]>([]);
}
