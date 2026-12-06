import { CodigoDePlan, ConIa, ServiciosElegidos } from './armador-de-plan';
import { MESES_DEL_ARMADOR } from './precios-del-armador';

/**
 * Compra directa desde la landing (tramo B, `AKINE-compra-directa.md`, 28/11/2026): lo elegido en el
 * armador viaja a `/comprar` en la dirección, sin datos personales, y vuelve de Mercado Pago a
 * `/compra/resultado?ref=<referencia>`.
 */

/** Pantalla pública de la compra. */
export const RUTA_COMPRAR = '/comprar';
/** Adonde vuelve Mercado Pago (`back_urls` del backend): sólo trae la referencia. */
export const RUTA_RESULTADO_DE_COMPRA = '/compra/resultado';

/** Lo que se compra: plan, servicios, IA y meses. Nunca datos de la persona. */
export interface SeleccionDeCompra {
  readonly plan: CodigoDePlan;
  readonly servicios: ServiciosElegidos;
  readonly ia: ConIa;
  readonly meses: number;
}

export const SELECCION_POR_DEFECTO: SeleccionDeCompra = {
  plan: 'base',
  servicios: 'kinesiologia',
  ia: 'no',
  meses: 1,
};

const PLANES: readonly CodigoDePlan[] = ['base', 'crecimiento', 'red'];
const SERVICIOS: readonly ServiciosElegidos[] = ['kinesiologia', 'actividades', 'ambos'];
const IA: readonly ConIa[] = ['no', 'propia', 'integrada'];

/** Lee el nivel de IA de la dirección; el `ia=si` de los enlaces viejos es la IA integrada. */
export function leerNivelDeIa(valor: string | null): ConIa | null {
  if (valor === 'si') return 'integrada';
  return IA.find((nivel) => nivel === valor) ?? null;
}

/**
 * Los adicionales de la compra por nivel de IA. `IA_PROPIA` (contrato 0.218.0) todavía no está en el
 * enum del cliente generado: viaja como texto hasta regenerarlo.
 */
export function adicionalesDeLaIa(ia: ConIa): string[] {
  if (ia === 'integrada') return ['IA'];
  if (ia === 'propia') return ['IA_PROPIA'];
  return [];
}

/** Los query params de `/comprar` (todos strings, como los arma el router). */
export function seleccionEnLaDireccion(s: SeleccionDeCompra): Record<string, string> {
  return { plan: s.plan, servicios: s.servicios, ia: s.ia, meses: String(s.meses) };
}

/**
 * Lee la selección de la dirección; lo que falte o no sea válido toma el valor por defecto (se
 * puede llegar escribiendo la URL a mano o desde un enlace viejo).
 */
export function leerSeleccion(get: (clave: string) => string | null): SeleccionDeCompra {
  const plan = get('plan') as CodigoDePlan | null;
  const servicios = get('servicios') as ServiciosElegidos | null;
  const ia = leerNivelDeIa(get('ia'));
  const meses = Number(get('meses'));
  return {
    plan: plan !== null && PLANES.includes(plan) ? plan : SELECCION_POR_DEFECTO.plan,
    servicios:
      servicios !== null && SERVICIOS.includes(servicios)
        ? servicios
        : SELECCION_POR_DEFECTO.servicios,
    ia: ia ?? SELECCION_POR_DEFECTO.ia,
    meses: MESES_DEL_ARMADOR.includes(meses) ? meses : SELECCION_POR_DEFECTO.meses,
  };
}

/**
 * La última selección con la que se salió a Mercado Pago, para que "Reintentar" en el resultado
 * vuelva a `/comprar` con lo mismo (la referencia no trae la selección). Es una comodidad del
 * navegador y no guarda nada sensible —plan, servicios, IA y meses, lo mismo que va en la
 * dirección—, como las preferencias visuales (`PreferenciasStore`): la regla de lint que prohíbe el
 * storage protege el token. Sin almacenamiento, el reintento arranca con los valores por defecto.
 */
const CLAVE_DE_ALMACEN = 'akine.compra.seleccion';

/** El `sessionStorage` de la ventana, o `null` si no existe o el navegador lo bloquea. */
export function almacenDeLaCompra(ventana: Window | null): Storage | null {
  try {
    return ventana?.sessionStorage ?? null;
  } catch {
    return null;
  }
}

export function recordarSeleccion(almacen: Storage | null, s: SeleccionDeCompra): void {
  try {
    almacen?.setItem(CLAVE_DE_ALMACEN, JSON.stringify(seleccionEnLaDireccion(s)));
  } catch {
    // Almacenamiento lleno o bloqueado: el reintento usa los valores por defecto.
  }
}

export function seleccionRecordada(almacen: Storage | null): Record<string, string> {
  try {
    const guardada = almacen?.getItem(CLAVE_DE_ALMACEN) ?? null;
    if (guardada === null) {
      return {};
    }
    const datos = JSON.parse(guardada) as Record<string, unknown>;
    return seleccionEnLaDireccion(
      leerSeleccion((clave) =>
        typeof datos[clave] === 'string' ? (datos[clave] as string) : null,
      ),
    );
  } catch {
    return {};
  }
}

/** Con el centro listo ya no hay nada que reintentar: se borra lo recordado. */
export function olvidarSeleccion(almacen: Storage | null): void {
  try {
    almacen?.removeItem(CLAVE_DE_ALMACEN);
  } catch {
    // Almacenamiento bloqueado: no hay nada que borrar.
  }
}
