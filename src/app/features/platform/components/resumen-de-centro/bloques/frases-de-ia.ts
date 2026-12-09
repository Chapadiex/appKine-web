import { IaDePlataforma } from '../../../../../api/generated/model/ia-de-plataforma';
import { PlatformOrganizationResponse } from '../../../../../api/generated/model/platform-organization-response';
import { porcentajeEntero } from '../../../../../shared/components/barra-de-uso/barra-de-uso';
import { formatearCupo, formatearDolares } from '../../../../../shared/utils/dolares';
import { formatearFecha, formatearHora } from '../../../../../shared/utils/instantes';
import { diaYMes } from '../../../../../shared/utils/meses';
import { AtajoDelBloque, ContenidoDelBloque, RenglonDelBloque } from '../resumen-de-centro.model';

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
  const corto =
    limpio.length > MAX_DETALLE ? `${limpio.slice(0, MAX_DETALLE - 1).trimEnd()}…` : limpio;
  return corto.charAt(0).toUpperCase() + corto.slice(1);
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

function renglonDeConsultas(ia: IaDePlataforma, ahora: Date): RenglonDelBloque {
  const consultas = ia.consumo?.consultas ?? 0;
  const base = `${consultas} ${consultas === 1 ? 'consulta' : 'consultas'}`;
  const cuando = ia.ultimaConsultaRespondida ? cuandoFue(ia.ultimaConsultaRespondida, ahora) : null;
  return { texto: cuando ? `${base} · última ${cuando}` : base };
}

/** "US$ 4,10 de 10"; sin cupo, solo el gasto. */
function montoDelMes(consumo: NonNullable<IaDePlataforma['consumo']>): string {
  const gastado = formatearDolares(consumo.costoEstimadoUsd);
  return consumo.cupoUsd === undefined
    ? gastado
    : `${gastado} de ${formatearCupo(consumo.cupoUsd).replace(/^US\$ /, '')}`;
}

/** "US$ 10 de 10": el gasto con el formato corto del cupo, sin ",00". */
function montoDelCupoLleno(consumo: NonNullable<IaDePlataforma['consumo']>): string {
  const gastado = formatearCupo(consumo.costoEstimadoUsd);
  return consumo.cupoUsd === undefined
    ? gastado
    : `${gastado} de ${formatearCupo(consumo.cupoUsd).replace(/^US\$ /, '')}`;
}

function barraDelCupo(
  consumo: NonNullable<IaDePlataforma['consumo']>,
  alerta: boolean,
): ContenidoDelBloque['barra'] {
  if (consumo.cupoUsd === undefined || consumo.porcentajeDelCupo === undefined) return null;
  const porcentaje = Math.min(100, Math.max(0, consumo.porcentajeDelCupo));
  return alerta ? { porcentaje, alerta: true } : { porcentaje };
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
    return { titular: 'Sin IA', renglones: [] };
  }
  if (centro.iaPropia === true || ia?.nivelIa === 'PROPIA') {
    return { titular: 'Clave propia', renglones: [{ texto: 'AKINE no ve su consumo' }] };
  }
  if (faltaClave(centro, ia)) {
    return { titular: 'Falta la clave', atencion: true, renglones: [] };
  }
  if (!ia) {
    return { titular: 'IA integrada', renglones: [] };
  }

  const consumo = ia.consumo;
  const sinConsumo = !consumo || (consumo.consultas === 0 && !consumo.costoEstimadoUsd);

  if (ia.estado === 'NO_FUNCIONA') {
    const detalle = ia.ultimoError?.detalle ? detalleCorto(ia.ultimoError.detalle) : '';
    return {
      titular: 'No funciona',
      atencion: true,
      renglones: detalle ? [{ texto: detalle, aviso: true }] : [],
    };
  }

  if (sinConsumo) {
    return {
      titular: 'Sin uso',
      renglones: [
        { texto: ia.ultimaConsultaRespondida ? 'Sin consumo este mes' : 'Nunca consultó' },
      ],
    };
  }

  const detalle =
    consumo.porcentajeDelCupo === undefined
      ? null
      : `${porcentajeEntero(consumo.porcentajeDelCupo)} %`;
  const consultas = renglonDeConsultas(ia, ahora);

  if (consumo.agotado) {
    return {
      titular: 'Cupo agotado',
      detalle,
      atencion: true,
      barra: barraDelCupo(consumo, true),
      renglones: [{ texto: montoDelCupoLleno(consumo) }],
    };
  }
  if (consumo.superoAviso) {
    const llega = diaYMes(consumo.fechaEstimadaDeAgotamiento);
    return {
      titular: montoDelMes(consumo),
      detalle,
      atencion: true,
      barra: barraDelCupo(consumo, true),
      renglones: llega
        ? [{ texto: `Al ritmo actual llega al ${llega}`, aviso: true }, consultas]
        : [consultas],
    };
  }
  return {
    titular: montoDelMes(consumo),
    detalle,
    barra: barraDelCupo(consumo, false),
    renglones: [consultas],
  };
}
