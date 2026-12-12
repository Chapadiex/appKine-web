import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  untracked,
} from '@angular/core';

/** Cuanto queda a la vista un aviso si nadie lo cierra. */
export const DURACION_DE_AVISO_MS = 8000;

export interface AvisoFlotante {
  readonly titulo: string;
  readonly detalle: string;
  readonly accion?: { readonly etiqueta: string; readonly ejecutar: () => void };
}

/**
 * Aviso de que algo entro mientras se miraba la pantalla: flota abajo a la derecha, no mueve nada y
 * se va solo. Uno a la vez: la pantalla lo reemplaza con el siguiente. El puntero o el foco encima
 * pausan la cuenta (WCAG 2.2.1).
 */
@Component({
  selector: 'app-aviso-en-vivo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './aviso-en-vivo.css',
  // La region existe antes del primer aviso: una que aparece ya cargada no se anuncia.
  host: {
    role: 'status',
    'aria-live': 'polite',
    '(mouseenter)': 'pausar()',
    '(mouseleave)': 'programar()',
    '(focusin)': 'pausar()',
    '(focusout)': 'programar()',
  },
  template: `
    @if (aviso(); as actual) {
      <div class="aviso-en-vivo">
        <p class="aviso-en-vivo__titulo">{{ actual.titulo }}</p>
        <p class="aviso-en-vivo__detalle">{{ actual.detalle }}</p>
        <div class="aviso-en-vivo__pie">
          <button
            type="button"
            class="boton boton--secundario boton--chico"
            (click)="cerrar.emit()"
          >
            Cerrar
          </button>
          @if (actual.accion; as accion) {
            <button type="button" class="boton boton--chico" (click)="usar(accion.ejecutar)">
              {{ accion.etiqueta }}
            </button>
          }
        </div>
      </div>
    }
  `,
})
export class AvisoEnVivo {
  readonly aviso = input<AvisoFlotante | null>(null);
  readonly cerrar = output<void>();

  private temporizador: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    effect(() => {
      this.aviso();
      untracked(() => this.programar());
    });
    inject(DestroyRef).onDestroy(() => this.pausar());
  }

  protected pausar(): void {
    clearTimeout(this.temporizador);
  }

  protected programar(): void {
    this.pausar();
    if (this.aviso() !== null) {
      this.temporizador = setTimeout(() => this.cerrar.emit(), DURACION_DE_AVISO_MS);
    }
  }

  protected usar(accion: () => void): void {
    this.cerrar.emit();
    accion();
  }
}
