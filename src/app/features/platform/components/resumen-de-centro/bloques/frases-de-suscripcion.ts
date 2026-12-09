import { CobroDeSuscripcionResponse } from '../../../../../api/generated/model/cobro-de-suscripcion-response';
import { DebitoAutomaticoResponse } from '../../../../../api/generated/model/debito-automatico-response';
import { PlatformOrganizationResponse } from '../../../../../api/generated/model/platform-organization-response';
import { formatearImporte } from '../../../../../shared/utils/importe-en-texto';
import { formatearFecha } from '../../../../../shared/utils/instantes';
import { diasRestantes } from '../../../models/contratacion';
import { ContenidoDelBloque, EstadoDelBloque } from '../resumen-de-centro.model';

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

const MESES = [
  'ene.',
  'feb.',
  'mar.',
  'abr.',
  'may.',
  'jun.',
  'jul.',
  'ago.',
  'sep.',
  'oct.',
  'nov.',
  'dic.',
];

/** `dd/mm` de una fecha o instante; vacío si no hay fecha. */
function corta(valor: string | undefined | null): string {
  return formatearFecha(valor).slice(0, 5);
}

/** "mar. 2026" de un instante; vacío si no hay fecha. */
function mesYAnio(valor: string | undefined | null): string {
  const [, mes, anio] = formatearFecha(valor).split('/');
  const nombre = MESES[Number(mes) - 1];
  return nombre && anio ? `${nombre} ${anio}` : '';
}

function enDias(dias: number): string {
  return dias === 1 ? '1 día' : `${dias} días`;
}

function conDetalle(
  tono: EstadoDelBloque['tono'],
  texto: string,
  detalle: string | null = null,
): EstadoDelBloque {
  return { tono, texto, detalle };
}

function venció(fecha: string | undefined): string | null {
  const f = corta(fecha);
  return f ? `venció el ${f}` : null;
}

/** Franja según el momento de la suscripción, sin mirar débito ni cargos. */
function franjaBase(
  centro: PlatformOrganizationResponse,
  sinCobros: boolean,
  ahora: number | undefined,
): EstadoDelBloque {
  if (centro.status === 'PRUEBA') {
    const dias = diasRestantes(centro.pruebaHasta, ahora);
    if (dias !== null && dias <= 0) {
      return conDetalle('alerta', 'Prueba vencida', venció(centro.pruebaHasta));
    }
    return conDetalle(
      'neutro',
      'En prueba',
      dias === null ? null : dias === 1 ? 'queda 1 día' : `quedan ${dias} días`,
    );
  }
  if (centro.status === 'SUSPENDIDA') return conDetalle('alerta', 'Suspendida');
  if (centro.status === 'CANCELADA') return conDetalle('alerta', 'Cancelada');

  const vencio = venció(centro.pagadoHasta);
  switch (centro.situacionDeCobro) {
    case 'EN_GRACIA': {
      const cierre = corta(centro.cierreEl);
      return conDetalle('alerta', 'Vencida', cierre ? `solo lectura el ${cierre}` : vencio);
    }
    case 'SOLO_LECTURA':
      return conDetalle('alerta', 'Solo lectura', vencio);
    case 'SIN_ACCESO':
      return conDetalle('alerta', 'Sin acceso', vencio);
  }

  const dias = diasRestantes(centro.pagadoHasta, ahora);
  if (dias === null)
    return sinCobros ? conDetalle('neutro', 'Sin cobros') : conDetalle('ok', 'Al día');
  if (dias < 0) return conDetalle('alerta', 'Vencida', vencio);
  return conDetalle(
    'ok',
    'Al día',
    dias === 0 ? 'vence hoy' : dias === 1 ? 'vence mañana' : `vence en ${enDias(dias)}`,
  );
}

interface Problema {
  readonly franja: string;
  readonly renglon: string;
}

/** Débito con problema, último cobro rechazado y cargos pendientes: en ese orden. */
function problemas(datos: DatosDeSuscripcion): Problema[] {
  const { centro, debito, cargosPendientes } = datos;
  const lista: Problema[] = [];
  // `conProblema`: el monto o la cancelación no se pudieron fijar en Mercado Pago (no es un rechazo).
  if (centro.debitoConProblema || debito?.conProblema) {
    lista.push({ franja: 'Débito con problema', renglon: 'problema con el débito' });
  }
  if (debito?.ultimoCobroRechazado) {
    const rechazado = (debito.ultimosCobros ?? [])
      .filter((c) => /RECHAZ|REJECT/i.test(c.estado ?? ''))
      .sort((a, b) => (b.fecha ?? '').localeCompare(a.fecha ?? ''))[0];
    const fecha = corta(rechazado?.fecha);
    lista.push({
      franja: 'Cobro rechazado',
      renglon: fecha ? `último cobro rechazado el ${fecha}` : 'último cobro rechazado',
    });
  }
  if (cargosPendientes !== null && cargosPendientes > 0) {
    lista.push({
      franja: 'Cargos pendientes',
      renglon:
        cargosPendientes === 1 ? '1 cargo pendiente' : `${cargosPendientes} cargos pendientes`,
    });
  }
  return lista;
}

function renglonDelDebito(datos: DatosDeSuscripcion): string | null {
  const { centro, debito } = datos;
  const estado = centro.debitoAutomatico ?? debito?.estado;
  switch (estado) {
    case 'AUTORIZADO': {
      const monto = formatearImporte(debito?.montoArs)?.replace(/,00$/, '');
      const fecha = corta(debito?.proximoCobro);
      if (!monto) return 'débito autorizado';
      return fecha ? `débito $ ${monto} el ${fecha}` : `débito $ ${monto}`;
    }
    case 'PAUSADO':
      return 'débito pausado';
    case 'PENDIENTE':
      return 'débito por autorizar';
    case 'NINGUNO':
      return 'sin débito';
    case undefined:
      // Se leyó el débito y no hay ninguno; si no se pudo leer, no se dice nada.
      return debito !== null ? 'sin débito' : null;
    default:
      return null;
  }
}

function renglonDelUltimoCobro(cobro: CobroDeSuscripcionResponse | null): string | null {
  const fecha = corta(cobro?.registradoEn);
  if (!cobro || !fecha) return null;
  const monto = formatearImporte(cobro.total)?.replace(/,00$/, '');
  return monto ? `último cobro $ ${monto} el ${fecha}` : null;
}

/**
 * Contenido del bloque Suscripción: una franja (Al día, Vencida, Débito con problema…) y hasta dos
 * renglones. Lo que no se pudo leer no genera texto.
 */
export function contenidoDeSuscripcion(datos: DatosDeSuscripcion): ContenidoDelBloque {
  const { centro, ultimoCobro, sinCobros, ahora } = datos;
  const base = franjaBase(centro, sinCobros === true, ahora);
  const hay = problemas(datos);

  // Un problema de débito o cargos lleva la franja a alerta, salvo que ya lo esté por otra causa.
  const estado: EstadoDelBloque =
    base.tono !== 'alerta' && hay.length > 0 ? conDetalle('alerta', hay[0].franja) : base;

  const debito = renglonDelDebito(datos);
  const cliente = mesYAnio(centro.createdAt);
  // Sin débito, el último cobro ayuda más que repetir "sin débito".
  const sinDebito = debito === null || debito === 'sin débito';
  const normales = [
    (sinDebito ? renglonDelUltimoCobro(ultimoCobro) : null) ?? debito,
    cliente ? `cliente desde ${cliente}` : null,
  ].filter((r): r is string => r !== null);
  const renglones = [...hay.map((p) => p.renglon), ...normales];
  return { estado, renglones: renglones.slice(0, 2) };
}
