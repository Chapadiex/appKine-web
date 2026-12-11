import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';

import { Filtros } from '../../../../shared/components/filtros/filtros';
import { Icono } from '../../../../shared/components/icono/icono';

import { ColumnaOrdenable } from '../../../../shared/components/tabla/columna-ordenable';
import { PieDeTabla } from '../../../../shared/components/tabla/pie-de-tabla';
import { ValorOrdenable, tablaLocal } from '../../../../shared/components/tabla/tabla-local';
import { filtrarPorBusqueda } from '../../../../shared/utils/busqueda-local';
import { TipoDeColumna, celdaEnPalabras, esCeldaVacia, tipoDeColumna } from '../../models/reportes';

type Fila = readonly string[];

/** Desde cuantas filas la tabla trae buscador: con una pagina sola se lee de un vistazo. */
export const FILAS_PARA_BUSCADOR = 10;

let siguienteId = 0;

/**
 * Tabla de detalle de una seccion del reporte (UX-14): orden por cualquier columna y el pie
 * estandar con filas por pagina.
 *
 * <p><b>Las columnas las decide el backend</b>: llegan como una lista de titulos y cada fila como
 * una lista de celdas en el mismo orden. Por eso el orden se pide por posicion ("0", "1"…) y no
 * por nombre. Un importe se ordena como numero; lo demas, como texto (el comparador de
 * `tablaLocal` ya ordena "9" antes que "10").
 *
 * <p>Es una lista completa: la seccion llega entera con el reporte, asi que pagina y ordena en la
 * pantalla.
 *
 * <p><b>Buscador</b> con mas de {@link FILAS_PARA_BUSCADOR} filas, el de los listados de main
 * (`app-filtros` y `filtrarPorBusqueda`): busca en todo lo que muestra la fila, con las palabras
 * ya formateadas ("Pack", "Cancelado", "01/12/2026", "1.250.000,00"), y dice cuantas filas quedan.
 */
@Component({
  selector: 'app-tabla-de-detalle',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ColumnaOrdenable, PieDeTabla, Filtros, Icono],
  template: `
    @if (conBuscador()) {
      <app-filtros sinAvanzados [resultados]="tabla.total()" [unidad]="['fila', 'filas']">
        <div class="campo" filtro-principal>
          <label class="visualmente-oculto" [for]="idBusqueda">Buscar en {{ etiqueta() }}</label>
          <div class="campo-busqueda">
            <app-icono class="campo-busqueda__icono" nombre="buscar" />
            <input
              [id]="idBusqueda"
              type="search"
              placeholder="Buscar en la tabla…"
              [value]="busqueda()"
              (input)="busqueda.set($any($event.target).value)"
            />
          </div>
        </div>
      </app-filtros>
    }
    @if (tabla.total() === 0 && busqueda().trim() !== '') {
      <p class="estado estado--vacio">Ninguna fila coincide con «{{ busqueda().trim() }}».</p>
    } @else {
      <div class="tabla-scroll" tabindex="0" role="region" [attr.aria-label]="etiqueta()">
        <table class="tabla">
          <thead>
            <tr>
              @for (i of visibles(); track i) {
                <th scope="col" appOrdenable [tabla]="tabla" [columna]="'' + i">
                  {{ encabezados()?.[i] ?? columnas()[i] }}
                </th>
              }
            </tr>
          </thead>
          <tbody>
            @for (fila of tabla.visibles(); track $index) {
              <tr>
                @for (i of visibles(); track i) {
                  <td [class.importe]="tipos()[i] !== 'texto'">
                    {{ celda(fila[i], columnas()[i], tipos()[i]) }}
                  </td>
                }
              </tr>
            }
          </tbody>
        </table>
      </div>
      <app-pie-de-tabla [tabla]="tabla" [etiqueta]="'Páginas de ' + etiqueta()" />
    }
  `,
  styles: `
    :host {
      display: block;
    }

    /* Importes por fila (rentabilidad y caja por servicio, DP-39): alineados para compararlos. */
    .tabla td.importe {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
  `,
})
export class TablaDeDetalle {
  readonly columnas = input.required<readonly string[]>();
  readonly filas = input.required<readonly Fila[]>();
  /**
   * Los encabezados como se leen, en el mismo orden que `columnas`. `columnas` sigue siendo el
   * titulo de la api, que decide que celdas son un codigo a pasar a palabras.
   */
  readonly encabezados = input<readonly string[] | undefined>(undefined);
  /** Nombre de la tabla para el lector: "Detalle de Cobros". */
  readonly etiqueta = input.required<string>();

  protected readonly celda = celdaEnPalabras;

  /** El tipo de cada columna, decidido con todas sus celdas: una columna se formatea entera igual. */
  protected readonly tipos = computed<readonly TipoDeColumna[]>(() => {
    const filas = this.filas();
    return this.columnas().map((columna, i) =>
      tipoDeColumna(
        columna,
        filas.map((fila) => fila[i]),
      ),
    );
  });

  /**
   * Las posiciones de las columnas que se muestran: una columna vacia, "-" o "—" en todas las
   * filas no dice nada y se oculta (la clase sin espacio asignado). El CSV descargado no cambia.
   */
  protected readonly visibles = computed(() => {
    const filas = this.filas();
    return this.columnas()
      .map((_, i) => i)
      .filter((i) => filas.length === 0 || filas.some((fila) => !esCeldaVacia(fila[i])));
  });

  protected readonly idBusqueda = `tabla-de-detalle-busqueda-${siguienteId++}`;
  /** Vuelve a vacio si llegan otras filas (otro reporte u otro periodo). */
  protected readonly busqueda = linkedSignal({ source: this.filas, computation: () => '' });
  protected readonly conBuscador = computed(() => this.filas().length > FILAS_PARA_BUSCADOR);

  /** Las filas que coinciden con la busqueda, comparando lo que la tabla muestra de cada una. */
  private readonly filasLeidas = computed(() => {
    const columnas = this.columnas();
    const tipos = this.tipos();
    const visibles = this.visibles();
    return filtrarPorBusqueda(this.filas(), this.busqueda(), (fila) =>
      visibles.map((i) => this.celda(fila[i], columnas[i], tipos[i])),
    );
  });

  /**
   * Cualquier clave es una posicion de columna: la cantidad de columnas no se sabe al construir la
   * tabla, asi que el lector de cada columna se arma al pedirlo.
   */
  private readonly lectores: Readonly<Record<string, (fila: Fila) => ValorOrdenable>> = new Proxy(
    {},
    {
      get: (_destino, clave) => {
        const i = Number(String(clave));
        return (fila: Fila) => valorParaOrdenar(fila[i], this.tipos()[i]);
      },
    },
  );

  protected readonly tabla = tablaLocal(this.filasLeidas, { columnas: this.lectores });
}

function valorParaOrdenar(celda: string | undefined, tipo: TipoDeColumna): ValorOrdenable {
  if (celda === undefined) {
    return null;
  }
  const numero = Number(celda);
  return tipo !== 'texto' && celda.trim() !== '' && Number.isFinite(numero) ? numero : celda;
}
