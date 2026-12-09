import { IaDePlataforma } from '../../../../../api/generated/model/ia-de-plataforma';
import { PlatformOrganizationResponse } from '../../../../../api/generated/model/platform-organization-response';
import { porcentajeEntero } from '../../../../../shared/components/barra-de-uso/barra-de-uso';
import { formatearCupo, formatearDolares } from '../../../../../shared/utils/dolares';
import { diaYMes, mesSiguiente } from '../../../../../shared/utils/meses';
import { MODELOS_DE_IA } from '../../../models/modelos-de-ia';
import { AtajoDelBloque, ContenidoDelBloque } from '../resumen-de-centro.model';

/** Lo que el bloque necesita de la fila del listado. */
export type FilaDeIa = Pick<PlatformOrganizationResponse, 'ia' | 'iaPropia' | 'iaFaltaClave'>;

/** Solo la IA integrada tiene algo que pedirle al back: con su clave o sin IA, la fila alcanza. */
export function necesitaLecturaDeIa(centro: FilaDeIa): boolean {
  return centro.ia === true && centro.iaPropia !== true;
}

function nombreDelModelo(id: string | undefined): string | null {
  return id ? (MODELOS_DE_IA[id]?.nombre ?? id) : null;
}

const MAX_DETALLE = 40;

/** El detalle del último error, sin punto final y recortado con "…". */
function detalleCorto(detalle: string): string {
  const limpio = detalle.replace(/[.\s]+$/, '').trim();
  return limpio.length > MAX_DETALLE ? `${limpio.slice(0, MAX_DETALLE - 1).trimEnd()}…` : limpio;
}

/** El porcentaje de la barra del cupo, o `null` si no hay barra que mostrar. */
export function porcentajeDeLaBarra(ia: IaDePlataforma | null): number | null {
  const c = ia?.consumo;
  if (ia?.nivelIa !== 'INTEGRADA' || ia.estado === 'FALTA_CLAVE' || !c) return null;
  if (c.cupoUsd === undefined || c.porcentajeDelCupo === undefined) return null;
  // Sin consumo el titular ya lo dice: una barra vacía no suma.
  if (c.consultas === 0 && !c.costoEstimadoUsd) return null;
  return c.porcentajeDelCupo;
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

/**
 * El contenido del bloque IA de un centro. `ia` es la lectura de la plataforma; con su clave o
 * sin IA no hace falta y puede ser `null`. "Funcionando" no se escribe: se sobreentiende si no
 * hay aviso.
 */
export function contenidoDeIa(centro: FilaDeIa, ia: IaDePlataforma | null): ContenidoDelBloque {
  if (!centro.ia || ia?.nivelIa === 'NINGUNA') {
    return { titular: 'No contrató IA', datos: [], avisos: [] };
  }
  if (centro.iaPropia === true || ia?.nivelIa === 'PROPIA') {
    return {
      titular: 'IA con su propia clave',
      datos: ['AKINE no ve su consumo'],
      avisos: [],
    };
  }
  if (faltaClave(centro, ia)) {
    return { titular: 'Falta la clave', datos: [], avisos: ['falta cargar la clave'] };
  }
  if (!ia) {
    return { titular: 'IA integrada', datos: [], avisos: [] };
  }

  const consumo = ia.consumo;
  const modelo = nombreDelModelo(ia.modelo);
  const datosDelModelo = modelo ? [modelo] : [];
  const sinConsumo = !consumo || (consumo.consultas === 0 && !consumo.costoEstimadoUsd);

  if (ia.estado === 'NO_FUNCIONA') {
    const detalle = ia.ultimoError?.detalle ? detalleCorto(ia.ultimoError.detalle) : '';
    return {
      titular: consumo && !sinConsumo ? titularDeConsumo(consumo) : 'No funciona',
      datos: datosDelModelo,
      avisos: detalle ? ['no funciona', detalle] : ['no funciona'],
    };
  }

  if (sinConsumo) {
    return { titular: 'Sin consumo este mes', datos: datosDelModelo, avisos: [] };
  }

  if (consumo.agotado) {
    const hasta = mesSiguiente(consumo.mes);
    return {
      titular: titularDeConsumo(consumo),
      datos: datosDelModelo,
      avisos: [hasta ? `cupo agotado hasta ${hasta}` : 'cupo agotado'],
    };
  }

  const datos: string[] = [];
  if (consumo.porcentajeDelCupo !== undefined) {
    datos.push(`${porcentajeEntero(consumo.porcentajeDelCupo)} %`);
  }
  datos.push(...datosDelModelo);
  if (consumo.porcentajeDelCupo !== undefined) {
    const llega = diaYMes(consumo.fechaEstimadaDeAgotamiento);
    datos.push(llega ? `alcanza hasta el ${llega}` : 'alcanza el mes');
  }

  return {
    titular: titularDeConsumo(consumo),
    datos,
    avisos: consumo.superoAviso ? ['cerca del cupo'] : [],
  };
}

function titularDeConsumo(consumo: NonNullable<IaDePlataforma['consumo']>): string {
  const gastado = formatearDolares(consumo.costoEstimadoUsd);
  if (consumo.cupoUsd === undefined) return `${gastado} este mes`;
  return `${gastado} de ${formatearCupo(consumo.cupoUsd).replace(/^US\$ /, '')}`;
}
