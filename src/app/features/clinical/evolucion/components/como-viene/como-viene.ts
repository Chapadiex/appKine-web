import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { MedidaDeLaTabla } from '../graficos/modelos-de-graficos';
import { TendenciaMini } from '../graficos/tendencia-mini/tendencia-mini';
import { EvolucionDelCasoResponse } from '../../../../../api/generated/model/evolucion-del-caso-response';
import { EvolucionDelCasoSesionRefiereEnum } from '../../../../../api/generated/model/evolucion-del-caso-sesion';
import { CODIGO_LEFS } from '../../modelos/adaptadores-de-graficos';
import { conUnidad, fechaCorta, fechaLarga } from '../../modelos/evolucion-vista';
import { conOrigen } from '../../../../../shared/navegacion/origen';

const PALABRAS: Readonly<Record<string, string>> = { MEJOR: 'Mejor', IGUAL: 'Igual', PEOR: 'Peor' };

/** Una fecha y lo que refirió el paciente ese día. */
interface Referido {
  readonly fecha: string;
  readonly refiere: EvolucionDelCasoSesionRefiereEnum;
}

/**
 * «Cómo viene» (maqueta 10/12/2026, punto 4): cuatro indicadores, no más. Dolor, función, la meta
 * principal y lo que refiere el paciente, cada uno con el valor de hoy, cómo empezó y la tendencia.
 * El juicio del dolor (D5) y de cada medida llega escrito del servidor.
 */
@Component({
  selector: 'app-como-viene',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TendenciaMini],
  templateUrl: './como-viene.html',
  styleUrl: './como-viene.css',
})
export class ComoViene {
  readonly evolucion = input.required<EvolucionDelCasoResponse>();
  /** Las filas de «Todas las medidas», ya armadas: de ahí salen el dolor, la función y la meta. */
  readonly medidas = input.required<readonly MedidaDeLaTabla[]>();
  /**
   * Dónde se cargan la función y las metas (el detalle del caso), o `null` si el usuario no puede
   * escribir en la historia o el caso está cerrado: entonces el vacío no ofrece el enlace.
   */
  readonly cargarEn = input<string | null>(null);

  private readonly router = inject(Router);
  /** Los enlaces al caso llevan «Volver a Evolución» (misma URL, con sus enlaces profundos). */
  protected origen(): ReturnType<typeof conOrigen> {
    return conOrigen('Volver a Evolución', this.router.url);
  }
  /**
   * El caso tiene actividades cargadas pero ninguna con valores en sesiones cerradas (la evolución
   * solo trae las que tienen valores): la función no está «sin cargar», le faltan las tomas.
   */
  readonly actividadesSinValores = input(false);

  protected readonly conUnidad = conUnidad;
  protected readonly fechaCorta = fechaCorta;
  protected readonly fechaLarga = fechaLarga;

  /** Primeras sesiones: todavía se compara contra la evaluación inicial. */
  protected readonly pocosDatos = computed(
    () => this.evolucion().cambioDelDolor?.estado === 'POCOS_DATOS',
  );

  /** El eje de las tendencias: de la primera a la última sesión del caso. */
  protected readonly desde = computed(() => this.evolucion().sesiones?.[0]?.fecha ?? null);
  protected readonly hasta = computed(() => this.evolucion().sesiones?.at(-1)?.fecha ?? null);

  protected readonly dolor = computed(() => this.medidas().find((m) => m.esDolor) ?? null);
  protected readonly cambioDelDolor = computed(() => this.evolucion().cambioDelDolor ?? null);

  /** La función del caso: el LEFS si se tomó; si no, la primera actividad que eligió el paciente. */
  protected readonly funcion = computed(
    () =>
      this.medidas().find((m) => m.codigo === CODIGO_LEFS) ??
      this.medidas().find((m) => m.esActividad) ??
      null,
  );

  protected readonly meta = computed(() => this.medidas().find((m) => m.meta !== null) ?? null);

  /** Cuánto del camino a la meta se hizo, de 0 a 100. */
  protected readonly avanceDeMeta = computed(() => {
    const medida = this.meta();
    if (!medida?.meta) {
      return 0;
    }
    const total = medida.meta.valor - medida.primero.valor;
    const hecho = medida.ultimo.valor - medida.primero.valor;
    return total === 0 ? 100 : Math.max(0, Math.min(100, Math.round((hecho / total) * 100)));
  });

  /** Las últimas cinco sesiones en que el paciente dijo algo, la más reciente primero. */
  protected readonly referidos = computed((): Referido[] =>
    (this.evolucion().sesiones ?? [])
      .filter(
        (s): s is typeof s & { fecha: string; refiere: EvolucionDelCasoSesionRefiereEnum } =>
          s.presente !== false && !!s.fecha && !!s.refiere && s.refiere in PALABRAS,
      )
      .map((s) => ({ fecha: s.fecha, refiere: s.refiere }))
      .slice(-5)
      .reverse(),
  );

  protected palabra(refiere: EvolucionDelCasoSesionRefiereEnum): string {
    return PALABRAS[refiere] ?? '';
  }
}
