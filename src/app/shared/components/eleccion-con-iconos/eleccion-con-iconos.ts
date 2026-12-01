import { ChangeDetectionStrategy, Component, booleanAttribute, input, output } from '@angular/core';

import { Icono, NombreDeIcono } from '../icono/icono';

/** Una opción de la elección: el ícono se ve, la etiqueta la lee el lector y aparece al pasar. */
export interface OpcionConIcono {
  readonly valor: string;
  readonly etiqueta: string;
  readonly icono: NombreDeIcono;
}

/**
 * Elegir una entre pocas opciones con botones de sólo ícono (27/11/2026): ocupa la mitad que los
 * chips con texto, para filas de carga apretadas como el lado de una medición o un tratamiento.
 *
 * <p>Cada botón es un toggle con `aria-pressed` y nombre accesible propio (`aria-label`), y el
 * mismo nombre va en `title` para el mouse. Con `deseleccionable`, volver a tocar el elegido lo
 * deja sin valor (emite `null`). No sabe de dominio: las opciones y sus íconos vienen de afuera.
 */
@Component({
  selector: 'app-eleccion-con-iconos',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icono],
  template: `
    <div class="eleccion-con-iconos" role="group" [attr.aria-label]="etiqueta()">
      @for (opcion of opciones(); track opcion.valor) {
        <button
          type="button"
          class="eleccion-con-iconos__boton"
          [attr.aria-pressed]="valor() === opcion.valor"
          [attr.aria-label]="opcion.etiqueta"
          [title]="opcion.etiqueta"
          [disabled]="deshabilitado()"
          (click)="elegir(opcion.valor)"
        >
          <app-icono [nombre]="opcion.icono" />
        </button>
      }
    </div>
  `,
  styles: `
    .eleccion-con-iconos {
      display: inline-flex;
      gap: var(--esp-2);
    }
    .eleccion-con-iconos__boton {
      display: inline-grid;
      place-items: center;
      inline-size: var(--alto-control);
      block-size: var(--alto-control);
      padding: 0;
      border: var(--borde-fino) solid var(--color-borde-control);
      border-radius: var(--radio-md);
      background: var(--color-superficie);
      color: var(--color-texto);
      font-size: 1.1rem;
      cursor: pointer;
    }
    .eleccion-con-iconos__boton[aria-pressed='true'] {
      border-color: var(--color-accion-fondo);
      background: var(--color-accion-fondo);
      color: var(--color-accion-texto);
    }
    .eleccion-con-iconos__boton:focus-visible {
      outline: var(--foco-grosor) solid var(--color-foco);
      outline-offset: var(--foco-offset);
    }
    .eleccion-con-iconos__boton:disabled {
      cursor: not-allowed;
      opacity: 0.6;
    }
  `,
})
export class EleccionConIconos {
  readonly opciones = input.required<readonly OpcionConIcono[]>();
  readonly valor = input<string | null>(null);
  readonly etiqueta = input.required<string>();
  readonly deseleccionable = input(false, { transform: booleanAttribute });
  readonly deshabilitado = input(false, { transform: booleanAttribute });

  readonly valorChange = output<string | null>();

  protected elegir(valor: string): void {
    if (valor === this.valor()) {
      if (this.deseleccionable()) {
        this.valorChange.emit(null);
      }
      return;
    }
    this.valorChange.emit(valor);
  }
}
