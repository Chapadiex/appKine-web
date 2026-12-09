import { IaDePlataforma } from '../../../../../api/generated/model/ia-de-plataforma';
import { PlatformOrganizationResponse } from '../../../../../api/generated/model/platform-organization-response';
import { porcentajeEntero } from '../../../../../shared/components/barra-de-uso/barra-de-uso';
import { formatearCupo, formatearDolares } from '../../../../../shared/utils/dolares';
import { formatearInstante } from '../../../../../shared/utils/instantes';
import { diaYMes, mesSiguiente, nombreDelMes } from '../../../../../shared/utils/meses';
import { marcaDeIa } from '../../../models/marca-de-ia';
import { MODELOS_DE_IA } from '../../../models/modelos-de-ia';
import {
  AtajoDelBloque,
  ContenidoDelBloque,
  EstadoDelBloque,
  FraseDelResumen,
} from '../resumen-de-centro.model';

/** Lo que el bloque necesita de la fila del listado. */
export type FilaDeIa = Pick<PlatformOrganizationResponse, 'ia' | 'iaPropia' | 'iaFaltaClave'>;

/** Solo la IA integrada tiene algo que pedirle al back: con su clave o sin IA, la fila alcanza. */
export function necesitaLecturaDeIa(centro: FilaDeIa): boolean {
  return centro.ia === true && centro.iaPropia !== true;
}

function estadoDe(clave: Parameters<typeof marcaDeIa>[0]): EstadoDelBloque {
  const m = marcaDeIa(clave);
  return { texto: m.texto, tono: m.clase };
}

function nombreDelModelo(id: string | undefined): string | null {
  return id ? (MODELOS_DE_IA[id]?.nombre ?? id) : null;
}

/** "diciembre" a partir de "2026-12". */
function mesEnLetras(mes: string): string {
  return nombreDelMes(mes).split(' de ')[0] ?? mes;
}

function sinPunto(texto: string): string {
  return texto.replace(/[.\s]+$/, '');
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
    return { texto: 'Cambiar la contratación', seccion: 'suscripcion' };
  }
  if (faltaClave(centro, ia)) {
    return { texto: 'Cargar la clave', seccion: 'ia', destacado: true };
  }
  return { texto: 'Abrir Inteligencia artificial', seccion: 'ia', destacado: true };
}

function faltaClave(centro: FilaDeIa, ia: IaDePlataforma | null): boolean {
  return ia ? ia.estado === 'FALTA_CLAVE' : centro.iaFaltaClave === true;
}

/**
 * El contenido del bloque IA de un centro. `ia` es la lectura de la plataforma; con su clave o
 * sin IA no hace falta y puede ser `null`.
 */
export function contenidoDeIa(centro: FilaDeIa, ia: IaDePlataforma | null): ContenidoDelBloque {
  if (!centro.ia || ia?.nivelIa === 'NINGUNA') {
    return { titular: 'No contrató IA', frases: [] };
  }
  if (centro.iaPropia === true || ia?.nivelIa === 'PROPIA') {
    return {
      titular: 'IA con su propia clave',
      frases: [{ texto: 'Por privacidad, AKINE no ve su consumo ni su configuración.' }],
    };
  }
  if (faltaClave(centro, ia)) {
    return {
      estado: estadoDe('FALTA_LA_CLAVE'),
      titular: 'Falta cargar la clave',
      frases: [{ texto: 'La IA de este centro no funciona todavía.', aviso: true }],
    };
  }
  if (!ia) {
    return { titular: 'IA integrada', frases: [] };
  }

  const consumo = ia.consumo;
  const modelo = nombreDelModelo(ia.modelo);
  const fraseDelModelo: FraseDelResumen[] = modelo ? [{ texto: `Usa ${modelo}.` }] : [];
  const ultima = formatearInstante(ia.ultimaConsultaRespondida);
  const fraseDeUltima: FraseDelResumen[] = ultima
    ? [{ texto: `Última consulta respondida el ${ultima}.` }]
    : [];

  if (ia.estado === 'NO_FUNCIONA') {
    const frases: FraseDelResumen[] = [
      { texto: 'La IA de este centro no está funcionando.', aviso: true },
    ];
    const error = ia.ultimoError;
    if (error?.detalle) {
      const cuando = formatearInstante(error.ocurridoEn);
      frases.push({
        texto: `Último error: ${sinPunto(error.detalle)}${cuando ? ` (${cuando})` : ''}.`,
        aviso: true,
      });
    }
    return {
      estado: estadoDe('NO_FUNCIONA'),
      titular: consumo ? titularDeConsumo(consumo) : 'No funciona',
      frases: [...frases, ...fraseDelModelo],
    };
  }

  if (!consumo || (consumo.consultas === 0 && !consumo.costoEstimadoUsd)) {
    return {
      estado: estadoDe('ACTIVO'),
      titular: 'Sin consumo este mes',
      frases: [...fraseDeUltima, ...fraseDelModelo],
    };
  }

  const mes = mesEnLetras(consumo.mes);
  if (consumo.agotado) {
    const hasta = mesSiguiente(consumo.mes);
    return {
      estado: estadoDe('CUPO_AGOTADO'),
      titular: 'Cupo agotado',
      bajada: `${formatearDolares(consumo.costoEstimadoUsd)} de ${formatearCupo(consumo.cupoUsd)}`,
      frases: [
        {
          texto: `Usó todo el cupo de ${mes}${hasta ? `; la IA se detiene hasta ${hasta}` : ''}.`,
          aviso: true,
        },
        ...fraseDelModelo,
      ],
    };
  }

  const frases: FraseDelResumen[] = [];
  if (consumo.porcentajeDelCupo !== undefined) {
    const pct = `${porcentajeEntero(consumo.porcentajeDelCupo)} % del cupo de ${mes}`;
    const llega = diaYMes(consumo.fechaEstimadaDeAgotamiento);
    const ritmo = llega
      ? `al ritmo actual alcanza hasta el ${llega}.`
      : 'al ritmo actual alcanza todo el mes.';
    frases.push({ texto: `${pct}; ${ritmo}`, aviso: consumo.superoAviso === true });
  }
  frases.push(...fraseDelModelo);

  return {
    estado: estadoDe(consumo.superoAviso ? 'CERCA_DEL_CUPO' : 'ACTIVO'),
    titular: titularDeConsumo(consumo),
    frases,
  };
}

function titularDeConsumo(consumo: NonNullable<IaDePlataforma['consumo']>): string {
  const gastado = formatearDolares(consumo.costoEstimadoUsd);
  return consumo.cupoUsd === undefined
    ? `${gastado} este mes`
    : `${gastado} de ${formatearCupo(consumo.cupoUsd)}`;
}
