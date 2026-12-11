import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Icono } from '../../../../../shared/components/icono/icono';
import { conOrigen } from '../../../../../shared/navegacion/origen';
import { ItemParaHoyDelResumen } from '../../modelos-del-resumen';

/**
 * «Para hoy» del Resumen (maqueta 11/12/2026): cada pendiente es un renglón-enlace completo a su
 * destino, con «Volver al Resumen». En ámbar y con ícono lo que pide hacer algo; el resto, punto
 * neutro. La tarjeta termina donde termina su contenido.
 */
@Component({
  selector: 'app-para-hoy-del-resumen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Icono],
  styleUrl: './para-hoy-del-resumen.css',
  template: `
    <section class="tarjeta" aria-labelledby="resumen-para-hoy">
      <h2 id="resumen-para-hoy">Para hoy</h2>
      @if (items().length === 0) {
        <p class="para-hoy__vacio">Nada pendiente.</p>
      } @else {
        <ul class="para-hoy__lista">
          @for (item of items(); track $index) {
            <li>
              <a
                class="para-hoy__renglon"
                [class.para-hoy__renglon--accion]="item.requiereAccion"
                [routerLink]="item.ruta"
                [queryParams]="item.query"
                [state]="estado()"
              >
                @if (item.requiereAccion) {
                  <app-icono class="para-hoy__icono" nombre="advertencia" />
                  <span class="visualmente-oculto">Pide hacer algo: </span>
                } @else {
                  <span class="para-hoy__punto" aria-hidden="true"></span>
                }
                <span class="para-hoy__texto">{{ item.texto }}</span>
                <span class="para-hoy__ir" aria-hidden="true">›</span>
              </a>
            </li>
          }
        </ul>
      }
    </section>
  `,
})
export class ParaHoyDelResumen {
  readonly items = input<readonly ItemParaHoyDelResumen[]>([]);
  /** URL del Resumen, a la que vuelve el «Volver al Resumen» del destino. */
  readonly urlDelResumen = input<string>('');

  protected estado() {
    return conOrigen('Volver al Resumen', this.urlDelResumen());
  }
}
