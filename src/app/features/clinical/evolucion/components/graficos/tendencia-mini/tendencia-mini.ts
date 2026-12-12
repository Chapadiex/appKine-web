import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { conDia, conUnidad, dia, numero, trazo } from '../escalas';
import { PuntoDeSerie } from '../modelos-de-graficos';

/** Lugar a la derecha para el número del final. */
const LUGAR_DEL_NUMERO = 30;
const AIRE = 6;

/**
 * Tendencia de una medida en una línea chica (maqueta: `chispa` de «Cómo viene» y `mini` de
 * «Todas las medidas»).
 *
 * <p>El inicio es un punto hueco y el final uno lleno, con el número al lado si se pide. El dolor
 * usa siempre la escala 0 a 10 con el piso marcado, para que una baja de 7 a 3 se vea del tamaño
 * que tiene; una medida con mínimo y máximo (escalas, actividades) usa ese rango completo y las demás,
 * su propio rango con un poco de aire, sin pasar del mínimo ni del máximo que tengan. La meta, si hay, es una
 * línea de rayas. Es una imagen con nombre: el lector de pantalla oye de dónde a dónde fue.
 */
@Component({
  selector: 'app-tendencia-mini',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './tendencia-mini.css',
  template: `
    @if (dibujo(); as d) {
      <svg
        class="tendencia"
        [attr.viewBox]="'0 0 ' + ancho() + ' ' + alto()"
        [style.width.px]="ancho()"
        role="img"
        [attr.aria-label]="descripcion()"
      >
        @if (d.piso !== null) {
          <line
            class="tendencia__piso"
            [attr.x1]="aire"
            [attr.x2]="d.derecha"
            [attr.y1]="d.piso"
            [attr.y2]="d.piso"
          />
        }
        @if (d.meta !== null) {
          <line
            class="tendencia__meta"
            [attr.x1]="aire"
            [attr.x2]="d.derecha"
            [attr.y1]="d.meta"
            [attr.y2]="d.meta"
          />
        }
        @if (d.linea) {
          <path class="tendencia__linea" [attr.d]="d.linea" />
        }
        <circle class="tendencia__inicio" [attr.cx]="d.inicio.x" [attr.cy]="d.inicio.y" r="3.2" />
        <circle class="tendencia__final" [attr.cx]="d.final.x" [attr.cy]="d.final.y" r="4" />
        @if (mostrarNumero()) {
          <text class="tendencia__numero" [attr.x]="d.final.x + 8" [attr.y]="d.final.y + 4">
            {{ d.numero }}
          </text>
        }
      </svg>
    }
  `,
})
export class TendenciaMini {
  /** Las tomas de la medida. Con una sola, se dibuja un punto. */
  readonly puntos = input.required<readonly PuntoDeSerie[]>();
  /** Nombre de la medida, para el nombre accesible («Tendencia de Flexión de rodilla…»). */
  readonly nombre = input.required<string>();
  /** Unidad, para el nombre accesible. */
  readonly unidad = input('');
  /** Dolor: escala fija 0 a 10 con el piso marcado. */
  readonly esDolor = input(false);
  /** Mínimo y máximo de la definición: con los dos, el eje es ese rango completo. */
  readonly minimo = input<number | null | undefined>(null);
  readonly maximo = input<number | null | undefined>(null);
  /** Valor de la meta: línea de rayas. */
  readonly meta = input<number | null>(null);
  /** Primer día del eje (ISO). Por defecto, el de la primera toma. Sirve para alinear varias filas. */
  readonly desde = input<string | null>(null);
  /** Último día del eje (ISO). Por defecto, el de la última toma. */
  readonly hasta = input<string | null>(null);
  /** Número del final al lado del punto lleno («Cómo viene»); la tabla no lo lleva. */
  readonly mostrarNumero = input(true);
  readonly ancho = input(150);
  readonly alto = input(38);

  protected readonly aire = AIRE;

  protected readonly dibujo = computed(() => {
    const puntos = conDia(this.puntos());
    if (puntos.length === 0) {
      return null;
    }
    const ancho = this.ancho();
    const alto = this.alto();
    const meta = this.meta();
    const derecha = ancho - AIRE - (this.mostrarNumero() ? LUGAR_DEL_NUMERO : 0);

    const valores = puntos.map((p) => p.y).concat(meta === null ? [] : [meta]);
    const menor = Math.min(...valores);
    const mayor = Math.max(...valores);
    const holgura = (mayor - menor) * 0.15 + 0.5;
    const [abajo, arriba] = this.esDolor()
      ? [0, 10]
      : rangoConTope(menor - holgura, mayor + holgura, menor, mayor, this.minimo(), this.maximo());

    const x0 = this.desde() ? dia(this.desde()!) : puntos[0].dia;
    const x1 = this.hasta() ? dia(this.hasta()!) : puntos[puntos.length - 1].dia;
    const X = (d: number) => AIRE + ((d - x0) / (x1 - x0 || 1)) * (derecha - AIRE);
    const Y = (v: number) => alto - AIRE - ((v - abajo) / (arriba - abajo)) * (alto - 2 * AIRE);

    const ubicados = puntos.map((p) => ({ x: X(p.dia), y: Y(p.y) }));
    return {
      derecha,
      piso: this.esDolor() ? Y(0) : null,
      meta: meta === null ? null : Y(meta),
      linea: ubicados.length > 1 ? trazo(ubicados) : null,
      inicio: ubicados[0],
      final: ubicados[ubicados.length - 1],
      numero: numero(puntos[puntos.length - 1].y),
    };
  });

  protected readonly descripcion = computed(() => {
    const puntos = conDia(this.puntos());
    if (puntos.length === 0) {
      return `Tendencia de ${this.nombre()}: sin tomas`;
    }
    const valor = (v: number) => conUnidad(v, this.unidad());
    const primero = valor(puntos[0].y);
    const ultimo = valor(puntos[puntos.length - 1].y);
    const partes = [
      puntos.length === 1
        ? `Tendencia de ${this.nombre()}: una toma, ${ultimo}`
        : `Tendencia de ${this.nombre()}: de ${primero} a ${ultimo} en ${puntos.length} tomas`,
    ];
    if (this.esDolor()) {
      partes.push('escala 0 a 10');
    }
    const meta = this.meta();
    if (meta !== null) {
      partes.push(`meta ${valor(meta)}`);
    }
    return partes.join(', ');
  });
}

/** El rango con aire, sin pasar del mínimo ni del máximo declarados; con los dos, ese rango. */
function rangoConTope(
  abajo: number,
  arriba: number,
  menor: number,
  mayor: number,
  minimo: number | null | undefined,
  maximo: number | null | undefined,
): [number, number] {
  const hayMinimo = minimo !== null && minimo !== undefined;
  const hayMaximo = maximo !== null && maximo !== undefined;
  if (hayMinimo && hayMaximo && maximo > minimo) {
    return [Math.min(minimo, menor), Math.max(maximo, mayor)];
  }
  const desde = hayMinimo ? Math.max(abajo, Math.min(minimo, menor)) : abajo;
  const hasta = hayMaximo ? Math.min(arriba, Math.max(maximo, mayor)) : arriba;
  return hasta > desde ? [desde, hasta] : [desde - 0.5, desde + 0.5];
}
