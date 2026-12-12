import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';

import { OpcionChip } from '../../../../../shared/components/chips/chips';
import { Alerta } from '../../../../../shared/components/alerta/alerta';
import { Segmentado } from '../../../../../shared/components/segmentado/segmentado';
import { EvolucionDeLaPersonaCaso } from '../../../../../api/generated/model/evolucion-de-la-persona-caso';
import { EvolucionDelCasoResponse } from '../../../../../api/generated/model/evolucion-del-caso-response';
import { fechaLarga, sesiones, tituloDelCaso } from '../../modelos/evolucion-vista';

/**
 * Encabezado del caso (maqueta 10/12/2026, punto 3): diagnóstico, problema, fechas, sesiones, plan,
 * objetivo y las alertas de M31 en un solo lugar. Las alertas solo si el centro tiene la función
 * prendida (`alertasDisponibles`). Si hay un episodio anterior del mismo problema, el selector
 * «Caso actual | Comparar con {año}».
 */
@Component({
  selector: 'app-encabezado-del-caso',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Alerta, Segmentado],
  styleUrl: './encabezado-del-caso.css',
  template: `
    <section class="tarjeta encabezado-del-caso" aria-labelledby="encabezado-del-caso-titulo">
      <div class="encabezado-del-caso__cabecera">
        <div>
          <h2 id="encabezado-del-caso-titulo">{{ titulo() }}</h2>
          <p class="encabezado-del-caso__nota">{{ nota() }}</p>
        </div>
        @if (anioComparable(); as anio) {
          <app-segmentado
            etiqueta="Qué ver del caso"
            [opciones]="opcionesDeComparar()"
            [valor]="comparando() ? 'comparar' : 'actual'"
            (valorChange)="comparando.set($event === 'comparar')"
          />
        }
      </div>
      @if (objetivo(); as texto) {
        <p class="encabezado-del-caso__objetivo">Objetivo del caso: {{ texto }}</p>
      }
      @for (alerta of alertas(); track $index) {
        <app-alerta [tipo]="alerta.severidad === 'ATENCION' ? 'advertencia' : 'info'">
          <p>{{ alerta.texto }}</p>
        </app-alerta>
      }
    </section>
  `,
})
export class EncabezadoDelCaso {
  readonly caso = input.required<EvolucionDeLaPersonaCaso>();
  readonly evolucion = input<EvolucionDelCasoResponse | null>(null);
  /** El año del episodio anterior del mismo problema, o `null` si no hay con qué comparar. */
  readonly anioComparable = input<string | null>(null);
  readonly comparando = model(false);

  protected readonly titulo = computed(() => tituloDelCaso(this.caso()));

  protected readonly opcionesDeComparar = computed((): OpcionChip[] => [
    { valor: 'actual', etiqueta: 'Caso actual' },
    { valor: 'comparar', etiqueta: `Comparar con ${this.anioComparable() ?? ''}` },
  ]);

  /** «Rodilla derecha · abierto el 05/10/2026 · 13 sesiones · Plan v2 activo · 2 por semana…». */
  protected readonly nota = computed(() => {
    const caso = this.caso();
    const fechas = caso.cerradoEn
      ? `del ${fechaLarga(caso.abiertoEn)} al ${fechaLarga(caso.cerradoEn)}`
      : `abierto el ${fechaLarga(caso.abiertoEn)}`;
    return [caso.problema, fechas, sesiones(caso.sesiones), this.plan()]
      .filter((parte) => !!parte)
      .join(' · ');
  });

  private readonly plan = computed((): string | null => {
    const plan = this.evolucion()?.plan;
    if (!plan) {
      return this.caso().estado === 'ACTIVO' ? 'Sin plan activo' : null;
    }
    const estado = plan.estado === 'SUSPENDIDO' ? 'suspendido' : 'activo';
    return [
      `Plan v${plan.versionVigente ?? 1} ${estado}`,
      plan.frecuenciaSemanal ? `${plan.frecuenciaSemanal} por semana` : null,
      plan.duracionSemanas ? `${plan.duracionSemanas} semanas` : null,
    ]
      .filter((parte) => !!parte)
      .join(' · ');
  });

  protected readonly objetivo = computed(
    () => this.evolucion()?.objetivoTerapeutico?.trim() || null,
  );

  protected readonly alertas = computed(() => {
    const evolucion = this.evolucion();
    if (!evolucion?.alertasDisponibles) {
      return [];
    }
    return (evolucion.hallazgos ?? []).filter((h) => !!h.texto);
  });
}
