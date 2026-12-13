import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { LineaDeTurnoDelResumen } from '../../../../../core/resumen-clinico/resumen-clinico';

/**
 * El turno del paciente como una línea dentro de la tarjeta del caso (maqueta del 12/12/2026):
 * «Próximo turno: jue 17/12 · 15:30 · Ver el turno», o «Sin turno próximo». Es un componente y no
 * un `ng-template` porque `NgTemplateOutlet` arrastra código al bundle inicial, que está al límite.
 */
@Component({
  selector: 'app-linea-de-turno',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (turno(); as t) {
      <p class="turno" [class.recien]="t.tipo === 'turno' && t.recien">
        @switch (t.tipo) {
          @case ('turno') {
            <span class="suave">{{ t.rotulo }}:</span>{{ ' ' }}<b class="cuando">{{ cuando() }}</b>
            @if (t.nuevo) {
              <span class="marca-nuevo">Nuevo</span>
            }
            ·
            <button type="button" class="enlace" (click)="alVerElTurno()()">Ver el turno</button>
          }
          @case ('sin-turno') {
            <span class="suave">Sin turno próximo</span>
          }
          @case ('error') {
            <span class="suave">No pudimos leer los turnos.</span>
          }
        }
      </p>
    }
  `,
  styleUrl: '../../../../../shared/styles/en-vivo.css',
  styles: `
    :host {
      display: block;
    }
    .turno {
      margin: var(--esp-3) 0 0;
      font-size: var(--tipo-sm);
    }
    .cuando {
      font-variant-numeric: tabular-nums;
    }
    .suave {
      color: var(--color-texto-suave);
    }
    /* Abre el panel del turno (no navega): un botón que se ve como los enlaces vecinos. */
    button.enlace {
      border: 0;
      padding: 0;
      background: none;
      font: inherit;
      text-decoration: underline;
      cursor: pointer;
    }
  `,
})
export class LineaDeTurno {
  readonly turno = input<LineaDeTurnoDelResumen | undefined>(undefined);
  readonly alVerElTurno = input<() => void>(() => undefined);

  /** «Hoy · 15:30» ya dice «Turno de hoy»: queda la hora; el resto va con minúscula. */
  protected readonly cuando = computed(() => {
    const t = this.turno();
    if (t?.tipo !== 'turno') {
      return '';
    }
    const sinHoy = t.cuando.replace(/^Hoy · /, '');
    return sinHoy.charAt(0).toLowerCase() + sinHoy.slice(1);
  });
}
