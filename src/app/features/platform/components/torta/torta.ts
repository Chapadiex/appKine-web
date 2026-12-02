import { Component, computed, input, signal } from '@angular/core';

/** Una parte del reparto: nombre, cantidad y su porcentaje del total. */
export interface ParteDeTorta {
  readonly rotulo: string;
  readonly cantidad: number;
  readonly porcentaje: number;
}

const RADIO = 40;
const CIRCUNFERENCIA = 2 * Math.PI * RADIO;
/** Hueco de superficie entre porciones (skill dataviz: 2 px de separación). */
const HUECO = 1.2;

/**
 * Reparto en anillo con su leyenda (01/12/2026, skill dataviz): cada porción con el color de su
 * posición (orden fijo, nunca por tamaño) y, al lado, el nombre, la cantidad y el porcentaje, así el
 * color nunca es la única señal. Al pasar sobre una porción o su fila se destacan las dos. Hasta
 * cuatro partes: son las series validadas en claro y en oscuro.
 */
@Component({
  selector: 'app-torta',
  template: `
    <figure class="torta">
      <figcaption class="torta__titulo">{{ titulo() }}</figcaption>
      <div class="torta__cuerpo">
        <svg class="torta__anillo" viewBox="0 0 100 100" role="img" [attr.aria-label]="lectura()">
          <circle class="torta__fondo" cx="50" cy="50" [attr.r]="radio" />
          @for (p of porciones(); track p.rotulo; let i = $index) {
            @if (p.largo > 0) {
              <circle
                class="torta__porcion"
                [class.torta__porcion--apagada]="activa() !== null && activa() !== i"
                cx="50"
                cy="50"
                [attr.r]="radio"
                [style.stroke]="'var(--color-serie-' + (i + 1) + ')'"
                [attr.stroke-dasharray]="p.largo + ' ' + circunferencia"
                [attr.stroke-dashoffset]="-p.inicio"
                (pointerenter)="activa.set(i)"
                (pointerleave)="activa.set(null)"
              />
            }
          }
          <text class="torta__total" x="50" y="49" text-anchor="middle">{{ total() }}</text>
          <text class="torta__total-rotulo" x="50" y="61" text-anchor="middle">{{ unidad() }}</text>
        </svg>
        <ul class="torta__leyenda">
          @for (p of porciones(); track p.rotulo; let i = $index) {
            <li
              class="torta__fila"
              [class.torta__fila--activa]="activa() === i"
              (pointerenter)="activa.set(i)"
              (pointerleave)="activa.set(null)"
            >
              <span
                class="torta__muestra"
                aria-hidden="true"
                [style.background]="'var(--color-serie-' + (i + 1) + ')'"
              ></span>
              <span class="torta__rotulo">{{ p.rotulo }}</span>
              <b class="torta__cantidad">{{ p.cantidad }}</b>
              <span class="torta__porcentaje">{{ p.porcentaje }} %</span>
            </li>
          }
        </ul>
      </div>
    </figure>
  `,
  styleUrl: './torta.css',
})
export class Torta {
  readonly titulo = input.required<string>();
  readonly partes = input.required<readonly ParteDeTorta[]>();
  readonly unidad = input('centros');

  protected readonly radio = RADIO;
  protected readonly circunferencia = CIRCUNFERENCIA;
  protected readonly activa = signal<number | null>(null);

  protected readonly total = computed(() => this.partes().reduce((s, p) => s + p.cantidad, 0));

  protected readonly porciones = computed(() => {
    const total = this.total();
    let inicio = 0;
    const visibles = this.partes().filter((p) => p.cantidad > 0).length;
    return this.partes().map((p) => {
      const arco = total === 0 ? 0 : (p.cantidad / total) * CIRCUNFERENCIA;
      // Una sola porción ocupa todo el anillo, sin hueco.
      const largo = arco <= 0 ? 0 : visibles > 1 ? Math.max(arco - HUECO, 0.6) : arco;
      const porcion = { ...p, inicio, largo };
      inicio += arco;
      return porcion;
    });
  });

  /** Lo que oye el lector de pantalla: el título y cada parte con su cantidad y porcentaje. */
  protected readonly lectura = computed(
    () =>
      `${this.titulo()}: ` +
      this.partes()
        .map((p) => `${p.rotulo} ${p.cantidad} (${p.porcentaje} %)`)
        .join(', '),
  );
}
