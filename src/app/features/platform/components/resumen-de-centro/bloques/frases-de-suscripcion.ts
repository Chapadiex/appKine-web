import { CobroDeSuscripcionResponse } from '../../../../../api/generated/model/cobro-de-suscripcion-response';
import { DebitoAutomaticoResponse } from '../../../../../api/generated/model/debito-automatico-response';
import { PlatformOrganizationResponse } from '../../../../../api/generated/model/platform-organization-response';
import { formatearImporte } from '../../../../../shared/utils/importe-en-texto';
import { formatearFecha } from '../../../../../shared/utils/instantes';
import { diasRestantes } from '../../../models/contratacion';
import { ContenidoDelBloque, RenglonDelBloque } from '../resumen-de-centro.model';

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

interface Titular {
  readonly titular: string;
  readonly detalle?: string | null;
  readonly atencion?: boolean;
}

function elDia(fecha: string | undefined): string | null {
  const f = corta(fecha);
  return f ? `El ${f}` : null;
}

/** Titular según el momento de la suscripción, sin mirar débito ni cargos. */
function titularBase(
  centro: PlatformOrganizationResponse,
  sinCobros: boolean,
  ahora: number | undefined,
): Titular {
  if (centro.status === 'PRUEBA') {
    const dias = diasRestantes(centro.pruebaHasta, ahora);
    if (dias !== null && dias <= 0) {
      return { titular: 'Prueba vencida', detalle: elDia(centro.pruebaHasta), atencion: true };
    }
    return {
      titular: 'En prueba',
      detalle: dias === null ? null : dias === 1 ? 'Queda 1 día' : `Quedan ${dias} días`,
    };
  }
  if (centro.status === 'SUSPENDIDA') return { titular: 'Suspendida', atencion: true };
  if (centro.status === 'CANCELADA') return { titular: 'Cancelada', atencion: true };

  switch (centro.situacionDeCobro) {
    case 'EN_GRACIA':
      return { titular: 'Vencida', detalle: elDia(centro.pagadoHasta), atencion: true };
    case 'SOLO_LECTURA':
      return { titular: 'Solo lectura', atencion: true };
    case 'SIN_ACCESO':
      return { titular: 'Sin acceso', atencion: true };
  }

  const dias = diasRestantes(centro.pagadoHasta, ahora);
  if (dias === null) return { titular: sinCobros ? 'Sin cobros' : 'Activa' };
  if (dias < 0) return { titular: 'Vencida', detalle: elDia(centro.pagadoHasta), atencion: true };
  return {
    titular: dias === 0 ? 'Vence hoy' : dias === 1 ? 'Vence mañana' : `Vence en ${enDias(dias)}`,
  };
}

/** Renglones que piden acción (ámbar): débito con problema, cobro rechazado, cargos; la gracia primero. */
function avisos(datos: DatosDeSuscripcion): RenglonDelBloque[] {
  const { centro, debito, cargosPendientes } = datos;
  const lista: string[] = [];
  // Primero la gracia: es lo más grave (el centro pasa a solo lectura).
  if (centro.status !== 'PRUEBA' && centro.situacionDeCobro === 'EN_GRACIA') {
    const cierre = corta(centro.cierreEl);
    if (cierre) lista.push(`Solo lectura desde el ${cierre}`);
  }
  // `conProblema`: el monto o la cancelación no se pudieron fijar en Mercado Pago (no es un rechazo).
  if (centro.debitoConProblema || debito?.conProblema) lista.push('Débito con problema');
  if (debito?.ultimoCobroRechazado) {
    const rechazado = (debito.ultimosCobros ?? [])
      .filter((c) => /RECHAZ|REJECT/i.test(c.estado ?? ''))
      .sort((a, b) => (b.fecha ?? '').localeCompare(a.fecha ?? ''))[0];
    const fecha = corta(rechazado?.fecha);
    lista.push(fecha ? `Último cobro rechazado el ${fecha}` : 'Último cobro rechazado');
  }
  if (cargosPendientes !== null && cargosPendientes > 0) {
    lista.push(
      cargosPendientes === 1 ? '1 cargo pendiente' : `${cargosPendientes} cargos pendientes`,
    );
  }
  return lista.map((texto) => ({ texto, aviso: true }));
}

const SIN_DEBITO = 'Sin débito automático';

function renglonDelDebito(datos: DatosDeSuscripcion): string | null {
  const { centro, debito } = datos;
  const estado = centro.debitoAutomatico ?? debito?.estado;
  switch (estado) {
    case 'AUTORIZADO': {
      const monto = formatearImporte(debito?.montoArs)?.replace(/,00$/, '');
      const fecha = corta(debito?.proximoCobro);
      if (!monto || !fecha) return 'Débito automático';
      return `Débito de $ ${monto} el ${fecha}`;
    }
    case 'PAUSADO':
      return 'Débito pausado';
    case 'PENDIENTE':
      return 'Débito por autorizar';
    case 'NINGUNO':
      return SIN_DEBITO;
    case undefined:
      // Se leyó el débito y no hay ninguno; si no se pudo leer, no se dice nada.
      return debito !== null ? SIN_DEBITO : null;
    default:
      return null;
  }
}

function renglonDelUltimoCobro(cobro: CobroDeSuscripcionResponse | null): string | null {
  const fecha = corta(cobro?.registradoEn);
  if (!cobro || !fecha) return null;
  const monto = formatearImporte(cobro.total)?.replace(/,00$/, '');
  return monto ? `Último cobro $ ${monto} el ${fecha}` : null;
}

/**
 * Contenido del bloque Suscripción: un titular neutro (ámbar solo si pide acción) y hasta dos
 * renglones: primero los avisos, después el débito y el cliente. Lo que no se pudo leer no genera
 * texto.
 */
export function contenidoDeSuscripcion(datos: DatosDeSuscripcion): ContenidoDelBloque {
  const { centro, ultimoCobro, sinCobros, ahora } = datos;
  const base = titularBase(centro, sinCobros === true, ahora);

  const debito = renglonDelDebito(datos);
  const cliente = mesYAnio(centro.createdAt);
  // Sin débito, el último cobro ayuda más que repetir "Sin débito automático".
  const sinDebito = debito === null || debito === SIN_DEBITO;
  const normales: RenglonDelBloque[] = [
    (sinDebito ? renglonDelUltimoCobro(ultimoCobro) : null) ?? debito,
    cliente ? `Cliente desde ${cliente}` : null,
  ]
    .filter((r): r is string => r !== null)
    .map((texto) => ({ texto }));
  return {
    titular: base.titular,
    detalle: base.detalle ?? null,
    atencion: base.atencion === true,
    renglones: [...avisos(datos), ...normales].slice(0, 2),
  };
}
