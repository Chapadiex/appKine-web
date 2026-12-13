import {
  EventoDelPlan,
  EstadoDeLectura,
  Hueco,
  MedidaDeLaTabla,
  PuntoDeSerie,
  SesionDelGrafico,
  TratamientoDelGrafico,
} from '../components/graficos/modelos-de-graficos';
import { EvolucionDelCasoMedicionResponse } from '../../../../api/generated/model/evolucion-del-caso-medicion-response';
import { EvolucionDelCasoResponse } from '../../../../api/generated/model/evolucion-del-caso-response';
import { EvolucionDelCasoSesion } from '../../../../api/generated/model/evolucion-del-caso-sesion';
import { conUnidad } from './evolucion-vista';

/**
 * Traduce la respuesta de la evolución del caso (contrato 0.239.0) a la entrada de los gráficos.
 * Los gráficos no conocen la API; acá no se calcula nada clínico: lecturas, huecos, eventos y
 * textos llegan armados del servidor y solo cambian de forma.
 */

/** Las sesiones presentes y cerradas del caso, en orden: cada una es una vertical del gráfico. */
export function sesionesDelGrafico(evolucion: EvolucionDelCasoResponse): SesionDelGrafico[] {
  return (evolucion.sesiones ?? [])
    .filter((s) => !!s.fecha)
    .map((s) => ({
      sesionId: s.sesionId === undefined ? undefined : String(s.sesionId),
      fecha: s.fecha as string,
      numero: s.numero ?? 0,
      dolor: s.dolor ?? null,
      refiere: s.refiere ?? null,
      practicas: (s.practicas ?? []).map(String),
      presente: s.presente ?? true,
    }));
}

/** Los tratamientos del caso, ya ordenados por el servidor por la primera sesión en que aparecen. */
export function tratamientosDelGrafico(
  evolucion: EvolucionDelCasoResponse,
): TratamientoDelGrafico[] {
  return (evolucion.indicadores?.tratamientos ?? [])
    .filter((t) => t.practicaId !== undefined)
    .map((t) => ({
      id: String(t.practicaId),
      nombre: t.practica ?? 'Práctica',
      total: t.sesiones ?? 0,
    }));
}

export function huecosDelGrafico(evolucion: EvolucionDelCasoResponse): Hueco[] {
  return (evolucion.huecos ?? [])
    .filter((h) => !!h.desde && !!h.hasta)
    .map((h) => ({ desde: h.desde as string, hasta: h.hasta as string, texto: h.texto ?? '' }));
}

export function eventosDelGrafico(evolucion: EvolucionDelCasoResponse): EventoDelPlan[] {
  return (evolucion.eventosDelPlan ?? [])
    .filter((e) => !!e.fecha)
    .map((e) => ({ fecha: e.fecha as string, texto: e.texto ?? '' }));
}

/** El dolor de cada sesión presente que lo registró, en orden. */
export function puntosDelDolor(evolucion: EvolucionDelCasoResponse): PuntoDeSerie[] {
  return (evolucion.sesiones ?? [])
    .filter(
      (s): s is EvolucionDelCasoSesion & { fecha: string; dolor: number } =>
        s.presente !== false && !!s.fecha && s.dolor !== null && s.dolor !== undefined,
    )
    .map((s) => ({
      x: s.fecha,
      y: s.dolor,
      sesionId: s.sesionId === undefined ? undefined : String(s.sesionId),
    }));
}

/** Los puntos de una medida, en orden cronológico. */
export function puntosDeMedida(medida: EvolucionDelCasoMedicionResponse): PuntoDeSerie[] {
  return (medida.serie?.puntos ?? [])
    .filter((p) => !!p.fecha && p.valor !== undefined && p.valor !== null)
    .map((p) => ({
      x: p.fecha as string,
      y: p.valor as number,
      sesionId: p.sesionId === undefined ? undefined : String(p.sesionId),
    }));
}

/** Los grupos de la tabla, en el orden de la maqueta: la función primero y el dolor aparte. */
export const GRUPO_FUNCION = 'Función';
export const GRUPO_DOLOR = 'Dolor';
export const GRUPO_OTRO = 'Otro';
const NOMBRES_DE_GRUPO: Readonly<Record<string, string>> = {
  FUNCION: GRUPO_FUNCION,
  MOVILIDAD: 'Movilidad',
  FUERZA: 'Fuerza',
  EDEMA: 'Edema',
  EQUILIBRIO: 'Equilibrio',
  OTRO: GRUPO_OTRO,
};
const ORDEN_DE_GRUPOS = [
  GRUPO_FUNCION,
  GRUPO_DOLOR,
  'Movilidad',
  'Fuerza',
  'Edema',
  'Equilibrio',
  GRUPO_OTRO,
];

/** El grupo de la medida (`GrupoDeMedida` de la API) en palabras; sin grupo conocido, «Otro». */
export function grupoDeMedida(grupo: string | null | undefined): string {
  return NOMBRES_DE_GRUPO[(grupo ?? '').toUpperCase()] ?? GRUPO_OTRO;
}

/** El código de la medida global LEFS: la función del caso cuando se tomó. */
export const CODIGO_LEFS = 'LEFS';

const ESTADOS: readonly EstadoDeLectura[] = [
  'POCOS_DATOS',
  'EMPEZO_BAJO',
  'MEJORA_IMPORTANTE',
  'MEJORA',
  'SIN_CAMBIO',
  'EMPEORA',
];

function estadoDeLectura(estado: string | undefined): EstadoDeLectura {
  return ESTADOS.find((e) => e === estado) ?? 'SIN_CAMBIO';
}

function sentido(mejoraCuando: string | undefined | null): string {
  if (mejoraCuando === 'SUBE') {
    return 'mejora cuando sube';
  }
  return mejoraCuando === 'BAJA' ? 'mejora cuando baja' : '';
}

function lado(lateralidad: string | null | undefined): string {
  if (lateralidad === 'IZQUIERDA') {
    return 'lado izquierdo';
  }
  return lateralidad === 'DERECHA' ? 'lado derecho' : '';
}

/** Sesiones presentes después de la fecha dada (para el dolor, que no viene calculado). */
function presentesDespuesDe(evolucion: EvolucionDelCasoResponse, fecha: string): number {
  return (evolucion.sesiones ?? []).filter(
    (s) => s.presente !== false && !!s.fecha && (s.fecha as string) > fecha,
  ).length;
}

/** La fila del dolor: escala fija de 0 a 10, lectura del servidor (D5). */
export function filaDelDolor(evolucion: EvolucionDelCasoResponse): MedidaDeLaTabla | null {
  const puntos = puntosDelDolor(evolucion);
  if (puntos.length === 0) {
    return null;
  }
  const primero = puntos[0];
  const ultimo = puntos[puntos.length - 1];
  const cambio = evolucion.cambioDelDolor;
  return {
    clave: 'dolor',
    nombre: 'Dolor',
    detalle: '0 a 10 · mejora cuando baja',
    grupo: GRUPO_DOLOR,
    unidad: 'puntos',
    primero: { valor: primero.y, fecha: primero.x },
    ultimo: { valor: ultimo.y, fecha: ultimo.x },
    sesionesDesdeUltima: presentesDespuesDe(evolucion, ultimo.x),
    cambio: ultimo.y - primero.y,
    lectura: { estado: estadoDeLectura(cambio?.estado), texto: cambio?.texto ?? '' },
    referencia: 'Referencia: 2 puntos y 30 %, con promedios',
    cambioImportante: 2,
    mejoraCuando: 'BAJA',
    meta: null,
    puntos,
    esDolor: true,
  };
}

/** La fila de una medida, o `null` si todavía no tiene tomas. */
export function filaDeMedida(medida: EvolucionDelCasoMedicionResponse): MedidaDeLaTabla | null {
  const puntos = puntosDeMedida(medida);
  if (puntos.length === 0) {
    return null;
  }
  const primero = puntos[0];
  const ultimo = puntos[puntos.length - 1];
  const unidad = medida.unidad ?? '';
  const escala = unidad === '/10' ? '0 a 10' : unidad;
  const meta = medida.meta;
  const mejoraCuando =
    medida.mejoraCuando === 'SUBE' || medida.mejoraCuando === 'BAJA' ? medida.mejoraCuando : null;
  // Las actividades comparten ids con las definiciones: la clave es el código («ACTIVIDAD_7»).
  const codigo = medida.codigo ?? null;
  return {
    clave: `${codigo ?? `${medida.actividad ? 'actividad' : 'medida'}-${medida.definicionId}`}-${medida.lateralidad ?? ''}`,
    codigo,
    nombre: medida.nombre ?? 'Medida',
    detalle: [escala, lado(medida.lateralidad), sentido(medida.mejoraCuando)]
      .filter((parte) => !!parte)
      .join(' · '),
    grupo: grupoDeMedida(medida.grupo),
    unidad,
    primero: { valor: primero.y, fecha: primero.x },
    ultimo: { valor: ultimo.y, fecha: ultimo.x },
    sesionesDesdeUltima: medida.sesionesDesdeUltima ?? 0,
    cambio: ultimo.y - primero.y,
    lectura: {
      estado: estadoDeLectura(medida.lectura?.estado),
      texto: medida.lectura?.texto ?? '',
    },
    referencia:
      medida.cambioImportante === null || medida.cambioImportante === undefined
        ? null
        : `Referencia: ${conUnidad(medida.cambioImportante, unidad)}`,
    cambioImportante: medida.cambioImportante ?? null,
    mejoraCuando,
    meta:
      meta && meta.valor !== undefined && meta.valor !== null
        ? {
            valor: meta.valor,
            fecha: meta.fechaObjetivo ?? null,
            // Lo que falta en el sentido en que mejora: en una medida que baja, la meta está abajo.
            faltan: mejoraCuando === 'BAJA' ? ultimo.y - meta.valor : meta.valor - ultimo.y,
          }
        : null,
    // Las actividades van de 0 a 10 aunque el servidor no mande el rango.
    minimo: medida.minimo ?? (medida.actividad ? 0 : null),
    maximo: medida.maximo ?? (medida.actividad ? 10 : null),
    puntos,
    esDolor: false,
    esActividad: medida.actividad === true,
  };
}

/** «Todas las medidas»: el dolor y cada medida con tomas, agrupados en el orden de la maqueta. */
export function medidasDeLaTabla(evolucion: EvolucionDelCasoResponse): MedidaDeLaTabla[] {
  const filas = [
    filaDelDolor(evolucion),
    ...(evolucion.indicadores?.mediciones ?? []).map(filaDeMedida),
  ].filter((fila): fila is MedidaDeLaTabla => fila !== null);
  // `sort` es estable: dentro de cada grupo queda el orden del servidor.
  return filas.sort((a, b) => ORDEN_DE_GRUPOS.indexOf(a.grupo) - ORDEN_DE_GRUPOS.indexOf(b.grupo));
}
