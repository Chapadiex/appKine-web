import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import { Icono } from '../../../../shared/components/icono/icono';
import { AtajoDelBloque, LecturaDelBloque, SeccionDelPanel } from './resumen-de-centro.model';

/**
 * Un bloque del acordeón de un centro (v7): título y atajo en la cabecera, titular en texto (ámbar
 * con ícono solo si pide acción), una barra opcional y hasta tres renglones. Es solo presentación.
 */
@Component({
  selector: 'app-bloque-de-resumen',
  imports: [Icono],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section
      class="bloque"
      [class.bloque--atencion]="atencion()"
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
        @let c = l.contenido;
        @if (c.titular) {
          <p class="bloque__titular" [class.bloque__titular--atencion]="c.atencion">
            @if (c.atencion) {
              <app-icono class="bloque__icono" nombre="advertencia" />
            }
            <span class="bloque__titular-texto">{{ c.titular }}</span>
            @if (c.detalle) {
              <span class="bloque__detalle">{{ c.detalle }}</span>
            }
          </p>
        }
        @if (c.barra; as b) {
          <span
            class="bloque__riel"
            [class.bloque__riel--alerta]="b.alerta"
            role="meter"
            [attr.aria-label]="titulo()"
            [attr.aria-valuenow]="b.porcentaje"
            aria-valuemin="0"
            aria-valuemax="100"
            [attr.aria-valuetext]="c.titular"
          >
            <span class="bloque__relleno" [style.width.%]="b.porcentaje"></span>
          </span>
        }
        @for (r of renglones(); track $index) {
          <p class="bloque__renglon" [class.bloque__renglon--aviso]="r.aviso">
            @if (r.fuerte && !r.fuerteAlFinal) {
              <b>{{ r.fuerte }}</b>
            }
            {{ r.texto }}
            @if (r.fuerte && r.fuerteAlFinal) {
              <b>{{ r.fuerte }}</b>
            }
          </p>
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
  protected readonly atencion = computed(() => {
    const c = this.contenido();
    return !!c && (!!c.atencion || c.renglones.some((r) => r.aviso));
  });
  protected readonly renglones = computed(() =>
    (this.contenido()?.renglones ?? [])
      .filter((r) => r.texto.trim() !== '' || !!r.fuerte)
      .slice(0, 3),
  );
}
