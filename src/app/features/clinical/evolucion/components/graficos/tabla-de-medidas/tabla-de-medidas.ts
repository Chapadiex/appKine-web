import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  signal,
  untracked,
} from '@angular/core';

import { GraficoDeMedida } from '../grafico-de-medida/grafico-de-medida';
import { TendenciaMini } from '../tendencia-mini/tendencia-mini';
import { cambioConSigno, conUnidad, dia, diaMesIso, idUnico, sesiones } from '../escalas';
import { Hueco, MedidaDeLaTabla } from '../modelos-de-graficos';

/** Aclaración del grupo «Función» cuando hay actividades que eligió el paciente. */
export const ACLARACION_DE_ACTIVIDADES =
  'Las actividades las elige el paciente: 0 = no puede, 10 = como antes';

interface FilaDeMedida {
  readonly medida: MedidaDeLaTabla;
  readonly idDetalle: string;
  readonly alEmpezar: string;
  readonly ultima: string;
  readonly cambio: string;
  readonly empeora: boolean;
  readonly meta: { readonly texto: string; readonly avance: number } | null;
  readonly fechas: {
    readonly alEmpezar: string;
    readonly ultima: string;
    readonly cuando: string;
    readonly tomas: string;
  };
}

interface GrupoDeMedidas {
  readonly nombre: string;
  readonly aclaracion: string | null;
  readonly filas: FilaDeMedida[];
}

/**
 * «Todas las medidas»: una sola tabla agrupada (función, dolor, movilidad…) con el primer y el
 * último valor, el cambio, la tendencia y la lectura de cada medida (maqueta: `filasTodas`).
 *
 * <p>La fila no lleva fechas: se abren con la fila. Cada fila se abre con su botón (el nombre,
 * con `aria-expanded`), con el puntero en cualquier parte de la fila o con Enter y Espacio, y
 * muestra cuándo se tomó el primer y el último valor, hace cuántas sesiones, cuántas tomas hubo y
 * el gráfico grande. En el teléfono la tabla se apila (`.tabla--apilable`) y la tendencia queda
 * debajo del nombre.
 */
@Component({
  selector: 'app-tabla-de-medidas',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TendenciaMini, GraficoDeMedida],
  templateUrl: './tabla-de-medidas.html',
  styleUrl: './tabla-de-medidas.css',
})
export class TablaDeMedidas {
  /** Las medidas, ya ordenadas por grupo. El dolor es una más (`esDolor`). */
  readonly medidas = input.required<readonly MedidaDeLaTabla[]>();
  /** Tramos sin sesiones del caso: se rayan en el gráfico grande. */
  readonly huecos = input<readonly Hueco[]>([]);
  /** Fecha ISO de la primera sesión del caso: alinea todas las tendencias. */
  readonly primeraSesion = input<string | null>(null);
  /** Fecha ISO de la última sesión del caso. */
  readonly ultimaSesion = input<string | null>(null);

  /**
   * Enlace profundo (`?medida=`): la medida que se abre al llegar. Acepta la clave de la fila o el
   * código con o sin el lado; ver {@link coincideLaMedida}.
   */
  readonly abrir = input<string | null>(null);

  private readonly prefijo = idUnico('medida');
  /** Claves de las filas abiertas. */
  protected readonly abiertas = signal<ReadonlySet<string>>(new Set());

  /** Eje del gráfico grande: el caso con aire, al menos 4 semanas (maqueta: x0, x1). */
  protected readonly eje = computed(() => {
    const primera = this.primeraSesion();
    const ultima = this.ultimaSesion();
    if (primera === null || ultima === null) {
      return { desde: null, hasta: null };
    }
    const desde = dia(primera) - 2;
    const hasta = Math.max(dia(ultima) + 4, dia(primera) + 28);
    return { desde: isoDeDia(desde), hasta: isoDeDia(hasta) };
  });

  constructor() {
    effect(() => {
      const pedida = this.abrir();
      const medidas = this.medidas();
      if (pedida === null) {
        return;
      }
      const fila = medidas.find((m) => coincideLaMedida(m.clave, pedida));
      if (fila) {
        untracked(() => this.abiertas.update((a) => new Set(a).add(fila.clave)));
      }
    });
  }

  protected readonly grupos = computed<GrupoDeMedidas[]>(() => {
    const medidas = this.medidas();
    const conActividad = medidas.some((m) => m.esActividad);
    const grupos: GrupoDeMedidas[] = [];
    medidas.forEach((m, i) => {
      let grupo = grupos[grupos.length - 1];
      if (grupo?.nombre !== m.grupo) {
        grupo = {
          nombre: m.grupo,
          aclaracion: m.grupo === 'Función' && conActividad ? ACLARACION_DE_ACTIVIDADES : null,
          filas: [],
        };
        grupos.push(grupo);
      }
      grupo.filas.push(armarFila(m, `${this.prefijo}-${i}`));
    });
    return grupos;
  });

  protected estaAbierta(clave: string): boolean {
    return this.abiertas().has(clave);
  }

  protected alternar(clave: string): void {
    const abiertas = new Set(this.abiertas());
    if (abiertas.has(clave)) {
      abiertas.delete(clave);
    } else {
      abiertas.add(clave);
    }
    this.abiertas.set(abiertas);
  }

  /** Enter y Espacio abren y cierran; se cancela el clic nativo para no alternar dos veces. */
  protected teclear(evento: KeyboardEvent, clave: string): void {
    if (evento.key === 'Enter' || evento.key === ' ') {
      evento.preventDefault();
      this.alternar(clave);
    }
  }
}

function armarFila(m: MedidaDeLaTabla, idDetalle: string): FilaDeMedida {
  const valor = (v: number) => conUnidad(v, m.unidad);
  const tomas = m.puntos.length;
  let meta: FilaDeMedida['meta'] = null;
  if (m.meta) {
    const recorrido = m.meta.valor - m.primero.valor;
    const avance = recorrido === 0 ? 100 : ((m.ultimo.valor - m.primero.valor) / recorrido) * 100;
    meta = {
      texto:
        `Meta ${valor(m.meta.valor)}${m.meta.fecha ? ` al ${diaMesIso(m.meta.fecha)}` : ''} · ` +
        (m.meta.faltan > 0 ? `faltan ${valor(m.meta.faltan)}` : 'alcanzada'),
      avance: Math.round(Math.max(0, Math.min(100, avance))),
    };
  }
  return {
    medida: m,
    idDetalle,
    alEmpezar: valor(m.primero.valor),
    ultima: valor(m.ultimo.valor),
    cambio: cambioConSigno(m.cambio, m.unidad),
    empeora: m.lectura.estado === 'EMPEORA',
    meta,
    fechas: {
      alEmpezar: diaMesIso(m.primero.fecha),
      ultima: diaMesIso(m.ultimo.fecha),
      cuando:
        m.sesionesDesdeUltima > 0
          ? `hace ${sesiones(m.sesionesDesdeUltima)}`
          : 'en la última sesión',
      tomas: `Se tomó en ${sesiones(tomas)}`,
    },
  };
}

function isoDeDia(n: number): string {
  return new Date(n * 86_400_000).toISOString().slice(0, 10);
}

/**
 * ¿La medida pedida en `?medida=` es esta fila? La clave de la fila es `<código>-<lateralidad>`
 * («GONIO_RODILLA_FLEXION-DERECHA», «LEFS-NO_APLICA»), o `dolor`. Se acepta esa clave exacta, el
 * código solo («LEFS», «ACTIVIDAD_11»: la primera fila de ese código) y sin distinguir mayúsculas,
 * para que quien arma el enlace no tenga que conocer el lado.
 */
export function coincideLaMedida(clave: string, pedida: string): boolean {
  const normal = (s: string) => s.trim().replace(/-+$/, '').toLowerCase();
  const fila = normal(clave);
  const buscada = normal(pedida);
  return fila === buscada || fila === `${buscada}-no_aplica` || fila.startsWith(`${buscada}-`);
}
