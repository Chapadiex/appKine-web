import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { EvolucionDeEpisodiosPunto } from '../../../../../api/generated/model/evolucion-de-episodios-punto';
import { EvolucionDeEpisodiosResponse } from '../../../../../api/generated/model/evolucion-de-episodios-response';
import { EvolucionDeLaPersonaCaso } from '../../../../../api/generated/model/evolucion-de-la-persona-caso';
import { anio, sesiones, tituloDelCaso } from '../../modelos/evolucion-vista';
import { GraficoPorSesion } from './grafico-por-sesion';

/**
 * «Comparar episodios» (maqueta 10/12/2026, punto 9): el episodio actual contra el anterior del
 * mismo problema, sesión por sesión. El servidor ya los alinea por número de sesión presente y solo
 * manda las medidas que están en los dos.
 */
@Component({
  selector: 'app-comparar-episodios',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [GraficoPorSesion],
  styleUrl: './comparar-episodios.css',
  template: `
    <section class="tarjeta comparar" aria-labelledby="comparar-titulo">
      <div class="comparar__cabecera">
        <h2 id="comparar-titulo">Este episodio contra el de {{ anioAnterior() }}</h2>
        <p class="comparar__nota">Alineados por número de sesión del caso.</p>
      </div>
      <p class="comparar__lectura">{{ lectura() }}</p>
      <div class="comparar__graficos">
        <div>
          <h3>Dolor</h3>
          <app-grafico-por-sesion
            nombre="Dolor"
            [actual]="comparacion().actual?.dolor ?? []"
            [anterior]="comparacion().anterior?.dolor ?? []"
            [escalaFija]="[0, 10]"
            [rotuloActual]="rotuloActual()"
            [rotuloAnterior]="rotuloAnterior()"
          />
        </div>
        @for (medida of comparacion().medidas ?? []; track $index) {
          <div>
            <h3>{{ medida.nombre }}{{ medida.unidad ? ' (' + medida.unidad + ')' : '' }}</h3>
            <app-grafico-por-sesion
              [nombre]="medida.nombre ?? 'Medida'"
              [unidad]="medida.unidad ?? ''"
              [actual]="medida.actual ?? []"
              [anterior]="medida.anterior ?? []"
              [rotuloActual]="rotuloActual()"
              [rotuloAnterior]="rotuloAnterior()"
            />
          </div>
        }
      </div>
      <ul class="comparar__leyenda">
        <li class="comparar__leyenda-actual">{{ rotuloActual() }}</li>
        <li class="comparar__leyenda-anterior">{{ rotuloAnterior() }}</li>
      </ul>
    </section>
  `,
})
export class CompararEpisodios {
  readonly comparacion = input.required<EvolucionDeEpisodiosResponse>();
  readonly casoActual = input.required<EvolucionDeLaPersonaCaso>();
  readonly casoAnterior = input.required<EvolucionDeLaPersonaCaso>();

  protected readonly anioAnterior = computed(() => anio(this.casoAnterior().abiertoEn));

  protected readonly rotuloActual = computed(
    () => `${tituloDelCaso(this.casoActual())} (${anio(this.casoActual().abiertoEn)})`,
  );
  protected readonly rotuloAnterior = computed(
    () => `${tituloDelCaso(this.casoAnterior())} (${this.anioAnterior()})`,
  );

  /**
   * «En 2024 el dolor llegó a 3 en la sesión 9; en este episodio llegó a 3 en la sesión 12. El caso
   * anterior terminó con 32 sesiones (Alta: objetivos cumplidos).»
   */
  protected readonly lectura = computed(() => {
    const actual = validos(this.comparacion().actual?.dolor ?? []);
    const anterior = validos(this.comparacion().anterior?.dolor ?? []);
    const casoAnterior = this.casoAnterior();
    const cierre = `El caso anterior terminó con ${sesiones(casoAnterior.sesiones)}${
      casoAnterior.motivoCierre ? ` (${casoAnterior.motivoCierre})` : ''
    }.`;
    const hoy = actual.at(-1);
    if (hoy === undefined || anterior.length === 0) {
      return cierre;
    }
    const enEste = actual.find((p) => p.valor <= hoy.valor)?.numero;
    const enAquel = anterior.find((p) => p.valor <= hoy.valor)?.numero;
    const antes =
      enAquel === undefined
        ? `En ${this.anioAnterior()} el dolor no bajó a ${hoy.valor}`
        : `En ${this.anioAnterior()} el dolor llegó a ${hoy.valor} en la sesión ${enAquel}`;
    return `${antes}; en este episodio llegó a ${hoy.valor} en la sesión ${enEste}. ${cierre}`;
  });
}

function validos(
  puntos: readonly EvolucionDeEpisodiosPunto[],
): { numero: number; valor: number }[] {
  return puntos
    .filter(
      (p): p is { numero: number; valor: number } =>
        p.numero !== undefined && p.valor !== undefined && p.valor !== null,
    )
    .sort((a, b) => a.numero - b.numero);
}
