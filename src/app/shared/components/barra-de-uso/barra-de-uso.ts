import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** El porcentaje como se muestra: entero, y 0 sin dato. */
export function porcentajeEntero(valor: number | undefined): number {
  return Math.round(valor ?? 0);
}

/**
 * Barra de uso de algo que tiene tope (un cupo, una cuota): relleno proporcional, marca en el
 * umbral de aviso y color por tramo (normal, desde el umbral, tope alcanzado).
 *
 * <p>No sabe de qué es el tope. El color no es el único canal: quien la usa pone al lado el número
 * y la marca de estado con texto e ícono (norma de diseño §3). Sin animación bajo
 * `prefers-reduced-motion`.
 */
@Component({
  selector: 'app-barra-de-uso',
  template: `
    <div
      class="barra"
      [class.barra--compacta]="compacta()"
      [class.barra--aviso]="tramo() === 'aviso'"
      [class.barra--tope]="tramo() === 'tope'"
      role="meter"
      [attr.aria-label]="etiqueta()"
      aria-valuemin="0"
      aria-valuemax="100"
      [attr.aria-valuenow]="relleno()"
      [attr.aria-valuetext]="texto()"
    >
      <i class="barra__relleno" [style.width.%]="relleno()"></i>
      @if (umbral() !== null && !compacta()) {
        <span class="barra__marca" [style.left.%]="umbral()" aria-hidden="true"></span>
      }
    </div>
  `,
  styleUrl: './barra-de-uso.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BarraDeUso {
  /** Porcentaje usado; puede pasar de 100 (se muestra lleno). */
  readonly porcentaje = input.required<number>();
  /** Qué mide, para el lector de pantalla. */
  readonly etiqueta = input.required<string>();
  /** Desde dónde se avisa. `null` sin marca. */
  readonly umbral = input<number | null>(80);
  readonly compacta = input(false);

  protected readonly relleno = computed(() =>
    Math.min(100, Math.max(0, porcentajeEntero(this.porcentaje()))),
  );
  protected readonly tramo = computed<'normal' | 'aviso' | 'tope'>(() => {
    const p = this.porcentaje();
    if (p >= 100) {
      return 'tope';
    }
    const umbral = this.umbral();
    return umbral !== null && p >= umbral ? 'aviso' : 'normal';
  });
  protected readonly texto = computed(() => `${porcentajeEntero(this.porcentaje())} % usado`);
}
