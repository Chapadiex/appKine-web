import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import { AtajoDelBloque, LecturaDelBloque, SeccionDelPanel } from './resumen-de-centro.model';

/**
 * Un bloque del acordeón de un centro (v3, compacto): título y atajo en la cabecera, titular, una
 * línea de datos y, si hay algo pendiente, una línea de avisos. Es solo presentación: quien lo usa
 * lee los datos y arma el contenido. El `ng-content` va entre el titular y los datos (ahí el
 * bloque de IA pone la barra del cupo).
 */
@Component({
  selector: 'app-bloque-de-resumen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section
      class="bloque"
      [class.bloque--atencion]="avisos().length > 0"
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
        <p class="bloque__titular">{{ l.contenido.titular }}</p>
        <ng-content />
        @if (datos()) {
          <p class="bloque__datos">{{ datos() }}</p>
        }
        @if (avisos().length > 0) {
          <p class="bloque__avisos">{{ avisos().join(' · ') }}</p>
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
  protected readonly datos = computed(() =>
    (this.contenido()?.datos ?? []).filter((d) => d.trim() !== '').join(' · '),
  );
  protected readonly avisos = computed(() =>
    (this.contenido()?.avisos ?? []).filter((a) => a.trim() !== ''),
  );
}
