import { ActividadDelCasoResponse } from '../../../api/generated/model/actividad-del-caso-response';
import {
  AntecedenteResponse,
  AntecedenteResponseCodigoEnum,
  AntecedenteResponseOrigenEnum,
  AntecedenteResponseTipoEnum,
} from '../../../api/generated/model/antecedente-response';
import { EvolucionDeLaPersonaCaso } from '../../../api/generated/model/evolucion-de-la-persona-caso';
import { EvolucionDelCasoItemParaHoyClaveEnum } from '../../../api/generated/model/evolucion-del-caso-item-para-hoy';
import { EvolucionDelCasoMedicionResponse } from '../../../api/generated/model/evolucion-del-caso-medicion-response';
import { EvolucionDelCasoResponse } from '../../../api/generated/model/evolucion-del-caso-response';
import { PuntoDeSerie } from '../evolucion/components/graficos/modelos-de-graficos';
import { TIPOS_DE_ANTECEDENTE } from '../models/etiquetas-de-historia';
import {
  AntecedenteDelResumen,
  CasoAnteriorDelResumen,
  ItemParaHoyDelResumen,
} from './modelos-del-resumen';

/** Una de las tres cifras de la tarjeta del caso: rótulo, valor grande y, si hay, una línea chica. */
export interface CifraDelResumen {
  readonly rotulo: string;
  readonly valor: string;
  readonly detalle: string | null;
}

/** La tarjeta del caso en tratamiento, lista para pintar. */
export interface CasoActivoDelResumen {
  readonly casoId: number;
  /** «Codo derecho · Epicondilitis». */
  readonly titulo: string;
  /** «Caso 3 · desde 05/10/2026 · Lic. Gómez». */
  readonly nota: string;
  readonly ruta: readonly (string | number)[];
  readonly sesiones: CifraDelResumen;
  readonly dolor: CifraDelResumen & { readonly puntos: readonly PuntoDeSerie[] };
  readonly meta: CifraDelResumen;
  /** «10/12» y lo que quedó dicho, en un renglón. */
  readonly ultimaSesion: { readonly fecha: string; readonly texto: string } | null;
}

/** Todo lo que el resumen clínico muestra, ya armado. */
export interface DatosDelResumen {
  /** El caso en tratamiento, o `null` si el paciente no tiene ninguno abierto. */
  readonly caso: CasoActivoDelResumen | null;
  readonly itemsParaHoy: readonly ItemParaHoyDelResumen[];
  readonly antecedentes: readonly AntecedenteDelResumen[];
  /** Los casos cerrados, el más reciente primero. */
  readonly casosAnteriores: readonly CasoAnteriorDelResumen[];
}

const NUMERO = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });

function partes(fecha: string | null | undefined): [string, string, string] | null {
  const coincide = /^(\d{4})-(\d{2})-(\d{2})/.exec(fecha ?? '');
  return coincide ? [coincide[1], coincide[2], coincide[3]] : null;
}

/** «05/10/2026». */
export function fechaCompleta(fecha: string | null | undefined): string {
  const p = partes(fecha);
  return p ? `${p[2]}/${p[1]}/${p[0]}` : '';
}

/** «10/12». */
export function diaYMes(fecha: string | null | undefined): string {
  const p = partes(fecha);
  return p ? `${p[2]}/${p[1]}` : '';
}

/** «10/2026». */
function mesYAnio(fecha: string | null | undefined): string {
  const p = partes(fecha);
  return p ? `${p[1]}/${p[0]}` : '';
}

export function rutaDeLaHistoria(personaId: number): readonly (string | number)[] {
  return ['/historia-clinica', 'personas', personaId];
}

export function rutaDelCaso(personaId: number, casoId: number): readonly (string | number)[] {
  return ['/historia-clinica', 'personas', personaId, 'casos', casoId];
}

function rutaDeEvolucion(personaId: number): readonly (string | number)[] {
  return ['/historia-clinica', 'personas', personaId, 'evolucion'];
}

function rutaDeCoberturas(personaId: number): readonly (string | number)[] {
  return ['/pacientes', personaId, 'coberturas'];
}

const esActivo = (caso: EvolucionDeLaPersonaCaso) => caso.estado === 'ACTIVO';

/** El caso en tratamiento: si hubiera más de uno, el que se abrió último. */
export function casoEnTratamiento(
  casos: readonly EvolucionDeLaPersonaCaso[],
): EvolucionDeLaPersonaCaso | null {
  return (
    casos
      .filter((c) => esActivo(c) && c.casoId !== undefined)
      .sort((a, b) => (b.abiertoEn ?? '').localeCompare(a.abiertoEn ?? ''))[0] ?? null
  );
}

/** Los casos cerrados, el que cerró más tarde primero. */
export function casosAnteriores(
  casos: readonly EvolucionDeLaPersonaCaso[],
  personaId: number,
): CasoAnteriorDelResumen[] {
  return casos
    .filter((c) => !esActivo(c) && c.casoId !== undefined)
    .sort(
      (a, b) =>
        (b.cerradoEn ?? b.abiertoEn ?? '').localeCompare(a.cerradoEn ?? a.abiertoEn ?? '') ||
        (b.numeroCaso ?? 0) - (a.numeroCaso ?? 0),
    )
    .map((c) => ({
      casoId: c.casoId as number,
      zona: c.problema?.trim() || c.diagnostico?.trim() || `Caso ${c.numeroCaso ?? ''}`.trim(),
      desde: mesYAnio(c.abiertoEn),
      hasta: mesYAnio(c.cerradoEn),
      sesiones: c.sesiones ?? 0,
      cierre: cierreDelCaso(c.motivoCierre),
      ruta: rutaDelCaso(personaId, c.casoId as number),
    }));
}

/** «alta» o el motivo en minúscula («Deriva a traumatología» → «deriva a traumatología»). */
function cierreDelCaso(motivo: string | undefined): string {
  const limpio = motivo?.trim() ?? '';
  if (limpio === '') {
    return 'cerrado';
  }
  return /^alta\b/i.test(limpio)
    ? 'alta'
    : limpio.charAt(0).toLocaleLowerCase('es') + limpio.slice(1);
}

/** Los antecedentes vigentes, con el tipo con mayúscula: «Quirúrgico: apendicectomía (2012)». */
export function antecedentesDelResumen(
  antecedentes: readonly AntecedenteResponse[] | undefined,
): AntecedenteDelResumen[] {
  return (antecedentes ?? [])
    .filter((a) => a.vigente !== false && !a.deletedAt && (a.descripcion ?? '').trim() !== '')
    .map((a) => {
      const esAlergia = a.tipo === AntecedenteResponseTipoEnum.ALERGIA;
      return {
        tipo: a.tipo ? TIPOS_DE_ANTECEDENTE[a.tipo] : 'Otro',
        texto: [a.descripcion?.trim(), a.anio ? `(${a.anio})` : null].filter(Boolean).join(' '),
        precaucion: esAlergia || (a.codigo !== undefined && CODIGOS_DE_PRECAUCION.has(a.codigo)),
        esAlergia,
        declarado: a.origen === AntecedenteResponseOrigenEnum.DECLARADO,
      };
    });
}

/** Condiciones médicas que cambian lo que se puede hacer en la sesión (electroterapia, carga, calor). */
const CODIGOS_DE_PRECAUCION: ReadonlySet<AntecedenteResponseCodigoEnum> = new Set([
  AntecedenteResponseCodigoEnum.MARCAPASOS,
  AntecedenteResponseCodigoEnum.EMBARAZO,
  AntecedenteResponseCodigoEnum.CANCER,
  AntecedenteResponseCodigoEnum.EPILEPSIA,
  AntecedenteResponseCodigoEnum.CARDIOPATIA,
  AntecedenteResponseCodigoEnum.ANTICOAGULADO,
  AntecedenteResponseCodigoEnum.OSTEOPOROSIS,
]);

/** «11 de 14» del texto «Sesión 11 de 14 del plan» que escribe el servidor. */
function sesionesDelPlan(
  evolucion: EvolucionDelCasoResponse,
  sesionesDelCaso: number,
): CifraDelResumen {
  const rotulo = 'Sesiones del plan';
  const item = evolucion.paraHoy?.items?.find(
    (i) => i.clave === EvolucionDelCasoItemParaHoyClaveEnum.SESION_DEL_PLAN,
  );
  const texto = item?.texto ?? '';
  const completo = /(\d+)\s+de\s+(\d+)/.exec(texto);
  if (completo) {
    const hechas = Number(completo[1]);
    const total = Number(completo[2]);
    const quedan = Math.max(0, total - hechas);
    return {
      rotulo,
      valor: `${hechas} de ${total}`,
      detalle: quedan === 0 ? 'Plan completo' : quedan === 1 ? 'Queda 1' : `Quedan ${quedan}`,
    };
  }
  const sinTotal = /(\d+)/.exec(texto);
  if (sinTotal) {
    return { rotulo, valor: sinTotal[1], detalle: null };
  }
  if (/sin plan/i.test(texto)) {
    return { rotulo, valor: 'Sin plan activo', detalle: null };
  }
  return { rotulo, valor: String(sesionesDelCaso), detalle: null };
}

function dolorDelCaso(evolucion: EvolucionDelCasoResponse): CasoActivoDelResumen['dolor'] {
  const puntos = (evolucion.sesiones ?? [])
    .filter((s) => s.presente !== false && s.dolor !== undefined && s.dolor !== null && s.fecha)
    .map((s): PuntoDeSerie => ({ x: s.fecha as string, y: s.dolor as number }));
  const rotulo = 'Dolor (0–10)';
  if (puntos.length === 0) {
    return { rotulo, valor: 'Sin registros', detalle: null, puntos };
  }
  const primero = puntos[0].y;
  const ultimo = puntos[puntos.length - 1].y;
  return {
    rotulo,
    valor:
      puntos.length === 1
        ? NUMERO.format(ultimo)
        : `${NUMERO.format(primero)} → ${NUMERO.format(ultimo)}`,
    detalle: null,
    puntos,
  };
}

/** La actividad del paciente (mejor si tiene meta) y, si no hay, una medida con meta. */
function medidaDeLaMeta(
  mediciones: readonly EvolucionDelCasoMedicionResponse[],
): EvolucionDelCasoMedicionResponse | null {
  const conMeta = (m: EvolucionDelCasoMedicionResponse) =>
    m.meta?.valor !== undefined && m.meta.valor !== null;
  return (
    mediciones.find((m) => m.actividad && conMeta(m)) ??
    mediciones.find((m) => m.actividad) ??
    mediciones.find(conMeta) ??
    null
  );
}

function metaDelCaso(
  evolucion: EvolucionDelCasoResponse,
  actividades: readonly ActividadDelCasoResponse[],
): CifraDelResumen {
  const medida = medidaDeLaMeta(evolucion.indicadores?.mediciones ?? []);
  if (medida) {
    const ultimo = medida.serie?.ultimo;
    const primero = medida.serie?.primero;
    const objetivo = medida.meta?.valor ?? (medida.actividad ? medida.maximo : undefined);
    const unidad = medida.actividad ? '' : (medida.unidad ?? '');
    const con = (n: number) => (unidad ? `${NUMERO.format(n)} ${unidad}` : NUMERO.format(n));
    const conVarias = (medida.serie?.puntos?.length ?? 0) > 1;
    return {
      rotulo: `Meta · ${medida.nombre ?? 'Sin nombre'}`,
      valor:
        ultimo === undefined || ultimo === null
          ? 'Sin valores todavía'
          : objetivo === undefined || objetivo === null
            ? con(ultimo)
            : `${NUMERO.format(ultimo)} de ${con(objetivo)}`,
      detalle:
        conVarias && primero !== undefined && primero !== null
          ? `Empezó en ${NUMERO.format(primero)}`
          : null,
    };
  }
  const primera = [...actividades].sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0))[0];
  if (primera?.nombre) {
    return { rotulo: `Meta · ${primera.nombre}`, valor: 'Sin valores todavía', detalle: null };
  }
  return { rotulo: 'Meta', valor: 'Sin metas cargadas', detalle: null };
}

function ultimaSesion(evolucion: EvolucionDelCasoResponse): CasoActivoDelResumen['ultimaSesion'] {
  const ultima = evolucion.desdeLaUltimaSesion;
  const texto = (ultima?.quedoDicho ?? []).filter((t) => t.trim() !== '').join(' · ');
  const fecha = diaYMes(ultima?.fecha);
  return fecha && texto ? { fecha, texto } : null;
}

/** La tarjeta del caso en tratamiento. */
export function casoActivoDelResumen(
  caso: EvolucionDeLaPersonaCaso,
  evolucion: EvolucionDelCasoResponse,
  actividades: readonly ActividadDelCasoResponse[],
  personaId: number,
): CasoActivoDelResumen {
  const casoId = caso.casoId as number;
  const titulo = caso.problema?.trim() || caso.diagnostico?.trim() || '';
  return {
    casoId,
    titulo: titulo || `Caso ${caso.numeroCaso ?? ''}`.trim(),
    nota: [
      `Caso ${caso.numeroCaso ?? ''}`.trim(),
      caso.abiertoEn ? `desde ${fechaCompleta(caso.abiertoEn)}` : null,
      caso.profesionalPrincipal?.trim() || null,
    ]
      .filter(Boolean)
      .join(' · '),
    ruta: rutaDelCaso(personaId, casoId),
    sesiones: sesionesDelPlan(evolucion, caso.sesiones ?? evolucion.sesionesPresentes ?? 0),
    dolor: dolorDelCaso(evolucion),
    meta: metaDelCaso(evolucion, actividades),
    ultimaSesion: ultimaSesion(evolucion),
  };
}

/** Lo que `?medida=` entiende: «código-lateralidad» o, si no se reconoce la medida, su nombre. */
function claveDeLaMedida(evolucion: EvolucionDelCasoResponse, nombre: string): string | null {
  // El servidor nombra la medida atrasada con el lado al final («Fuerza de prensión derecha»);
  // la medición trae el nombre sin el lado y la lateralidad aparte.
  const normal = (texto: string) => texto.trim().toLocaleLowerCase('es');
  const buscado = normal(nombre);
  const medida = (evolucion.indicadores?.mediciones ?? []).find((m) => {
    if (!m.nombre) {
      return false;
    }
    const lado = m.lateralidad ? LADO_EN_EL_NOMBRE[m.lateralidad] : undefined;
    return normal(m.nombre) === buscado || (!!lado && normal(`${m.nombre} ${lado}`) === buscado);
  });
  if (!medida?.codigo) {
    return null;
  }
  // «<código>-<lateralidad>» distingue la fila del lado derecho de la del izquierdo (W4).
  return medida.lateralidad ? `${medida.codigo}-${medida.lateralidad}` : medida.codigo;
}

const LADO_EN_EL_NOMBRE: Readonly<Record<string, string>> = {
  DERECHA: 'derecha',
  IZQUIERDA: 'izquierda',
  BILATERAL: 'bilateral',
};

/**
 * «Para hoy»: lo del servidor sin la sesión del plan ni el turno de hoy (ya están en las cifras y
 * en la tarjeta del turno) y las medidas atrasadas. Los avisos de la ficha los agrega el componente
 * al final.
 */
export function itemsParaHoy(
  evolucion: EvolucionDelCasoResponse | null,
  personaId: number,
): ItemParaHoyDelResumen[] {
  const items: ItemParaHoyDelResumen[] = [];
  for (const item of evolucion?.paraHoy?.items ?? []) {
    if (
      item.clave === EvolucionDelCasoItemParaHoyClaveEnum.SESION_DEL_PLAN ||
      item.clave === EvolucionDelCasoItemParaHoyClaveEnum.TURNO_HOY ||
      !item.texto
    ) {
      continue;
    }
    const aCoberturas = item.clave === EvolucionDelCasoItemParaHoyClaveEnum.AUTORIZACIONES;
    items.push({
      texto: item.texto,
      requiereAccion: item.requiereAccion === true,
      ruta: aCoberturas ? rutaDeCoberturas(personaId) : rutaDeEvolucion(personaId),
      ...(aCoberturas ? {} : { query: { seccion: 'sesiones' } }),
    });
  }
  for (const medida of evolucion?.desdeLaUltimaSesion?.medidasAtrasadas ?? []) {
    if (!evolucion || !medida.nombre) {
      continue;
    }
    const n = medida.sesionesDesde ?? 0;
    items.push({
      texto: `${medida.nombre} medida hace ${n} ${n === 1 ? 'sesión' : 'sesiones'}`,
      requiereAccion: true,
      ruta: rutaDeEvolucion(personaId),
    });
    const clave = claveDeLaMedida(evolucion, medida.nombre);
    if (clave) {
      items[items.length - 1] = { ...items[items.length - 1], query: { medida: clave } };
    }
  }
  return items;
}
