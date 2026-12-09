import { IaDePlataforma } from '../../../../../api/generated/model/ia-de-plataforma';
import { PlatformOrganizationResponse } from '../../../../../api/generated/model/platform-organization-response';
import { porcentajeEntero } from '../../../../../shared/components/barra-de-uso/barra-de-uso';
import { formatearCupo, formatearDolares } from '../../../../../shared/utils/dolares';
import { formatearFecha, formatearHora } from '../../../../../shared/utils/instantes';
import { diaYMes } from '../../../../../shared/utils/meses';
import { AtajoDelBloque, BarraDelBloque, ContenidoDelBloque } from '../resumen-de-centro.model';

/** Lo que el bloque necesita de la fila del listado. */
export type FilaDeIa = Pick<PlatformOrganizationResponse, 'ia' | 'iaPropia' | 'iaFaltaClave'>;

/** Solo la IA integrada tiene algo que pedirle al back: con su clave o sin IA, la fila alcanza. */
export function necesitaLecturaDeIa(centro: FilaDeIa): boolean {
  return centro.ia === true && centro.iaPropia !== true;
}

const MAX_DETALLE = 30;

/** El detalle del último error, sin punto final y recortado con "…". */
function detalleCorto(detalle: string): string {
  const limpio = detalle.replace(/[.\s]+$/, '').trim();
  return limpio.length > MAX_DETALLE ? `${limpio.slice(0, MAX_DETALLE - 1).trimEnd()}…` : limpio;
}

/** A dónde lleva el atajo: a cargar la clave, a cambiar la contratación o a la pestaña de IA. */
export function atajoDeIa(centro: FilaDeIa, ia: IaDePlataforma | null): AtajoDelBloque {
  if (!centro.ia || ia?.nivelIa === 'NINGUNA') {
    return { texto: 'Cambiar', seccion: 'suscripcion', etiqueta: 'Cambiar la contratación' };
  }
  if (faltaClave(centro, ia)) {
    return {
      texto: 'Cargar clave',
      seccion: 'ia',
      destacado: true,
      etiqueta: 'Cargar la clave de IA',
    };
  }
  return {
    texto: 'Abrir',
    seccion: 'ia',
    destacado: true,
    etiqueta: 'Abrir la inteligencia artificial del centro',
  };
}

function faltaClave(centro: FilaDeIa, ia: IaDePlataforma | null): boolean {
  return ia ? ia.estado === 'FALTA_CLAVE' : centro.iaFaltaClave === true;
}

/** "hoy 10:42" si fue hoy; si no, "el 05/12". `null` si el instante no se puede leer. */
function cuandoFue(instante: string, ahora: Date): string | null {
  const dia = formatearFecha(instante);
  if (!dia) return null;
  if (dia === formatearFecha(ahora.toISOString())) {
    const hora = formatearHora(instante);
    return hora ? `hoy ${hora}` : 'hoy';
  }
  return `el ${dia.slice(0, 5)}`;
}

function renglonDeConsultas(ia: IaDePlataforma, ahora: Date): string {
  const consultas = ia.consumo?.consultas ?? 0;
  const base = `${consultas} ${consultas === 1 ? 'consulta' : 'consultas'}`;
  const cuando = ia.ultimaConsultaRespondida ? cuandoFue(ia.ultimaConsultaRespondida, ahora) : null;
  return cuando ? `${base} · última ${cuando}` : base;
}

function barraDelCupo(
  consumo: NonNullable<IaDePlataforma['consumo']>,
  alerta: boolean,
): BarraDelBloque | null {
  if (consumo.cupoUsd === undefined || consumo.porcentajeDelCupo === undefined) return null;
  return {
    etiqueta: 'Cupo del mes',
    valor: `${formatearDolares(consumo.costoEstimadoUsd)} de ${formatearCupo(consumo.cupoUsd).replace(/^US\$ /, '')}`,
    porcentaje: Math.min(100, Math.max(0, consumo.porcentajeDelCupo)),
    tono: alerta ? 'alerta' : 'ia',
  };
}

/**
 * El contenido del bloque IA de un centro. `ia` es la lectura de la plataforma; con su clave o
 * sin IA no hace falta y puede ser `null`. `ahora` solo existe para fijar "hoy" en los tests.
 */
export function contenidoDeIa(
  centro: FilaDeIa,
  ia: IaDePlataforma | null,
  ahora: Date = new Date(),
): ContenidoDelBloque {
  if (!centro.ia || ia?.nivelIa === 'NINGUNA') {
    return { estado: { tono: 'neutro', texto: 'Sin IA' }, renglones: [] };
  }
  if (centro.iaPropia === true || ia?.nivelIa === 'PROPIA') {
    return {
      estado: { tono: 'neutro', texto: 'Clave propia' },
      renglones: ['AKINE no ve su consumo'],
    };
  }
  if (faltaClave(centro, ia)) {
    return { estado: { tono: 'alerta', texto: 'Falta la clave' }, renglones: [] };
  }
  if (!ia) {
    return { estado: { tono: 'neutro', texto: 'IA integrada' }, renglones: [] };
  }

  const consumo = ia.consumo;
  const sinConsumo = !consumo || (consumo.consultas === 0 && !consumo.costoEstimadoUsd);

  if (ia.estado === 'NO_FUNCIONA') {
    const detalle = ia.ultimoError?.detalle ? detalleCorto(ia.ultimoError.detalle) : '';
    return {
      estado: { tono: 'alerta', texto: 'No funciona' },
      renglones: detalle ? [detalle] : [],
    };
  }

  if (sinConsumo) {
    return {
      estado: { tono: 'neutro', texto: 'Sin uso' },
      renglones: [ia.ultimaConsultaRespondida ? 'sin consumo este mes' : 'nunca consultó'],
    };
  }

  const detalle =
    consumo.porcentajeDelCupo === undefined
      ? null
      : `${porcentajeEntero(consumo.porcentajeDelCupo)} %`;
  const alerta = consumo.agotado === true || consumo.superoAviso === true;
  const renglones = [renglonDeConsultas(ia, ahora)];

  if (consumo.agotado) {
    return {
      estado: { tono: 'alerta', texto: 'Cupo agotado', detalle },
      renglones,
      barra: barraDelCupo(consumo, true),
    };
  }
  if (consumo.superoAviso) {
    const llega = diaYMes(consumo.fechaEstimadaDeAgotamiento);
    return {
      estado: { tono: 'alerta', texto: 'Cerca del cupo', detalle },
      renglones: llega ? [`al ritmo actual llega al ${llega}`, ...renglones] : renglones,
      barra: barraDelCupo(consumo, true),
    };
  }
  return {
    estado: { tono: 'ok', texto: 'Funcionando', detalle },
    renglones,
    barra: barraDelCupo(consumo, alerta),
  };
}
