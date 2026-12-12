import {
  CasoClinico,
  CasoClinicoEstadoEnum,
  CasoClinicoLateralidadEnum,
  CasoClinicoZonaEnum,
} from '../../../api/generated/model/caso-clinico';
import { MetaDelCasoResponseLateralidadEnum } from '../../../api/generated/model/meta-del-caso-response';
import { CasoEventoTipoEnum } from '../../../api/generated/model/caso-evento';
import {
  CasoProfesional,
  CasoProfesionalRolEnum,
} from '../../../api/generated/model/caso-profesional';
import { PlanTratamientoEstadoEnum } from '../../../api/generated/model/plan-tratamiento';

/**
 * Rotulos de casos y planes (D-b, D-c). Salen de los enums generados: un valor nuevo del contrato
 * no compila sin su rotulo.
 */
export const ESTADOS_DE_CASO: Readonly<Record<CasoClinicoEstadoEnum, string>> = {
  ACTIVO: 'Activo',
  CERRADO: 'Cerrado',
};

export const ROLES_EN_CASO: Readonly<Record<CasoProfesionalRolEnum, string>> = {
  RESPONSABLE: 'Responsable',
  TRATANTE: 'Tratante',
};

export const EVENTOS_DE_CASO: Readonly<Record<CasoEventoTipoEnum, string>> = {
  APERTURA: 'Apertura',
  EDICION: 'Edicion',
  CIERRE: 'Cierre',
  REAPERTURA: 'Reapertura',
  CAMBIO_DE_EQUIPO: 'Cambio de equipo',
};

/** Region del cuerpo del caso (0.239.0, D2). El orden es el de la lista: de la cabeza a los pies. */
export const ZONAS_DEL_CASO: Readonly<Record<CasoClinicoZonaEnum, string>> = {
  CABEZA_ATM: 'Cabeza y ATM',
  CERVICAL: 'Columna cervical',
  DORSAL: 'Columna dorsal',
  LUMBAR: 'Columna lumbar',
  SACRO_COXIS: 'Sacro y coxis',
  TORAX: 'Tórax',
  ABDOMEN_PELVIS: 'Abdomen y pelvis',
  HOMBRO: 'Hombro',
  BRAZO: 'Brazo',
  CODO: 'Codo',
  ANTEBRAZO: 'Antebrazo',
  MUNECA_MANO: 'Muñeca y mano',
  CADERA: 'Cadera',
  MUSLO: 'Muslo',
  RODILLA: 'Rodilla',
  PIERNA: 'Pierna',
  TOBILLO_PIE: 'Tobillo y pie',
  HEMICUERPO: 'Hemicuerpo',
  GENERAL: 'General',
  OTRA: 'Otra',
};

export const LADOS_DEL_CASO: Readonly<Record<CasoClinicoLateralidadEnum, string>> = {
  IZQUIERDA: 'Izquierda',
  DERECHA: 'Derecha',
  BILATERAL: 'Ambos lados',
  NO_APLICA: 'No aplica',
};

/** Lado de una meta: una medida se toma de un lado o sin lado, nunca de los dos juntos. */
export const LADOS_DE_META: Readonly<Record<MetaDelCasoResponseLateralidadEnum, string>> = {
  IZQUIERDA: 'Izquierda',
  DERECHA: 'Derecha',
  NO_APLICA: 'Sin lado',
};

/**
 * Las zonas axiales no tienen lado: el contrato las guarda con `NO_APLICA` y la pantalla no lo
 * ofrece.
 */
const ZONAS_SIN_LADO: ReadonlySet<string> = new Set([
  'CABEZA_ATM',
  'CERVICAL',
  'DORSAL',
  'LUMBAR',
  'SACRO_COXIS',
  'TORAX',
  'ABDOMEN_PELVIS',
  'HEMICUERPO',
  'GENERAL',
]);

export function zonaTieneLado(zona: string | null | undefined): boolean {
  return !!zona && !ZONAS_SIN_LADO.has(zona);
}

/** "Rodilla · Derecha", "Columna lumbar" o "Sin zona" para un caso viejo que no la tiene. */
export function zonaDelCaso(caso: Pick<CasoClinico, 'zona' | 'lateralidad'> | null): string {
  const zona = caso?.zona;
  if (!zona) return 'Sin zona';
  const nombre = ZONAS_DEL_CASO[zona] ?? zona;
  const lado = caso?.lateralidad;
  return lado && lado !== 'NO_APLICA' ? `${nombre} · ${LADOS_DEL_CASO[lado] ?? lado}` : nombre;
}

export const ESTADOS_DE_PLAN: Readonly<Record<PlanTratamientoEstadoEnum, string>> = {
  BORRADOR: 'Borrador',
  ACTIVO: 'Activo',
  SUSPENDIDO: 'Suspendido',
  FINALIZADO: 'Finalizado',
};

/** Quien sigue en el caso: el que salio tiene fecha de `hasta` y sigue figurando como historia. */
export function esVigente(integrante: CasoProfesional): boolean {
  return integrante.vigente !== false && integrante.hasta === undefined;
}

/**
 * Una fecha `YYYY-MM-DD` en dia/mes/año. Solo para fechas de calendario (una vigencia): un
 * instante se muestra con `fechaYHora`, que lo pasa a la zona local.
 */
export function diaEnPalabras(valor: string | undefined): string {
  if (!valor) return 'sin fecha';
  const [anio, mes, dia] = valor.slice(0, 10).split('-');
  return dia && mes && anio ? `${dia}/${mes}/${anio}` : valor;
}
