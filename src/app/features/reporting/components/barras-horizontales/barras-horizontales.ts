import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { BarraHorizontal, TEXTO_EN_CERO } from '../../models/vista-de-reporte';

/**
 * Barras horizontales para comparar cosas del mismo tipo (lo que debe cada obra social, los
 * creditos vendidos contra los usados). Una fila por cosa: nombre, barra y el numero escrito.
 *
 * <p>Es una lista: el numero de cada fila esta escrito, la barra solo ayuda a comparar y queda
 * oculta para el lector de pantalla. El largo es relativo a la fila mas grande; no suma nada.
 */
@Component({
  selector: 'app-barras-horizontales',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h3 class="bloque__titulo">{{ titulo() }}</h3>
    @if (enCero()) {
      <p class="estado estado--vacio">{{ textoEnCero() }}</p>
    } @else {
      <ul class="barras-h">
        @for (fila of filas(); track $index) {
          <li class="barras-h__fila">
            <span class="barras-h__nombre">{{ fila.etiqueta }}</span>
            <span class="barras-h__carril" aria-hidden="true">
              <span class="barras-h__barra" [style.width.%]="fila.largo"></span>
            </span>
            <b class="barras-h__valor">{{ fila.texto }}</b>
          </li>
        }
      </ul>
    }
  `,
  styles: `
    .bloque__titulo {
      margin: 0;
      font-size: var(--tipo-md);
      font-weight: var(--peso-semi);
    }

    :host {
      display: flex;
      flex-direction: column;
      gap: var(--esp-4);
      max-width: 52rem;
    }

    .barras-h {
      display: flex;
      flex-direction: column;
      gap: var(--esp-4);
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .barras-h__fila {
      display: grid;
      grid-template-columns: minmax(0, 15rem) minmax(4rem, 1fr) minmax(max-content, 8rem);
      gap: var(--esp-5);
      align-items: center;
      font-size: var(--tipo-sm);
    }

    .barras-h__nombre {
      overflow-wrap: anywhere;
    }

    .barras-h__carril {
      height: 1.125rem;
      border-radius: var(--radio-sm);
      background: var(--color-superficie-secundaria);
    }

    .barras-h__barra {
      display: block;
      height: 100%;
      border-radius: var(--radio-sm);
      background: var(--color-accion-fondo);
    }

    .barras-h__valor {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    @media (max-width: 30rem) {
      .barras-h__fila {
        grid-template-columns: minmax(0, 1fr) max-content;
      }

      .barras-h__carril {
        grid-column: 1 / -1;
        grid-row: 2;
      }
    }
  `,
})
export class BarrasHorizontales {
  readonly titulo = input.required<string>();
  readonly barras = input.required<readonly BarraHorizontal[]>();
  /** Lo que se lee si no hay filas o todas dan cero: no se dibujan barras vacías. */
  readonly textoEnCero = input(TEXTO_EN_CERO);

  protected readonly enCero = computed(() => this.barras().every((b) => b.valor === 0));

  protected readonly filas = computed(() => {
    const mayor = Math.max(0, ...this.barras().map((b) => b.valor)) || 1;
    return this.barras().map((b) => ({
      ...b,
      // Una barra con algo nunca queda invisible: al menos un 1 %.
      largo: b.valor > 0 ? Math.max(1, (b.valor / mayor) * 100) : 0,
    }));
  });
}
