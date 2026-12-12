import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { FuenteDeConsultaResponse } from '../../../api/generated/model/fuente-de-consulta-response';

/**
 * El desplegable "Fuentes (n)" de una respuesta que salió de la bibliografía: libro, páginas y
 * pasaje. Quién puede abrir el libro lo decide la pantalla que lo usa.
 *
 * <p>La viñeta y la sangría se pueden cambiar desde afuera con `--fuentes-marcador` y
 * `--fuentes-sangria`.
 */
@Component({
  selector: 'app-fuentes-de-bibliografia',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <details class="fuentes" [open]="abiertas()">
      <summary>Fuentes ({{ fuentes().length }})</summary>
      <ul>
        @for (f of fuentes(); track $index) {
          <li>
            @if (puedeAbrirLibros()) {
              <a routerLink="/biblioteca" [queryParams]="{ libro: f.libroId }">{{ f.titulo }}</a>
            } @else {
              <strong>{{ f.titulo }}</strong>
            }
            <span class="fuentes__paginas">{{ paginas(f) }}</span>
            <p class="fuentes__extracto">{{ f.extracto }}</p>
          </li>
        }
      </ul>
    </details>
  `,
  styles: `
    :host {
      display: block;
    }
    .fuentes {
      margin-top: var(--esp-2);
      font-size: var(--tipo-sm);
    }
    summary {
      cursor: pointer;
      font-weight: var(--peso-semi);
    }
    ul {
      margin: var(--esp-2) 0 0;
      padding-left: var(--fuentes-sangria, var(--esp-4));
      list-style: var(--fuentes-marcador, disc);
      display: flex;
      flex-direction: column;
      gap: var(--esp-2);
    }
    li {
      overflow-wrap: anywhere;
    }
    .fuentes__paginas {
      margin-left: var(--esp-2);
      color: var(--color-texto-suave);
    }
    .fuentes__extracto {
      margin: var(--esp-1) 0 0;
      color: var(--color-texto-suave);
      white-space: pre-wrap;
    }
  `,
})
export class FuentesDeBibliografia {
  readonly fuentes = input.required<readonly FuenteDeConsultaResponse[]>();
  readonly puedeAbrirLibros = input(false);
  readonly abiertas = input(false);

  protected paginas(f: FuenteDeConsultaResponse): string {
    return f.paginaDesde === f.paginaHasta
      ? `pág. ${f.paginaDesde}`
      : `págs. ${f.paginaDesde}–${f.paginaHasta}`;
  }
}
