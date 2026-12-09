import { CobroDeSuscripcionResponse } from '../../../../../api/generated/model/cobro-de-suscripcion-response';
import { DebitoAutomaticoResponse } from '../../../../../api/generated/model/debito-automatico-response';
import { PlatformOrganizationResponse } from '../../../../../api/generated/model/platform-organization-response';
import { formatearImporte } from '../../../../../shared/utils/importe-en-texto';
import { formatearFecha } from '../../../../../shared/utils/instantes';
import {
  MarcaDeEstado,
  diasRestantes,
  marcaDeCobro,
  marcaDeSuscripcion,
} from '../../../models/contratacion';
import { ContenidoDelBloque } from '../resumen-de-centro.model';

/** Lo que se pudo leer además de la fila; `null` = no existe o no se pudo leer (la frase no va). */
export interface DatosDeSuscripcion {
  readonly centro: PlatformOrganizationResponse;
  readonly debito: DebitoAutomaticoResponse | null;
  /** El último cobro no anulado. */
  readonly ultimoCobro: CobroDeSuscripcionResponse | null;
  /** `true` si se leyó el historial y no tiene ningún cobro vigente. */
  readonly sinCobros?: boolean;
  /** Cantidad de cargos en estado PENDIENTE; `null` si no se pudo leer. */
  readonly cargosPendientes: number | null;
  readonly ahora?: number;
}

/** Lo que se pudo leer además de la fila; `null` = no existe o no se pudo leer (la frase no va). */
export interface DatosDeSuscripcion {
  readonly centro: PlatformOrganizationResponse;
  readonly debito: DebitoAutomaticoResponse | null;
  /** El último cobro no anulado. */
  readonly ultimoCobro: CobroDeSuscripcionResponse | null;
  /** `true` si se leyó el historial y no tiene ningún cobro vigente. */
  readonly sinCobros?: boolean;
  /** Cantidad de cargos en estado PENDIENTE; `null` si no se pudo leer. */
  readonly cargosPendientes: number | null;
  readonly ahora?: number;
}

const EN_DEUDA = ['EN_GRACIA', 'SOLO_LECTURA', 'SIN_ACCESO'];
/** Largo a partir del cual los datos ya no entran en una línea del bloque. */
const LARGO_MAXIMO_DE_DATOS = 35;

/** `dd/mm` de una fecha o instante; vacío si no hay fecha. */
function corta(valor: string | undefined | null): string {
  return formatearFecha(valor).slice(0, 5);
}

function enMeses(meses: number): string {
  return meses === 1 ? '1 mes' : `${meses} meses`;
}

function enDias(dias: number): string {
  return dias === 1 ? '1 día' : `${dias} días`;
}

function marcaDelCentro(centro: PlatformOrganizationResponse, vencida: boolean): MarcaDeEstado {
  const conControl =
    centro.status === 'ACTIVA' &&
    centro.situacionDeCobro !== undefined &&
    centro.situacionDeCobro !== 'SIN_CONTROL';
  return conControl
    ? marcaDeCobro(centro.situacionDeCobro)
    : marcaDeSuscripcion(centro.status, vencida);
}

interface Cabecera {
  readonly titular: string;
  /** Datos propios del momento de la suscripción (van antes que los del débito y los cobros). */
  readonly datos: string[];
  readonly avisos: string[];
}

/** Titular, datos de plazo y avisos de acceso según el momento de la suscripción. */
function cabecera(
  centro: PlatformOrganizationResponse,
  sinCobros: boolean,
  ahora: number | undefined,
): Cabecera {
  if (centro.status === 'PRUEBA') {
    const dias = diasRestantes(centro.pruebaHasta, ahora);
    if (dias !== null && dias <= 0) {
      return {
        titular: `La prueba venció el ${corta(centro.pruebaHasta)}`,
        datos: [],
        avisos: [],
      };
    }
    const hasta = corta(centro.pruebaHasta);
    return {
      titular:
        dias === null
          ? 'En prueba'
          : dias === 1
            ? 'Prueba: termina mañana'
            : `Prueba: quedan ${dias} días`,
      datos: hasta ? [`hasta el ${hasta}`] : [],
      avisos: [],
    };
  }

  const marca = marcaDelCentro(centro, false);
  if (centro.status === 'SUSPENDIDA' || centro.status === 'CANCELADA') {
    return { titular: marca.texto, datos: [], avisos: [] };
  }

  const dias = diasRestantes(centro.pagadoHasta, ahora);

  if (centro.situacionDeCobro && EN_DEUDA.includes(centro.situacionDeCobro)) {
    const avisos: string[] = [];
    if (centro.situacionDeCobro === 'EN_GRACIA' && centro.cierreEl) {
      avisos.push(`pasa a solo lectura el ${corta(centro.cierreEl)}`);
    } else if (centro.situacionDeCobro === 'SOLO_LECTURA') {
      avisos.push('en solo lectura por falta de pago');
    } else if (centro.situacionDeCobro === 'SIN_ACCESO') {
      avisos.push('sin acceso por falta de pago');
    }
    return {
      titular: centro.pagadoHasta ? `Venció el ${corta(centro.pagadoHasta)}` : marca.texto,
      datos: [],
      avisos,
    };
  }
  if (dias === null) {
    return { titular: sinCobros ? 'Activa, sin cobros' : 'Activa', datos: [], avisos: [] };
  }
  const titular =
    dias < 0
      ? `Venció el ${corta(centro.pagadoHasta)}`
      : dias === 0
        ? 'Vence hoy'
        : dias === 1
          ? 'Vence mañana'
          : `Vence en ${enDias(dias)}`;
  return { titular, datos: [], avisos: [] };
}

/** Dato del débito y, si hace falta, su aviso (con problema o rechazado: el dato no va). */
function delDebito(
  centro: PlatformOrganizationResponse,
  debito: DebitoAutomaticoResponse | null,
): { dato: string | null; avisos: string[] } {
  const avisos: string[] = [];
  // `conProblema`: el monto o la cancelación no se pudieron fijar en Mercado Pago (no es un rechazo).
  if (centro.debitoConProblema || debito?.conProblema) {
    avisos.push('débito con problema en Mercado Pago');
  }
  if (debito?.ultimoCobroRechazado) avisos.push('último cobro del débito rechazado');
  if (avisos.length > 0) return { dato: null, avisos };
  const estado = centro.debitoAutomatico ?? debito?.estado;
  switch (estado) {
    case 'AUTORIZADO':
      return { dato: 'débito', avisos };
    case 'PAUSADO':
      return { dato: 'débito pausado', avisos };
    case 'PENDIENTE':
      return { dato: 'débito por autorizar', avisos };
    case 'NINGUNO':
      return { dato: 'sin débito', avisos };
    case undefined:
      // Se leyó el débito y no hay ninguno; si no se pudo leer, no se dice nada.
      return { dato: debito !== null ? 'sin débito' : null, avisos };
    default:
      return { dato: null, avisos };
  }
}

function delUltimoCobro(cobro: CobroDeSuscripcionResponse | null): string | null {
  const fecha = corta(cobro?.registradoEn);
  if (!cobro || !fecha) return null;
  const monto = formatearImporte(cobro.total)?.replace(/,00$/, '');
  return monto ? `último cobro $ ${monto} el ${fecha}` : `último cobro el ${fecha}`;
}

/**
 * Contenido del bloque Suscripción: titular, hasta tres datos y hasta dos avisos. Lo que no se
 * pudo leer no genera texto; el período solo va si suma y entra en la línea.
 */
export function contenidoDeSuscripcion(datos: DatosDeSuscripcion): ContenidoDelBloque {
  const { centro, debito, ultimoCobro, sinCobros, cargosPendientes, ahora } = datos;
  const cab = cabecera(centro, sinCobros === true, ahora);
  const delDeb = delDebito(centro, debito);

  const avisos = [...cab.avisos, ...delDeb.avisos];
  if (cargosPendientes !== null && cargosPendientes > 0) {
    avisos.push(
      cargosPendientes === 1 ? '1 cargo pendiente' : `${cargosPendientes} cargos pendientes`,
    );
  }

  const lista: (string | null)[] = [
    ...cab.datos,
    delDeb.dato,
    delUltimoCobro(ultimoCobro),
    cargosPendientes === 0 ? 'sin cargos' : null,
  ];
  const resultado = lista.filter((d): d is string => d !== null).slice(0, 3);
  if (centro.status === 'ACTIVA' && centro.mesesDelPeriodo && resultado.length < 3) {
    const conPeriodo = [...resultado, enMeses(centro.mesesDelPeriodo)];
    if (conPeriodo.join(' · ').length <= LARGO_MAXIMO_DE_DATOS)
      return {
        titular: cab.titular,
        datos: conPeriodo,
        avisos: avisos.slice(0, 2),
      };
  }
  return { titular: cab.titular, datos: resultado, avisos: avisos.slice(0, 2) };
}
