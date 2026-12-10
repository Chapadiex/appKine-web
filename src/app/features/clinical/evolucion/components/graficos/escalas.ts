import { Hueco, PuntoDeSerie } from './modelos-de-graficos';

/**
 * Cuentas comunes a los gráficos de la evolución: días, rótulos, números y trazos. Puras, sin
 * Angular, para que los cuatro componentes ubiquen y escriban igual.
 */

const MS_POR_DIA = 86_400_000;

/** Día calendario de una fecha ISO, como número de días desde 1970 (sin zona horaria). */
export function dia(fechaIso: string): number {
  const [anio, mes, diaDelMes] = fechaIso.slice(0, 10).split('-').map(Number);
  return Math.round(Date.UTC(anio, mes - 1, diaDelMes) / MS_POR_DIA);
}

/** `dd/mm` de un día calendario. */
export function diaMes(diaCalendario: number): string {
  const fecha = new Date(diaCalendario * MS_POR_DIA);
  return `${dosCifras(fecha.getUTCDate())}/${dosCifras(fecha.getUTCMonth() + 1)}`;
}

/** `dd/mm` de una fecha ISO. */
export function diaMesIso(fechaIso: string): string {
  return diaMes(dia(fechaIso));
}

function dosCifras(n: number): string {
  return String(n).padStart(2, '0');
}

const NUMERO = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });

/** Un número con hasta un decimal, a la argentina: «38,6». */
export function numero(valor: number): string {
  return NUMERO.format(Math.round(valor * 10) / 10);
}

/** Un valor con su unidad: `°`, `/5` y `/10` van pegados; el resto con espacio. */
export function conUnidad(valor: number, unidad: string): string {
  const pegada = unidad === '°' || unidad.startsWith('/') || unidad === '';
  return pegada ? `${numero(valor)}${unidad}` : `${numero(valor)} ${unidad}`;
}

/** Un cambio con signo: «+23°», «-2,9 cm», «0 puntos». */
export function cambioConSigno(valor: number, unidad: string): string {
  return `${valor > 0 ? '+' : ''}${conUnidad(valor, unidad)}`;
}

/** «sesión» o «sesiones». */
export function sesiones(cantidad: number): string {
  return `${cantidad} ${cantidad === 1 ? 'sesión' : 'sesiones'}`;
}

/** Una marca del eje horizontal: el día y su rótulo. */
export interface MarcaDeFecha {
  readonly dia: number;
  readonly texto: string;
}

/** Una marca por semana desde `desde`, mientras no pase de `hasta` (como la maqueta). */
export function marcasSemanales(desde: number, hasta: number): MarcaDeFecha[] {
  const marcas: MarcaDeFecha[] = [];
  for (let d = desde; d <= hasta; d += 7) {
    marcas.push({ dia: d, texto: diaMes(d) });
  }
  return marcas;
}

/**
 * Parte una serie donde un hueco queda entre dos puntos seguidos: la línea no une sesiones
 * separadas por un tramo sin sesiones.
 */
export function tramosSinHuecos<T extends { readonly dia: number }>(
  puntos: readonly T[],
  huecos: readonly Hueco[],
): T[][] {
  const cortes = huecos.map((h) => [dia(h.desde), dia(h.hasta)] as const);
  const tramos: T[][] = [];
  let actual: T[] = [];
  puntos.forEach((punto, i) => {
    const anterior = puntos[i - 1];
    if (anterior && cortes.some(([a, b]) => anterior.dia < a && punto.dia > b)) {
      tramos.push(actual);
      actual = [];
    }
    actual.push(punto);
  });
  tramos.push(actual);
  return tramos.filter((t) => t.length > 0);
}

/** El `d` de un `path` que une los puntos en orden. */
export function trazo(puntos: readonly { readonly x: number; readonly y: number }[]): string {
  return puntos.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
}

/** Rango vertical de una medida con aire arriba y abajo, en enteros (maqueta: `rango`). */
export function rangoVertical(valores: readonly number[], aire: number): [number, number] {
  const menor = Math.min(...valores);
  const mayor = Math.max(...valores);
  const margen = (mayor - menor) * 0.25 || aire;
  return [Math.floor(menor - margen), Math.ceil(mayor + margen)];
}

/**
 * Rango vertical de una medida con mínimo o máximo declarados (escalas, actividades de 0 a 10): con
 * los dos, el eje es el rango completo de la definición; con uno solo, el rango con aire se recorta
 * ahí. Así el eje nunca muestra valores imposibles («−2» en una escala de 0 a 10). Un valor cargado
 * fuera del rango declarado igual entra en el eje: no se esconde un dato.
 */
export function rangoDeMedida(
  valores: readonly number[],
  aire: number,
  minimo?: number | null,
  maximo?: number | null,
): [number, number] {
  const hayMinimo = minimo !== null && minimo !== undefined;
  const hayMaximo = maximo !== null && maximo !== undefined;
  const menor = valores.length ? Math.min(...valores) : Number.POSITIVE_INFINITY;
  const mayor = valores.length ? Math.max(...valores) : Number.NEGATIVE_INFINITY;
  if (hayMinimo && hayMaximo && maximo > minimo) {
    return [Math.min(minimo, menor), Math.max(maximo, mayor)];
  }
  let [desde, hasta] = rangoVertical(valores.length ? valores : [hayMinimo ? minimo : 0], aire);
  if (hayMinimo) {
    desde = Math.max(desde, Math.min(minimo, menor));
  }
  if (hayMaximo) {
    hasta = Math.min(hasta, Math.max(maximo, mayor));
  }
  return hasta > desde ? [desde, hasta] : [desde, desde + 1];
}

/** Marcas redondas del eje vertical: no más de cinco tramos (maqueta: `ticksY`). */
export function marcasVerticales(desde: number, hasta: number): number[] {
  const paso = [1, 2, 5, 10, 20, 25, 50, 100].find((p) => (hasta - desde) / p <= 5) ?? 100;
  const marcas: number[] = [];
  for (let v = Math.ceil(desde / paso) * paso; v <= hasta; v += paso) {
    marcas.push(v);
  }
  return marcas;
}

/** Forma de la marca de cada tratamiento: distinta por fila, para no depender del color. */
export type FormaDeMarca = 'circulo' | 'cuadrado' | 'rombo' | 'triangulo';

/** Formas en el orden de las filas (maqueta: `FORMAS_T`). */
export const FORMAS: readonly FormaDeMarca[] = ['circulo', 'cuadrado', 'rombo', 'triangulo'];

/** El `d` de la forma centrada en (x, y) con radio r (maqueta: `forma`). */
export function trazoDeForma(forma: FormaDeMarca, x: number, y: number, r: number): string {
  const f = (n: number) => Number(n.toFixed(2));
  switch (forma) {
    case 'circulo':
      return `M${f(x - r)} ${f(y)} a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0z`;
    case 'cuadrado': {
      const lado = 2 * r - 1;
      return `M${f(x - r + 0.5)} ${f(y - r + 0.5)} h${lado} v${lado} h${-lado}z`;
    }
    case 'rombo':
      return `M${f(x)} ${f(y - r - 1)} l${r + 1} ${r + 1} l${-r - 1} ${r + 1} l${-r - 1} ${-r - 1}z`;
    case 'triangulo':
      return `M${f(x)} ${f(y - r - 1)} l${r + 1} ${2 * r + 1} h${-2 * r - 2}z`;
  }
}

/** Puntos con su día calendario, ordenados. */
export function conDia(puntos: readonly PuntoDeSerie[]): (PuntoDeSerie & { dia: number })[] {
  return puntos.map((p) => ({ ...p, dia: dia(p.x) })).sort((a, b) => a.dia - b.dia);
}

let siguiente = 0;

/** Id único por instancia (patrones SVG, tablas descritas). */
export function idUnico(prefijo: string): string {
  return `${prefijo}-${siguiente++}`;
}

/**
 * Rayas a 45° dentro de un rectángulo, calculadas a mano: un `pattern` con `url(#id)` se rompe
 * cuando la aplicación tiene `<base href>` y la ruta no es la raíz.
 */
export function rayado(xa: number, xb: number, arriba: number, abajo: number): string {
  const alto = abajo - arriba;
  const partes: string[] = [];
  for (let t = xa - alto; t < xb; t += 8) {
    const inicio = Math.max(t, xa);
    const fin = Math.min(t + alto, xb);
    if (fin > inicio) {
      const y1 = abajo - (inicio - t);
      const y2 = abajo - (fin - t);
      partes.push(`M${inicio.toFixed(1)} ${y1.toFixed(1)}L${fin.toFixed(1)} ${y2.toFixed(1)}`);
    }
  }
  return partes.join('');
}
