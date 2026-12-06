import { PreciosVigentesResponse } from '../../../api/generated/model/precios-vigentes-response';
import { CodigoDePlan, ConIa, ServiciosElegidos } from './armador-de-plan';

/** Meses que ofrece el selector del armador. */
export const MESES_DEL_ARMADOR: readonly number[] = [1, 3, 6, 12];

export const CODIGO_EN_EL_BACKEND: Record<CodigoDePlan, string> = {
  base: 'BASE',
  crecimiento: 'CRECIMIENTO',
  red: 'RED',
};

const COMBINACION_EN_EL_BACKEND: Record<ServiciosElegidos, string> = {
  actividades: 'ACTIVIDADES',
  kinesiologia: 'KINESIOLOGIA',
  ambos: 'AMBOS',
};

/**
 * Código del adicional en `/public/precios` por nivel de IA. `IA_PROPIA` (contrato 0.218.0) todavía
 * no está en el enum `Adicional` del cliente generado: se compara como texto.
 */
export const CODIGO_DE_LA_IA: Record<Exclude<ConIa, 'no'>, string> = {
  propia: 'IA_PROPIA',
  integrada: 'IA',
};

export interface CotizacionDelArmador {
  /** Plan según la combinación de servicios + IA, en US$ por mes, con IVA. */
  readonly mensual: number;
  /** Mensual por los meses elegidos, con el descuento por plazo y redondeado a centavos, en US$. */
  readonly total: number;
  /** 0 si el plazo no alcanza ningún escalón. */
  readonly porcentajeDescuento: number;
  /** Pesos por dólar vigente; `null` si la plataforma no cargó ninguno. */
  readonly arsPorUsd: number | null;
  /** `mensual` en pesos, o `null` sin tipo de cambio. */
  readonly mensualArs: number | null;
  /** `total` en pesos (HALF_UP a centavos), o `null` sin tipo de cambio. */
  readonly totalArs: number | null;
}

/** Centavos enteros: evita el ruido del punto flotante al multiplicar por meses y descuento. */
const aCentavos = (monto: number): number => Math.round(monto * 100);

/**
 * Total en centavos con el descuento, HALF_UP y sólo con enteros: el porcentaje pasa a centésimas
 * (12,9 % → 1290) y el producto queda muy por debajo de 2^53, así que no hay deriva de flotante.
 */
function conDescuento(mensualCentavos: number, meses: number, porcentaje: number): number {
  const pc = Math.round(porcentaje * 100);
  return Math.floor((mensualCentavos * meses * (10000 - pc) + 5000) / 10000);
}

/** Centavos de dólar a centavos de peso, HALF_UP y con el tipo de cambio en centavos enteros. */
function enPesos(centavosUsd: number, arsPorUsd: number): number {
  const rc = Math.round(arsPorUsd * 100);
  return Math.floor((centavosUsd * rc + 50) / 100);
}

/**
 * Misma fórmula que el backend (`cotizar`): mensual US$ = precio(PLAN, plan, combinación) + IA o IA_PROPIA,
 * total US$ = mensual × meses × (1 − descuento) con el escalón de mayor `mesesDesde` que no supere
 * los meses, y pesos = total US$ × tipo de cambio. Devuelve `null` si faltan los precios: el armador
 * se ve sin montos.
 */
export function cotizar(
  precios: PreciosVigentesResponse | null,
  plan: CodigoDePlan,
  servicios: ServiciosElegidos,
  ia: ConIa,
  meses: number,
): CotizacionDelArmador | null {
  const lista = precios?.precios ?? [];
  const delPlan = montoDelPlan(
    lista,
    CODIGO_EN_EL_BACKEND[plan],
    COMBINACION_EN_EL_BACKEND[servicios],
  );
  if (delPlan === null) {
    return null;
  }
  let mensual = delPlan;
  if (ia !== 'no') {
    const delIa = montoDelAdicional(lista, CODIGO_DE_LA_IA[ia]);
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
      porcentajeDescuento = Number(e.porcentaje ?? 0);
    }
  }
  const mensualCentavos = aCentavos(mensual);
  const totalCentavos = conDescuento(mensualCentavos, meses, porcentajeDescuento);
  const tc = precios?.tipoDeCambio?.arsPorUsd;
  const arsPorUsd = tc === undefined || tc === null || Number(tc) <= 0 ? null : Number(tc);
  return {
    mensual,
    total: totalCentavos / 100,
    porcentajeDescuento,
    arsPorUsd,
    mensualArs: arsPorUsd === null ? null : enPesos(mensualCentavos, arsPorUsd) / 100,
    totalArs: arsPorUsd === null ? null : enPesos(totalCentavos, arsPorUsd) / 100,
  };
}

function montoDelPlan(
  lista: NonNullable<PreciosVigentesResponse['precios']>,
  codigo: string,
  combinacion: string,
): number | null {
  const precio = lista.find(
    (p) =>
      String(p.concepto) === 'PLAN' && p.codigo === codigo && String(p.servicios) === combinacion,
  );
  return precio?.montoMensual === undefined || precio.montoMensual === null
    ? null
    : Number(precio.montoMensual);
}

function montoDelAdicional(
  lista: NonNullable<PreciosVigentesResponse['precios']>,
  codigo: string,
): number | null {
  const precio = lista.find((p) => String(p.concepto) === 'ADICIONAL' && p.codigo === codigo);
  return precio?.montoMensual === undefined || precio.montoMensual === null
    ? null
    : Number(precio.montoMensual);
}

export interface FilaDeLaMatriz {
  readonly etiqueta: string;
  /** Un monto por plan, en el orden Inicial / Consultorio / Centro; `null` si no está cargado. */
  readonly montos: readonly (number | null)[];
}

const FILAS: readonly { etiqueta: string; combinacion: ServiciosElegidos }[] = [
  { etiqueta: 'Actividades y clases', combinacion: 'actividades' },
  { etiqueta: 'Kinesiología y rehabilitación', combinacion: 'kinesiologia' },
  { etiqueta: 'Ambos servicios', combinacion: 'ambos' },
];

export const PLANES_DE_LA_MATRIZ: readonly CodigoDePlan[] = ['base', 'crecimiento', 'red'];

export interface MatrizDePrecios {
  readonly filas: readonly FilaDeLaMatriz[];
  /** Adicional de la IA integrada en US$ por mes, o `null` si no está cargado. */
  readonly ia: number | null;
  /** Adicional de la IA con la key del centro en US$ por mes, o `null` si no está cargado. */
  readonly iaPropia: number | null;
}

/** La matriz que se muestra en la landing; `null` si no hay ningún precio de plan cargado. */
export function matrizDePrecios(precios: PreciosVigentesResponse | null): MatrizDePrecios | null {
  const lista = precios?.precios ?? [];
  const filas = FILAS.map((f) => ({
    etiqueta: f.etiqueta,
    montos: PLANES_DE_LA_MATRIZ.map((plan) =>
      montoDelPlan(lista, CODIGO_EN_EL_BACKEND[plan], COMBINACION_EN_EL_BACKEND[f.combinacion]),
    ),
  }));
  if (filas.every((f) => f.montos.every((m) => m === null))) {
    return null;
  }
  return {
    filas,
    ia: montoDelAdicional(lista, CODIGO_DE_LA_IA.integrada),
    iaPropia: montoDelAdicional(lista, CODIGO_DE_LA_IA.propia),
  };
}

const FORMATO_ARS = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' });
const formatoUsd = (decimales: number): Intl.NumberFormat =>
  new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  });
const FORMATO_USD_ENTERO = formatoUsd(0);
const FORMATO_USD_CON_CENTAVOS = formatoUsd(2);

export function formatearPesos(monto: number): string {
  return FORMATO_ARS.format(monto);
}

/** "US$ 30", "US$ 816" o "US$ 12,50": sin ceros de más. */
export function formatearDolares(monto: number): string {
  return (Number.isInteger(monto) ? FORMATO_USD_ENTERO : FORMATO_USD_CON_CENTAVOS).format(monto);
}
