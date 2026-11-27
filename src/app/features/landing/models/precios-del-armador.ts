import { PreciosVigentesResponse } from '../../../api/generated/model/precios-vigentes-response';
import { CodigoDePlan, ConIa, ServiciosElegidos } from './armador-de-plan';

/** Meses que ofrece el selector del armador. */
export const MESES_DEL_ARMADOR: readonly number[] = [1, 3, 6, 12];

const CODIGO_EN_EL_BACKEND: Record<CodigoDePlan, string> = {
  base: 'BASE',
  crecimiento: 'CRECIMIENTO',
  red: 'RED',
};

export interface CotizacionDelArmador {
  /** Plan + segundo servicio + IA, por mes, con IVA. */
  readonly mensual: number;
  /** Mensual por los meses elegidos, con el descuento por plazo y redondeado a centavos. */
  readonly total: number;
  /** 0 si el plazo no alcanza ningún escalón. */
  readonly porcentajeDescuento: number;
}

/**
 * Misma fórmula que el backend (`cotizar`): mensual × meses × (1 − descuento), con el descuento del
 * escalón de mayor `mesesDesde` que no supere los meses. Devuelve `null` si faltan los precios: el
 * armador se ve sin montos.
 */
export function cotizar(
  precios: PreciosVigentesResponse | null,
  plan: CodigoDePlan,
  servicios: ServiciosElegidos,
  ia: ConIa,
  meses: number,
): CotizacionDelArmador | null {
  const lista = precios?.precios ?? [];
  const monto = (concepto: string, codigo?: string): number | null => {
    const precio = lista.find(
      (p) => p.concepto === concepto && (codigo === undefined || p.codigo === codigo),
    );
    return precio?.montoMensual ?? null;
  };

  const delPlan = monto('PLAN', CODIGO_EN_EL_BACKEND[plan]);
  if (delPlan === null) {
    return null;
  }
  let mensual = delPlan;
  if (servicios === 'ambos') {
    const segundo = monto('SEGUNDO_SERVICIO');
    if (segundo === null) {
      return null;
    }
    mensual += segundo;
  }
  if (ia === 'si') {
    const delIa = monto('ADICIONAL', 'IA');
    if (delIa === null) {
      return null;
    }
    mensual += delIa;
  }

  let mesesDelEscalon = -1;
  let porcentajeDescuento = 0;
  for (const e of precios?.escalones ?? []) {
    const desde = e.mesesDesde ?? Infinity;
    if (desde <= meses && desde > mesesDelEscalon) {
      mesesDelEscalon = desde;
      porcentajeDescuento = e.porcentaje ?? 0;
    }
  }
  // Centavos enteros para redondear HALF_UP sin el ruido del punto flotante.
  const centavos = Math.round(mensual * 100) * meses * (100 - porcentajeDescuento);
  const total = Math.round(centavos / 100) / 100;
  return { mensual, total, porcentajeDescuento };
}

const FORMATO_ARS = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' });

export function formatearPesos(monto: number): string {
  return FORMATO_ARS.format(monto);
}
