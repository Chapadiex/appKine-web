import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';

import { techoRedondo } from '../../../../shared/components/grafico-de-barras/grafico-de-barras';
import { GrupoDeBarras, SerieDelGrafico } from '../../models/evolucion';

/** Cuantos rotulos entran en el eje horizontal sin pisarse, tambien en un telefono. */
const ROTULOS_DEL_EJE = 4;

const COMPACTO = new Intl.NumberFormat('es-AR', {
  notation: 'compact',
  maximumSignificantDigits: 3,
});

let siguienteId = 0;

/**
 * Barras agrupadas de dos (o mas) series con la misma escala, para compararlas en un solo grafico:
 * Producido contra Cobrado, Turnos contra Ausentes (paquete final, 10/12/2026). Es la variante de
 * varias series de `app-grafico-de-barras` (shared, de una sola serie), con sus mismas reglas:
 *
 * <p><b>Colores del sistema.</b> Cada serie toma `--color-serie-N`, que el sistema define para los
 * dos temas; la leyenda dice cual es cual con un cuadro de color y el nombre, y los textos van en
 * tinta de texto.
 *
 * <p><b>Accesible sin el dibujo.</b> El lienzo es un grupo con nombre y una sola parada de
 * tabulacion: las flechas recorren los grupos y una region viva lee los valores del grupo activo
 * (lo mismo que el globo). Debajo, "Ver los datos del gráfico" con una tabla de todas las series.
 *
 * <p><b>Sin desplazarse de costado.</b> Quien lo usa junta los puntos para que no pasen de
 * `MAXIMO_GRUPOS` (`models/evolucion.ts`): las barras se reparten el ancho, sin ancho minimo.
 */
@Component({
  selector: 'app-grafico-de-barras-agrupadas',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './grafico-de-barras-agrupadas.html',
  styleUrl: './grafico-de-barras-agrupadas.css',
})
export class GraficoDeBarrasAgrupadas {
  readonly series = input.required<readonly SerieDelGrafico[]>();
  readonly grupos = input.required<readonly GrupoDeBarras[]>();
  /** Nombre accesible del lienzo: que se dibuja, el periodo y los totales. */
  readonly descripcion = input.required<string>();
  readonly encabezadoPeriodo = input('Período');
  readonly textoSinValores = input('Sin movimiento en el período.');

  protected readonly id = `grafico-agrupado-${siguienteId++}`;
  protected readonly activo = signal<number | null>(null);

  protected readonly tope = computed(() =>
    techoRedondo(Math.max(0, ...this.grupos().flatMap((g) => g.valores))),
  );

  protected readonly sinValores = computed(() =>
    this.grupos().every((g) => g.valores.every((v) => v <= 0)),
  );

  protected readonly marcas = computed(() => {
    const tope = this.tope();
    const medio = tope / 2;
    const valores = Number.isInteger(medio) ? [0, medio, tope] : [0, tope];
    return valores.map((valor) => ({
      valor,
      alto: (valor / tope) * 100,
      texto: COMPACTO.format(valor),
    }));
  });

  protected readonly columnas = computed(() => {
    const tope = this.tope();
    return this.grupos().map((grupo) => ({
      ...grupo,
      altos: grupo.valores.map((v) => (Math.max(0, v) / tope) * 100),
    }));
  });

  /** El primero, el ultimo y los del medio repartidos parejo, como el grafico de una serie. */
  protected readonly rotulos = computed(() => {
    const total = this.grupos().length;
    if (total === 0) {
      return [];
    }
    const ultimo = total - 1;
    const tramos = Math.min(ultimo, ROTULOS_DEL_EJE - 1);
    const indices =
      tramos === 0
        ? [0]
        : Array.from({ length: tramos + 1 }, (_, j) => Math.round((j * ultimo) / tramos));
    return indices.map((i) => ({
      texto: this.grupos()[i].etiqueta,
      izquierda: ((i + 0.5) / total) * 100,
      alineacion: i === 0 ? 'inicio' : i === ultimo && total > 1 ? 'fin' : 'centro',
    }));
  });

  /** "01/12/2026: Producido $ 1.000,00; Cobrado $ 500,00". */
  protected readonly lectura = computed(() => {
    const i = this.activo();
    const grupo = i === null ? undefined : this.grupos()[i];
    return grupo === undefined ? '' : `${grupo.detalle}: ${this.valoresEnPalabras(grupo)}`;
  });

  protected readonly globo = computed(() => {
    const i = this.activo();
    const total = this.grupos().length;
    if (i === null || i >= total) {
      return null;
    }
    const izquierda = ((i + 0.5) / total) * 100;
    const corrimiento = izquierda < 20 ? '0' : izquierda > 80 ? '-100%' : '-50%';
    return { grupo: this.grupos()[i], izquierda, corrimiento };
  });

  protected activar(indice: number): void {
    this.activo.set(indice);
  }

  protected soltar(): void {
    this.activo.set(null);
  }

  /** Al entrar con el teclado, el grupo mas reciente: es el que se busca primero. */
  protected enfocar(): void {
    if (this.activo() === null && this.grupos().length > 0) {
      this.activo.set(this.grupos().length - 1);
    }
  }

  protected teclear(evento: KeyboardEvent): void {
    const total = this.grupos().length;
    if (total === 0) {
      return;
    }
    const actual = this.activo() ?? total - 1;
    const destino: Record<string, number> = {
      ArrowLeft: Math.max(0, actual - 1),
      ArrowRight: Math.min(total - 1, actual + 1),
      Home: 0,
      End: total - 1,
    };
    if (evento.key in destino) {
      evento.preventDefault();
      this.activo.set(destino[evento.key]);
    }
  }

  private valoresEnPalabras(grupo: GrupoDeBarras): string {
    return this.series()
      .map((s, i) => `${s.etiqueta} ${grupo.textos[i] ?? ''}`)
      .join('; ');
  }
}
