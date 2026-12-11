import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { ParteApilada, TEXTO_EN_CERO } from '../../models/vista-de-reporte';

/**
 * Una barra partida en tramos que suman un todo (estados de turnos, asistencia a clases).
 *
 * <p>El ancho de cada tramo es su parte sobre la suma de las partes que manda la api: es la unica
 * cuenta y solo dibuja. Cada tramo tiene su palabra y su numero en la leyenda, que es lo que se
 * lee; el color acompaña (WCAG 1.4.1). Para el lector de pantalla la barra es una imagen con un
 * nombre que dice lo mismo que la leyenda.
 */
@Component({
  selector: 'app-barra-apilada',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h3 class="bloque__titulo">{{ titulo() }}</h3>
    @if (total() === 0) {
      <p class="estado estado--vacio">{{ textoEnCero() }}</p>
    } @else {
      <div class="apilada" role="img" [attr.aria-label]="descripcion()">
        @for (parte of tramos(); track parte.etiqueta) {
          @if (parte.valor > 0) {
            <span
              [class]="'apilada__tramo apilada__tramo--' + parte.tono"
              [style.width.%]="parte.ancho"
            ></span>
          }
        }
      </div>
      <ul class="apilada__leyenda">
        @for (parte of tramos(); track parte.etiqueta) {
          <li>
            <span
              [class]="'apilada__punto apilada__tramo--' + parte.tono"
              aria-hidden="true"
            ></span>
            {{ parte.etiqueta }}: <b>{{ parte.texto }}</b>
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
    }

    .apilada {
      display: flex;
      height: 1.75rem;
      border-radius: var(--radio-sm);
      overflow: hidden;
      background: var(--color-superficie-secundaria);
    }

    /* Una linea de la superficie entre tramos: dos tonos vecinos no se funden. */
    .apilada__tramo + .apilada__tramo {
      border-left: 2px solid var(--color-superficie);
    }

    .apilada__leyenda {
      display: flex;
      flex-wrap: wrap;
      gap: var(--esp-2) var(--esp-7);
      margin: 0;
      padding: 0;
      list-style: none;
      font-size: var(--tipo-sm);
      color: var(--color-texto);
    }

    .apilada__leyenda li {
      display: inline-flex;
      align-items: center;
      gap: var(--esp-3);
    }

    .apilada__leyenda b {
      font-variant-numeric: tabular-nums;
    }

    .apilada__punto {
      width: 0.75rem;
      height: 0.75rem;
      border-radius: 2px;
    }

    .apilada__tramo--exito {
      background: var(--color-exito);
    }

    .apilada__tramo--info {
      background: var(--color-info);
    }

    .apilada__tramo--aviso {
      background: var(--color-aviso);
    }

    .apilada__tramo--peligro {
      background: var(--color-peligro);
    }

    .apilada__tramo--neutro {
      background: var(--color-borde-control);
    }
  `,
})
export class BarraApilada {
  readonly titulo = input.required<string>();
  readonly partes = input.required<readonly ParteApilada[]>();
  /** Lo que se lee si todos los tramos dan cero: no se dibuja una barra vacía. */
  readonly textoEnCero = input(TEXTO_EN_CERO);

  protected readonly total = computed(() =>
    this.partes().reduce((suma, p) => suma + Math.max(0, p.valor), 0),
  );

  protected readonly tramos = computed(() => {
    const total = this.total() || 1;
    return this.partes().map((p) => ({ ...p, ancho: (Math.max(0, p.valor) / total) * 100 }));
  });

  protected readonly descripcion = computed(
    () =>
      `${this.titulo()}: ${this.partes()
        .map((p) => `${p.etiqueta} ${p.texto}`)
        .join(', ')}.`,
  );
}
