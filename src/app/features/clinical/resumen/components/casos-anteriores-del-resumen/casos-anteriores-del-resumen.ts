import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { conOrigen } from '../../../../../shared/navegacion/origen';
import { CasoAnteriorDelResumen } from '../../modelos-del-resumen';

const MAXIMO_VISIBLE = 2;

/**
 * «Casos anteriores» del Resumen: los 2 más recientes, cada uno un renglón-enlace a su página, y un
 * chip «+N» junto al título si hay más, que abre la historia clínica. Sin casos cerrados, la
 * tarjeta no se pinta.
 */
@Component({
  selector: 'app-casos-anteriores-del-resumen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  styleUrl: './casos-anteriores-del-resumen.css',
  template: `
    @if (casos().length > 0) {
      <section class="tarjeta" aria-labelledby="resumen-casos-anteriores">
        <div class="tarjeta__cabecera">
          <h2 id="resumen-casos-anteriores">Casos anteriores</h2>
          @if (restantes() > 0) {
            <a
              class="casos__mas"
              [routerLink]="rutaDeLaHistoria()"
              [state]="estado()"
              [attr.aria-label]="
                'Ver ' + restantes() + ' casos anteriores más en la historia clínica'
              "
              >+{{ restantes() }}</a
            >
          }
        </div>
        <ul class="casos__lista">
          @for (caso of visibles(); track caso.casoId) {
            <li>
              <a class="casos__renglon" [routerLink]="caso.ruta" [state]="estado()">
                <span class="casos__texto">
                  <b>{{ caso.zona }}</b>
                  <span class="casos__detalle"
                    >{{ caso.desde }} → {{ caso.hasta }} · {{ caso.sesiones }} sesiones ·
                    {{ caso.cierre }}</span
                  >
                </span>
                <span class="casos__ir" aria-hidden="true">›</span>
              </a>
            </li>
          }
        </ul>
      </section>
    }
  `,
})
export class CasosAnterioresDelResumen {
  readonly casos = input<readonly CasoAnteriorDelResumen[]>([]);
  readonly rutaDeLaHistoria = input<readonly (string | number)[]>([]);
  readonly urlDelResumen = input<string>('');

  protected readonly visibles = computed(() => this.casos().slice(0, MAXIMO_VISIBLE));
  protected readonly restantes = computed(() => Math.max(0, this.casos().length - MAXIMO_VISIBLE));

  protected estado() {
    return conOrigen('Volver al Resumen', this.urlDelResumen());
  }
}
