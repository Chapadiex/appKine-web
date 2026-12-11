import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { conOrigen } from '../../../../../shared/navegacion/origen';
import { AntecedenteDelResumen } from '../../modelos-del-resumen';

/** «Antecedentes» del Resumen: «Tipo: texto» y «Ver todos» a la historia clínica, con origen. */
@Component({
  selector: 'app-antecedentes-del-resumen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  styleUrl: './antecedentes-del-resumen.css',
  template: `
    <section class="tarjeta" aria-labelledby="resumen-antecedentes">
      <div class="tarjeta__cabecera">
        <h2 id="resumen-antecedentes">Antecedentes</h2>
        <a [routerLink]="rutaDeLaHistoria()" [state]="estado()">Ver todos</a>
      </div>
      @if (antecedentes().length === 0) {
        <p class="antecedentes__vacio">Sin antecedentes registrados</p>
      } @else {
        <ul class="antecedentes__lista">
          @for (a of antecedentes(); track $index) {
            <li>
              <b>{{ a.tipo }}:</b>
              {{ a.texto }}
            </li>
          }
        </ul>
      }
    </section>
  `,
})
export class AntecedentesDelResumen {
  readonly antecedentes = input<readonly AntecedenteDelResumen[]>([]);
  readonly rutaDeLaHistoria = input<readonly (string | number)[]>([]);
  readonly urlDelResumen = input<string>('');

  protected estado() {
    return conOrigen('Volver al Resumen', this.urlDelResumen());
  }
}
