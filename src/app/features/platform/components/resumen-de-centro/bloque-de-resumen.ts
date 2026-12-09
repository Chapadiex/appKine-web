import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import { Icono } from '../../../../shared/components/icono/icono';
import { AtajoDelBloque, LecturaDelBloque, SeccionDelPanel } from './resumen-de-centro.model';

const ICONO_DEL_TONO = { ok: 'exito', alerta: 'advertencia', neutro: 'info' } as const;

/**
 * Un bloque del acordeón de un centro (v6 simple): título y atajo en la cabecera, una franja de
 * estado (ícono + palabra + detalle) y como mucho una barra y dos renglones. Es solo presentación.
 */
@Component({
  selector: 'app-bloque-de-resumen',
  imports: [Icono],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section
      class="bloque"
      [attr.aria-labelledby]="idDelTitulo()"
      [attr.aria-busy]="lectura().tipo === 'cargando' ? 'true' : null"
    >
      <div class="bloque__cab">
        <h3 class="bloque__titulo" [id]="idDelTitulo()">{{ titulo() }}</h3>
        <button
          type="button"
          class="bloque__atajo"
          [class.bloque__atajo--ia]="atajo().destacado"
          [attr.aria-label]="atajo().etiqueta ?? null"
          (click)="irA.emit(atajo().seccion)"
        >
          {{ atajo().texto }} <span aria-hidden="true">→</span>
        </button>
      </div>
      @let l = lectura();
      @if (l.tipo === 'cargando') {
        <p class="estado estado--cargando bloque__cargando" role="status">Leyendo…</p>
      } @else if (l.tipo === 'error') {
        <p class="bloque__error" role="alert">
          {{ l.mensaje }}
          <button type="button" class="bloque__reintentar" (click)="reintentar.emit()">
            Reintentar
          </button>
        </p>
      } @else {
        @let e = l.contenido.estado;
        <p [class]="'bloque__estado bloque__estado--' + e.tono">
          <app-icono class="bloque__icono" [nombre]="iconoDelTono()" />
          <span class="bloque__estado-texto">{{ e.texto }}</span>
          @if (e.detalle) {
            <span class="bloque__estado-detalle">{{ e.detalle }}</span>
          }
        </p>
        @if (l.contenido.barra; as b) {
          <div [class]="'bloque__barra bloque__barra--' + (b.tono ?? 'normal')">
            <span>{{ b.etiqueta }}</span>
            <b>{{ b.valor }}</b>
            <span
              class="bloque__riel"
              role="meter"
              [attr.aria-label]="b.etiqueta"
              [attr.aria-valuenow]="b.porcentaje"
              aria-valuemin="0"
              aria-valuemax="100"
              [attr.aria-valuetext]="b.valor"
            >
              <span class="bloque__relleno" [style.width.%]="b.porcentaje"></span>
            </span>
          </div>
        }
        @for (r of renglones(); track $index) {
          <p class="bloque__renglon" [title]="r">{{ r }}</p>
        }
      }
    </section>
  `,
  styleUrl: './bloque-de-resumen.css',
})
export class BloqueDeResumen {
  readonly titulo = input.required<string>();
  readonly lectura = input.required<LecturaDelBloque>();
  readonly atajo = input.required<AtajoDelBloque>();
  /** Para el id del título: único en la página (p. ej. `resumen-12-ia`). */
  readonly idDelBloque = input.required<string>();

  readonly irA = output<SeccionDelPanel>();
  readonly reintentar = output<void>();

  protected readonly idDelTitulo = computed(() => `${this.idDelBloque()}-titulo`);
  private readonly contenido = computed(() => {
    const l = this.lectura();
    return l.tipo === 'listo' ? l.contenido : null;
  });
  protected readonly iconoDelTono = computed(
    () => ICONO_DEL_TONO[this.contenido()?.estado.tono ?? 'neutro'],
  );
  protected readonly renglones = computed(() =>
    (this.contenido()?.renglones ?? []).filter((r) => r.trim() !== '').slice(0, 2),
  );
}
