import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import {
  AtajoDelBloque,
  LecturaDelBloque,
  SeccionDelPanel,
  ordenarFrases,
  pideAtencion,
} from './resumen-de-centro.model';

/**
 * Un bloque del acordeón de un centro: título, marca de estado, titular, bajada y frases, con un
 * atajo al pie. Es solo presentación: quien lo usa lee los datos y arma el contenido. El
 * `ng-content` va entre la bajada y las frases (ahí el bloque de IA pone la barra del cupo).
 */
@Component({
  selector: 'app-bloque-de-resumen',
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
        @if (contenido()?.estado; as estado) {
          <span class="marca-estado marca-estado--{{ estado.tono }}">{{ estado.texto }}</span>
        }
      </div>
      @let l = lectura();
      @if (l.tipo === 'cargando') {
        <p class="estado estado--cargando bloque__cargando" role="status">Leyendo…</p>
      } @else if (l.tipo === 'error') {
        <p class="bloque__error" role="alert">{{ l.mensaje }}</p>
        <p>
          <button
            type="button"
            class="boton boton--secundario boton--chico"
            (click)="reintentar.emit()"
          >
            Reintentar
          </button>
        </p>
      } @else {
        <p class="bloque__titular">{{ l.contenido.titular }}</p>
        @if (l.contenido.bajada) {
          <p class="bloque__bajada">{{ l.contenido.bajada }}</p>
        }
        <ng-content />
        @if (frases().length > 0) {
          <ul class="bloque__frases">
            @for (f of frases(); track $index) {
              <li [class.bloque__frase--aviso]="f.aviso">{{ f.texto }}</li>
            }
          </ul>
        }
      }
      <div class="bloque__pie">
        <button
          type="button"
          [class]="
            atajo().destacado ? 'boton boton--chico bloque__atajo--destacado' : 'bloque__atajo'
          "
          (click)="irA.emit(atajo().seccion)"
        >
          {{ atajo().texto }} <span aria-hidden="true">→</span>
        </button>
      </div>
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
  protected readonly contenido = computed(() => {
    const l = this.lectura();
    return l.tipo === 'listo' ? l.contenido : null;
  });
  protected readonly frases = computed(() => ordenarFrases(this.contenido()?.frases ?? []));
  protected readonly atencion = computed(() => {
    const c = this.contenido();
    return c !== null && pideAtencion(c);
  });
}
