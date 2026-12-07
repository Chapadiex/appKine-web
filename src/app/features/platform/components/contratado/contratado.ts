import { Component, computed, input, output } from '@angular/core';

import { Icono } from '../../../../shared/components/icono/icono';
import { DETALLE_DE_SERVICIO, marcaDePlan, marcasDeServicios } from '../../models/contratacion';

/**
 * Lo contratado (o pedido) como insignias, igual en todas las tablas de la consola (01/12/2026):
 * plan con su sigla, servicios con su ícono e IA. El detalle va en el globo de cada una; lo que
 * falta se dice solo al lector de pantalla.
 */
@Component({
  selector: 'app-contratado',
  imports: [Icono],
  template: `
    <span class="contratado-insignias">
      @if (planCode() || planNombre()) {
        <span
          [class]="'marca-plan ' + plan().clase"
          tabindex="0"
          [attr.data-globo]="globoDelPlan() || plan().texto"
        >
          @if (plan().sigla) {
            <span class="marca-plan__sigla" aria-hidden="true">{{ plan().sigla }}</span>
            <span class="visualmente-oculto">{{ plan().texto }}</span>
          } @else {
            {{ plan().texto }}
          }
        </span>
      }
      @for (s of marcas(); track s.valor) {
        <span
          [class]="'marca-servicio marca-servicio--' + s.icono"
          tabindex="0"
          [attr.data-globo]="detalle[s.valor] ?? s.texto"
        >
          <app-icono [nombre]="s.icono" />
          <span class="visualmente-oculto">{{ s.texto }}</span>
        </span>
      } @empty {
        <span class="visualmente-oculto">Sin servicios</span>
      }
      @if (ia() && iaDesplegable()) {
        <button
          type="button"
          class="marca-ia marca-ia--boton"
          [class.marca-ia--propia]="iaPropia()"
          [attr.aria-expanded]="iaAbierta()"
          [attr.aria-controls]="iaAbierta() ? idDelDetalle() : null"
          [attr.data-globo]="iaAbierta() ? 'Ocultar el consumo de IA' : 'Ver el consumo de IA'"
          (click)="alternarIa.emit()"
        >
          @if (iaPropia()) {
            <app-icono nombre="llave" />
          }
          IA<span class="visualmente-oculto">{{
            (iaPropia() ? ' con su key' : '') +
              (iaAbierta() ? ', ocultar consumo' : ', ver consumo')
          }}</span>
          <app-icono class="marca-ia__flecha" nombre="flecha-abajo" />
        </button>
      } @else if (ia() && iaPropia()) {
        <span
          class="marca-ia marca-ia--propia"
          tabindex="0"
          [attr.data-globo]="detalle['IA_PROPIA']"
        >
          <app-icono nombre="llave" />IA<span class="visualmente-oculto"> con su key</span>
        </span>
      } @else if (ia()) {
        <span class="marca-ia" tabindex="0" [attr.data-globo]="detalle['IA']">IA</span>
      } @else if (mostrarSinIa()) {
        <span class="contratado-sin-ia">Sin IA</span>
      } @else {
        <span class="visualmente-oculto">Sin IA</span>
      }
    </span>
  `,
  styleUrl: './insignias.css',
})
export class Contratado {
  readonly planCode = input<string | undefined>(undefined);
  readonly planNombre = input<string | undefined>(undefined);
  readonly servicios = input<readonly string[]>([]);
  readonly ia = input(false);
  /** La IA es con la key del centro (IA_PROPIA): se marca "IA key". */
  readonly iaPropia = input(false);
  /** Texto del globo del plan (topes, por ejemplo); sin él, el nombre. */
  readonly globoDelPlan = input<string | undefined>(undefined);
  /** "Sin IA" a la vista y no solo para el lector (el resumen del panel). */
  readonly mostrarSinIa = input(false);

  /** El IA es un botón que despliega el consumo debajo de la fila (listado de la consola). */
  readonly iaDesplegable = input(false);
  readonly iaAbierta = input(false);
  /** Id de la fila de detalle que controla el botón (aria-controls). */
  readonly idDelDetalle = input<string | null>(null);
  readonly alternarIa = output<void>();

  protected readonly detalle = DETALLE_DE_SERVICIO;
  protected readonly plan = computed(() => marcaDePlan(this.planCode(), this.planNombre()));
  protected readonly marcas = computed(() => marcasDeServicios(this.servicios()));
}
