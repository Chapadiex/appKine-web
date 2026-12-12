import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { EvolucionDelCasoDesdeLaUltimaSesion } from '../../../../../api/generated/model/evolucion-del-caso-desde-la-ultima-sesion';
import { diaYFecha, fechaCorta, sesiones } from '../../modelos/evolucion-vista';

/**
 * «Desde la última sesión» (maqueta 10/12/2026, punto 5): lo que se lee antes de atender. Qué quedó
 * dicho, quién atendió, qué cambió desde entonces y qué medida está atrasada. Todo llega armado del
 * servidor; acá solo se escribe la línea de cada medida.
 */
@Component({
  selector: 'app-desde-la-ultima-sesion',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './desde-la-ultima-sesion.css',
  template: `
    <section class="tarjeta desde-la-ultima" aria-labelledby="desde-la-ultima-titulo">
      <div class="desde-la-ultima__cabecera">
        <h2 id="desde-la-ultima-titulo">Desde la última sesión</h2>
        <p class="desde-la-ultima__nota">{{ titulo() }} · {{ quienAtendio() }}</p>
      </div>
      <div class="desde-la-ultima__columnas">
        <div>
          <h3>Qué quedó dicho</h3>
          <ul>
            @for (linea of dicho(); track $index) {
              <li>{{ linea }}</li>
            } @empty {
              <li class="desde-la-ultima__vacio">Sin conducta, indicaciones ni nota registradas</li>
            }
          </ul>
        </div>
        <div>
          <h3>Qué cambió desde entonces</h3>
          <ul>
            @for (linea of cambios(); track $index) {
              <li>{{ linea }}</li>
            } @empty {
              <li class="desde-la-ultima__vacio">Nada nuevo desde la última sesión</li>
            }
          </ul>
        </div>
        <div>
          <h3>Hace cuánto se midió</h3>
          <ul>
            @for (linea of medidas(); track $index) {
              <li>{{ linea }}</li>
            } @empty {
              <li class="desde-la-ultima__vacio">Sin medidas tomadas en este caso</li>
            }
          </ul>
        </div>
      </div>
    </section>
  `,
})
export class DesdeLaUltimaSesion {
  readonly datos = input.required<EvolucionDelCasoDesdeLaUltimaSesion>();
  /** «Caso 4 · Gonalgia, recaída». */
  readonly titulo = input.required<string>();

  /** «Lunes 07/12 · la atendió Lic. Pérez, en reemplazo de Lic. Gómez». */
  protected readonly quienAtendio = computed(() => {
    const datos = this.datos();
    const quien = datos.profesionalNombre ? `la atendió ${datos.profesionalNombre}` : null;
    const reemplazo =
      datos.fueReemplazo && datos.profesionalHabitual
        ? `en reemplazo de ${datos.profesionalHabitual}`
        : datos.fueReemplazo
          ? 'en reemplazo'
          : null;
    return [diaYFecha(datos.fecha), [quien, reemplazo].filter(Boolean).join(', ')]
      .filter((parte) => !!parte)
      .join(' · ');
  });

  protected readonly dicho = computed(() => this.datos().quedoDicho ?? []);
  protected readonly cambios = computed(() => this.datos().cambios ?? []);

  /** Las atrasadas, y después cuántas se tomaron en la última sesión. */
  protected readonly medidas = computed(() => {
    const datos = this.datos();
    const atrasadas = (datos.medidasAtrasadas ?? []).map(
      (m) =>
        `${m.nombre}: última el ${fechaCorta(m.ultimaFecha)}, hace ${sesiones(m.sesionesDesde)}`,
    );
    const alDia = datos.medidasAlDia ?? 0;
    if (alDia > 0) {
      atrasadas.push(
        `${atrasadas.length > 0 ? 'El resto' : 'Todas'} (${alDia}) se tomaron en la última sesión`,
      );
    }
    return atrasadas;
  });
}
