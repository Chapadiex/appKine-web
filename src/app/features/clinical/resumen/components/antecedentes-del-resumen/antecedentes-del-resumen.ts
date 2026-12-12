import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { conOrigen } from '../../../../../shared/navegacion/origen';
import { AntecedenteDelResumen } from '../../modelos-del-resumen';

/** Renglones de la tarjeta: las precauciones siempre y el resto hasta completar. */
const MAXIMO_DE_RENGLONES = 4;

/**
 * «Antecedentes» del Resumen (maqueta del 12/12/2026). Primero las precauciones, siempre todas: las
 * alergias y las condiciones que cambian lo que se puede hacer en la sesión. Después el resto, hasta
 * completar 4 renglones, con un chip «+N» junto al título si quedan más. Sin alergias cargadas lo
 * dice. A todo el ancho, precauciones y resto van en dos columnas.
 */
@Component({
  selector: 'app-antecedentes-del-resumen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  styleUrl: './antecedentes-del-resumen.css',
  template: `
    <section class="tarjeta" aria-labelledby="resumen-antecedentes">
      <div class="tarjeta__cabecera">
        <div class="antecedentes__titulo">
          <h2 id="resumen-antecedentes">Antecedentes</h2>
          @if (restantes() > 0) {
            <a
              class="antecedentes__mas"
              [routerLink]="rutaDeLaHistoria()"
              [state]="estado()"
              [attr.aria-label]="'Ver ' + restantes() + ' antecedentes más en la historia clínica'"
              >+{{ restantes() }}</a
            >
          }
        </div>
        <a [routerLink]="rutaDeLaHistoria()" [state]="estado()">Ver todos</a>
      </div>
      <div class="antecedentes__cuerpo" [class.antecedentes__cuerpo--columnas]="enDosColumnas()">
        <div>
          @if (precauciones().length > 0) {
            <h3 class="antecedentes__subtitulo">Precauciones</h3>
            <ul class="antecedentes__lista antecedentes__lista--precauciones">
              @for (a of precauciones(); track $index) {
                <li>
                  <b>{{ a.tipo }}:</b>
                  {{ a.texto }}
                  @if (a.declarado) {
                    <span class="antecedentes__origen">· lo declaró el paciente</span>
                  }
                </li>
              }
            </ul>
          }
          @if (!hayAlergias()) {
            <p class="antecedentes__vacio">Sin alergias registradas</p>
          }
        </div>
        @if (otros().length > 0) {
          <div>
            @if (precauciones().length > 0) {
              <h3 class="antecedentes__subtitulo">Otros</h3>
            }
            <ul class="antecedentes__lista">
              @for (a of otros(); track $index) {
                <li>
                  <b>{{ a.tipo }}:</b>
                  {{ a.texto }}
                  @if (a.declarado) {
                    <span class="antecedentes__origen">· lo declaró el paciente</span>
                  }
                </li>
              }
            </ul>
          </div>
        }
      </div>
    </section>
  `,
})
export class AntecedentesDelResumen {
  readonly antecedentes = input<readonly AntecedenteDelResumen[]>([]);
  readonly rutaDeLaHistoria = input<readonly (string | number)[]>([]);
  readonly urlDelResumen = input<string>('');
  /** A todo el ancho (sin casos anteriores al lado): precauciones y resto en dos columnas. */
  readonly enDosColumnas = input(false);

  protected readonly precauciones = computed(() => this.antecedentes().filter((a) => a.precaucion));
  private readonly resto = computed(() => this.antecedentes().filter((a) => !a.precaucion));
  protected readonly otros = computed(() =>
    this.resto().slice(0, Math.max(0, MAXIMO_DE_RENGLONES - this.precauciones().length)),
  );
  protected readonly restantes = computed(() => this.resto().length - this.otros().length);
  protected readonly hayAlergias = computed(() => this.antecedentes().some((a) => a.esAlergia));

  protected estado() {
    return conOrigen('Volver al Resumen', this.urlDelResumen());
  }
}
