import { SerieDeIndicadorDeReporte } from '../../../api/generated/model/serie-de-indicador-de-reporte';
import { SerieDeReporte } from '../../../api/generated/model/serie-de-reporte';
import { diaCorto, fechaEnPalabras, valorDeSerie } from './reportes';
import { etiquetaClara } from './textos-claros';

/**
 * Cuantos grupos de barras entran en el grafico combinado sin desplazarse de costado, tambien a
 * 375 px: dos barras por grupo de al menos 3 px con su aire. Con mas puntos que esto, el grafico
 * junta los dias de cada semana, y si todavia no entran, las semanas de cada mes.
 */
export const MAXIMO_GRUPOS = 31;

export type UnidadDeEvolucion = 'día' | 'semana' | 'mes';

/** Un grupo del eje horizontal: un dia, una semana o un mes, con un valor por serie. */
export interface GrupoDeBarras {
  /** Rotulo corto del eje ("05/10"). */
  readonly etiqueta: string;
  /** Que representa el grupo, completo ("Semana del 05/10/2026 al 11/10/2026"). */
  readonly detalle: string;
  /** Un valor por serie, en el orden de `series`. Solo se comparan. */
  readonly valores: readonly number[];
  /** Los mismos valores como se leen. */
  readonly textos: readonly string[];
}

export interface SerieDelGrafico {
  readonly clave: string;
  readonly etiqueta: string;
  /** El total del periodo, el de la api. */
  readonly total: string;
}

export interface EvolucionCombinada {
  readonly unidad: UnidadDeEvolucion;
  readonly series: readonly SerieDelGrafico[];
  readonly grupos: readonly GrupoDeBarras[];
  /** Nombre accesible del grafico: que se dibuja, el periodo y los totales. */
  readonly descripcion: string;
}

interface Tramo {
  readonly desde: string;
  readonly hasta: string;
  readonly valores: number[];
}

/**
 * Las series de una pestaña Evolucion en un solo grafico (paquete final, 10/12/2026): Producido y
 * Cobrado, o Turnos y Ausentes, con la misma escala para compararlas. `null` si la serie no trae
 * dos claves con puntos.
 *
 * <p>Juntar dias en semanas o semanas en meses suma los valores del tramo, que es lo mismo que
 * hace la api al agrupar por semana: las series son cantidades o importes, nunca porcentajes.
 */
export function combinarSeries(
  serie: SerieDeReporte,
  claves: readonly string[],
): EvolucionCombinada | null {
  const elegidas = claves
    .map((clave) => serie.series?.find((s) => s.clave === clave))
    .filter((s): s is SerieDeIndicadorDeReporte => !!s && (s.puntos?.length ?? 0) > 0);
  if (elegidas.length < 2) {
    return null;
  }

  // Los puntos de todas las series comparten los tramos: se alinean por `desde`.
  const porDesde = new Map<string, Tramo>();
  elegidas.forEach((s, i) => {
    for (const punto of s.puntos ?? []) {
      const desde = punto.desde ?? '';
      const tramo = porDesde.get(desde) ?? {
        desde,
        hasta: punto.hasta ?? desde,
        valores: elegidas.map(() => 0),
      };
      tramo.valores[i] += punto.valor ?? 0;
      porDesde.set(desde, tramo);
    }
  });
  let tramos = [...porDesde.values()].sort((a, b) => a.desde.localeCompare(b.desde));
  let unidad: UnidadDeEvolucion = serie.agrupacion === 'SEMANA' ? 'semana' : 'día';
  if (tramos.length > MAXIMO_GRUPOS && unidad === 'día') {
    tramos = juntar(tramos, lunesDe);
    unidad = 'semana';
  }
  if (tramos.length > MAXIMO_GRUPOS) {
    tramos = juntar(tramos, (fecha) => `${fecha.slice(0, 7)}-01`);
    unidad = 'mes';
  }

  const grupos = tramos.map((t) => ({
    etiqueta: unidad === 'mes' ? mesCorto(t.desde) : diaCorto(t.desde),
    detalle: detalleDe(t, unidad),
    valores: t.valores,
    textos: t.valores.map((v, i) => valorDeSerie(v, elegidas[i])),
  }));
  const series = elegidas.map((s) => ({
    clave: s.clave ?? '',
    etiqueta: etiquetaClara(s.clave, s.etiqueta),
    total: valorDeSerie(s.total, s),
  }));
  const descripcion =
    `Barras agrupadas por ${unidad}, del ${fechaEnPalabras(serie.desde)} al ` +
    `${fechaEnPalabras(serie.hasta)}: ` +
    series.map((s) => `${s.etiqueta}, total ${s.total}`).join('; ') +
    '.';
  return { unidad, series, grupos, descripcion };
}

/** Junta tramos consecutivos con la misma clave de grupo, sumando sus valores. */
function juntar(tramos: readonly Tramo[], grupoDe: (fecha: string) => string): Tramo[] {
  const juntos: Tramo[] = [];
  let clave = '';
  for (const t of tramos) {
    const suya = grupoDe(t.desde);
    const ultimo = juntos.at(-1);
    if (ultimo && suya === clave) {
      juntos[juntos.length - 1] = {
        desde: ultimo.desde,
        hasta: t.hasta,
        valores: ultimo.valores.map((v, i) => v + t.valores[i]),
      };
    } else {
      juntos.push({ ...t, valores: [...t.valores] });
      clave = suya;
    }
  }
  return juntos;
}

/** El lunes de la semana de una fecha `aaaa-mm-dd`, como la semana de la api. */
function lunesDe(fecha: string): string {
  const dia = new Date(`${fecha}T00:00:00Z`);
  const corrimiento = (dia.getUTCDay() + 6) % 7;
  dia.setUTCDate(dia.getUTCDate() - corrimiento);
  return dia.toISOString().slice(0, 10);
}

const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/** `2026-05-04` → `may`, para el eje horizontal. */
function mesCorto(fecha: string): string {
  return MESES[Number(fecha.slice(5, 7)) - 1]?.slice(0, 3) ?? fecha;
}

function detalleDe(tramo: Tramo, unidad: UnidadDeEvolucion): string {
  const periodo = `del ${fechaEnPalabras(tramo.desde)} al ${fechaEnPalabras(tramo.hasta)}`;
  if (unidad === 'mes') {
    const mes = MESES[Number(tramo.desde.slice(5, 7)) - 1] ?? '';
    return `${mes.charAt(0).toUpperCase()}${mes.slice(1)} de ${tramo.desde.slice(0, 4)}, ${periodo}`;
  }
  if (unidad === 'día' || tramo.desde === tramo.hasta) {
    return fechaEnPalabras(tramo.desde);
  }
  return `Semana ${periodo}`;
}
