import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { EvolucionDeEpisodiosPunto } from '../../../../../api/generated/model/evolucion-de-episodios-punto';
import { conUnidad } from '../../modelos/evolucion-vista';

const ANCHO = 540;
const ALTO = 200;
const M = { izq: 44, der: 18, arriba: 12, abajo: 26 };

interface Serie {
  readonly clase: string;
  readonly trazo: string;
  readonly puntos: readonly { x: number; y: number; numero: number; valor: number }[];
}

/**
 * Dos episodios del mismo problema en un gráfico, alineados por número de sesión del caso: el actual
 * en línea llena y el anterior en rayas. Dibujo propio en SVG; `role="img"` con su nombre y una
 * tabla equivalente oculta para el lector de pantalla, como `grafico-de-barras`.
 *
 * <p>La tabla va dentro de un `div` oculto: una tabla no respeta `width: 1px` y, sin ancestro
 * posicionado, estiraba la página a lo ancho (design-system.css, «tabla-scroll»).
 */
@Component({
  selector: 'app-grafico-por-sesion',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './grafico-por-sesion.css',
  template: `
    <svg
      class="por-sesion"
      [attr.viewBox]="'0 0 ' + ANCHO + ' ' + ALTO"
      role="img"
      [attr.aria-label]="nombre() + ' comparado por número de sesión'"
    >
      @for (y of marcasY(); track y.valor) {
        <line
          class="por-sesion__guia"
          [attr.x1]="M.izq"
          [attr.x2]="ANCHO - M.der"
          [attr.y1]="y.y"
          [attr.y2]="y.y"
        />
        <text class="por-sesion__eje" [attr.x]="M.izq - 8" [attr.y]="y.y + 4" text-anchor="end">
          {{ y.valor }}
        </text>
      }
      <line
        class="por-sesion__base"
        [attr.x1]="M.izq"
        [attr.x2]="ANCHO - M.der"
        [attr.y1]="ALTO - M.abajo"
        [attr.y2]="ALTO - M.abajo"
      />
      @for (x of marcasX(); track x.numero) {
        <text class="por-sesion__eje" [attr.x]="x.x" [attr.y]="ALTO - 8" text-anchor="middle">
          {{ x.numero }}
        </text>
      }
      @for (serie of series(); track serie.clase) {
        <path [attr.class]="serie.clase" [attr.d]="serie.trazo" />
        @for (p of serie.puntos; track p.numero) {
          <circle [attr.class]="serie.clase + '-punto'" [attr.cx]="p.x" [attr.cy]="p.y" r="3" />
        }
      }
    </svg>
    <div class="visualmente-oculto">
      <table>
        <caption>
          {{
            nombre()
          }}
          por número de sesión
        </caption>
        <thead>
          <tr>
            <th scope="col">Sesión</th>
            <th scope="col">{{ rotuloActual() }}</th>
            <th scope="col">{{ rotuloAnterior() }}</th>
          </tr>
        </thead>
        <tbody>
          @for (fila of filas(); track fila.numero) {
            <tr>
              <th scope="row">{{ fila.numero }}</th>
              <td>{{ fila.actual }}</td>
              <td>{{ fila.anterior }}</td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class GraficoPorSesion {
  readonly nombre = input.required<string>();
  readonly unidad = input('');
  readonly actual = input.required<readonly EvolucionDeEpisodiosPunto[]>();
  readonly anterior = input.required<readonly EvolucionDeEpisodiosPunto[]>();
  /** El dolor va siempre de 0 a 10; las medidas, del mínimo al máximo con aire. */
  readonly escalaFija = input<readonly [number, number] | null>(null);
  readonly rotuloActual = input('Episodio actual');
  readonly rotuloAnterior = input('Episodio anterior');

  protected readonly ANCHO = ANCHO;
  protected readonly ALTO = ALTO;
  protected readonly M = M;

  private readonly validos = (puntos: readonly EvolucionDeEpisodiosPunto[]) =>
    puntos.filter(
      (p): p is { numero: number; valor: number } =>
        p.numero !== undefined && p.valor !== undefined && p.valor !== null,
    );

  private readonly ultimaSesion = computed(() =>
    Math.max(
      2,
      ...this.validos(this.actual()).map((p) => p.numero),
      ...this.validos(this.anterior()).map((p) => p.numero),
    ),
  );

  private readonly rango = computed((): [number, number] => {
    const fija = this.escalaFija();
    if (fija) {
      return [fija[0], fija[1]];
    }
    const valores = [...this.validos(this.actual()), ...this.validos(this.anterior())].map(
      (p) => p.valor,
    );
    if (valores.length === 0) {
      return [0, 10];
    }
    const min = Math.min(...valores);
    const max = Math.max(...valores);
    const aire = (max - min) * 0.25 || 5;
    return [Math.floor(min - aire), Math.ceil(max + aire)];
  });

  private x(numero: number): number {
    return M.izq + ((numero - 1) / (this.ultimaSesion() - 1)) * (ANCHO - M.izq - M.der);
  }

  private y(valor: number): number {
    const [a, b] = this.rango();
    return ALTO - M.abajo - ((valor - a) / (b - a || 1)) * (ALTO - M.arriba - M.abajo);
  }

  protected readonly marcasY = computed(() => {
    const [a, b] = this.rango();
    const paso = [1, 2, 5, 10, 20, 25, 50, 100].find((s) => (b - a) / s <= 5) ?? 100;
    const marcas: { valor: number; y: number }[] = [];
    for (let v = Math.ceil(a / paso) * paso; v <= b; v += paso) {
      marcas.push({ valor: v, y: this.y(v) });
    }
    return marcas;
  });

  protected readonly marcasX = computed(() => {
    const n = this.ultimaSesion();
    const paso = n > 16 ? 4 : 2;
    const marcas: { numero: number; x: number }[] = [];
    for (let i = 1; i <= n; i += paso) {
      marcas.push({ numero: i, x: this.x(i) });
    }
    return marcas;
  });

  protected readonly series = computed((): Serie[] =>
    (
      [
        ['por-sesion__anterior', this.anterior()],
        ['por-sesion__actual', this.actual()],
      ] as const
    ).map(([clase, puntos]) => {
      const ubicados = this.validos(puntos).map((p) => ({
        x: this.x(p.numero),
        y: this.y(p.valor),
        numero: p.numero,
        valor: p.valor,
      }));
      return {
        clase,
        trazo: ubicados
          .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
          .join(' '),
        puntos: ubicados,
      };
    }),
  );

  protected readonly filas = computed(() => {
    const actual = new Map(this.validos(this.actual()).map((p) => [p.numero, p.valor]));
    const anterior = new Map(this.validos(this.anterior()).map((p) => [p.numero, p.valor]));
    const numeros = [...new Set([...actual.keys(), ...anterior.keys()])].sort((a, b) => a - b);
    const texto = (v: number | undefined) =>
      v === undefined ? 'Sin dato' : conUnidad(v, this.unidad());
    return numeros.map((numero) => ({
      numero,
      actual: texto(actual.get(numero)),
      anterior: texto(anterior.get(numero)),
    }));
  });
}
