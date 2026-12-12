import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import {
  conDia,
  conUnidad,
  dia,
  diaMes,
  idUnico,
  marcasSemanales,
  marcasVerticales,
  numero,
  rangoDeMedida,
  rayado,
  tramosSinHuecos,
  trazo,
} from '../escalas';
import { Hueco, MedidaDeLaTabla } from '../modelos-de-graficos';

const ANCHO = 1000;
const ALTO = 190;
const MARGEN = { izquierda: 44, derecha: 18, arriba: 12, abajo: 26 };

/**
 * El gráfico grande de una medida, el que se abre al tocar su fila en «Todas las medidas»
 * (maqueta: `grande`).
 *
 * <p>Eje de fechas con una marca por semana, la línea cortada donde no hubo sesiones y esos tramos
 * rayados; el valor al empezar en rayas, la referencia (cambio importante) en puntos y la meta en
 * violeta con su rótulo. El dolor va siempre de 0 a 10; una medida con mínimo y máximo (escalas,
 * actividades), de uno al otro. Es una imagen con nombre; los valores
 * están también en una tabla oculta.
 */
@Component({
  selector: 'app-grafico-de-medida',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './grafico-de-medida.css',
  templateUrl: './grafico-de-medida.html',
})
export class GraficoDeMedida {
  readonly medida = input.required<MedidaDeLaTabla>();
  /** Tramos sin sesiones del caso. */
  readonly huecos = input<readonly Hueco[]>([]);
  /** Primer día del eje (ISO), para alinear con el resto del caso. Por defecto, la primera toma. */
  readonly desde = input<string | null>(null);
  /** Último día del eje (ISO). Por defecto, la última toma. */
  readonly hasta = input<string | null>(null);

  protected readonly ancho = ANCHO;
  protected readonly alto = ALTO;
  protected readonly margen = MARGEN;
  protected readonly derecha = ANCHO - MARGEN.derecha;
  protected readonly base = ALTO - MARGEN.abajo;
  protected readonly id = idUnico('grafico-de-medida');

  private readonly puntosConDia = computed(() => conDia(this.medida().puntos));

  private readonly escala = computed(() => {
    const m = this.medida();
    const puntos = this.puntosConDia();
    const primero = puntos[0]?.dia ?? 0;
    const ultimo = puntos[puntos.length - 1]?.dia ?? primero;
    const x0 = this.desde() ? dia(this.desde()!) : primero - 2;
    const x1 = this.hasta() ? dia(this.hasta()!) : Math.max(ultimo + 4, x0 + 7);
    const valores = puntos.map((p) => p.y).concat(m.meta ? [m.meta.valor] : []);
    const [y0, y1] = m.esDolor ? [0, 10] : rangoDeMedida(valores, 2, m.minimo, m.maximo);
    const X = (d: number) =>
      MARGEN.izquierda + ((d - x0) / (x1 - x0 || 1)) * (ANCHO - MARGEN.izquierda - MARGEN.derecha);
    const Y = (v: number) =>
      ALTO - MARGEN.abajo - ((v - y0) / (y1 - y0 || 1)) * (ALTO - MARGEN.arriba - MARGEN.abajo);
    return { x0, x1, y0, y1, X, Y, primero };
  });

  protected readonly marcasY = computed(() => {
    const { y0, y1, Y } = this.escala();
    const valores = this.medida().esDolor ? [0, 2, 4, 6, 8, 10] : marcasVerticales(y0, y1);
    return valores.map((v) => ({ v, y: Y(v), texto: numero(v) }));
  });

  protected readonly marcasX = computed(() => {
    const { primero, x1, X } = this.escala();
    return marcasSemanales(primero, x1).map((m) => ({ ...m, x: X(m.dia) }));
  });

  protected readonly tramosVacios = computed(() => {
    const { x0, x1, X } = this.escala();
    return this.huecos()
      .map((h) => ({
        clave: h.desde,
        xa: X(Math.max(dia(h.desde), x0)),
        xb: X(Math.min(dia(h.hasta), x1)),
        texto: h.texto,
      }))
      .filter((h) => h.xb > h.xa)
      .map((h) => ({ ...h, rayas: rayado(h.xa, h.xb, MARGEN.arriba, ALTO - MARGEN.abajo) }));
  });

  protected readonly puntos = computed(() => {
    const { X, Y } = this.escala();
    const unidad = this.medida().unidad;
    return this.puntosConDia().map((p) => {
      const fecha = diaMes(p.dia);
      const valor = conUnidad(p.y, unidad);
      return { dia: p.dia, x: X(p.dia), y: Y(p.y), fecha, valor, texto: `${fecha}: ${valor}` };
    });
  });

  protected readonly lineas = computed(() =>
    tramosSinHuecos(this.puntos(), this.huecos())
      .filter((t) => t.length > 1)
      .map((t) => trazo(t)),
  );

  /** Valor al empezar (rayas) y referencia de cambio importante (puntos). */
  protected readonly referencias = computed(() => {
    const m = this.medida();
    const { Y, y0, y1 } = this.escala();
    const inicio = m.puntos.length ? m.primero.valor : null;
    if (inicio === null) {
      return null;
    }
    const cambio = m.esDolor ? 2 : (m.cambioImportante ?? null);
    const sentido = m.esDolor ? 'BAJA' : (m.mejoraCuando ?? null);
    const referencia =
      cambio === null || sentido === null ? null : inicio + (sentido === 'SUBE' ? cambio : -cambio);
    return {
      yInicio: Y(inicio),
      yReferencia:
        referencia !== null && referencia >= y0 && referencia <= y1 ? Y(referencia) : null,
    };
  });

  protected readonly meta = computed(() => {
    const m = this.medida();
    return m.meta
      ? { y: this.escala().Y(m.meta.valor), texto: `Meta ${conUnidad(m.meta.valor, m.unidad)}` }
      : null;
  });

  protected readonly descripcion = computed(() => {
    const m = this.medida();
    const partes = [`Gráfico de ${m.nombre}`];
    if (m.puntos.length > 0) {
      partes.push(
        `de ${conUnidad(m.primero.valor, m.unidad)} el ${diaMes(dia(m.primero.fecha))} ` +
          `a ${conUnidad(m.ultimo.valor, m.unidad)} el ${diaMes(dia(m.ultimo.fecha))}`,
      );
    }
    if (m.meta) {
      partes.push(`meta ${conUnidad(m.meta.valor, m.unidad)}`);
    }
    return partes.join(', ');
  });
}
