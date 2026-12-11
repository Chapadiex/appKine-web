import { GenerarReporteRequestParams } from '../../../api/generated/api/reportes.serviceInterface';
import { IndicadorDeReporteResponse } from '../../../api/generated/model/indicador-de-reporte-response';
import { SerieDeIndicadorDeReporte } from '../../../api/generated/model/serie-de-indicador-de-reporte';
import { tareaDelPermiso } from '../../../core/models/permisos';
import { CELDAS } from './textos-claros';

/** Codigo de reporte tal como lo tipa el cliente generado. */
export type CodigoDeReporte = GenerarReporteRequestParams['reporte'];

/**
 * Ventana maxima de un reporte, en dias, contando los dos extremos.
 *
 * <p>Es la misma que `ReporteService.MAXIMO_DIAS` del backend. Se valida aca para no gastar un
 * viaje en un pedido que va a volver con `rango-de-reporte-invalido`; el backend valida igual, y
 * cuando rechaza manda su propio maximo en `maximoDias`, que es el que se muestra.
 */
export const MAXIMO_DIAS_DE_REPORTE = 366;

/**
 * Codigo de la advertencia que el backend agrega cuando recorta el reporte a la actividad propia
 * del actor (DP-15, alcance `ACTIVIDAD_PROPIA` del `PROFESIONAL`).
 */
export const ADVERTENCIA_ACTIVIDAD_PROPIA = 'alcance-actividad-propia';

/**
 * Los nueve reportes (M23), en el orden en que se ofrecen. Uno por RF. El codigo es contrato; el
 * nombre es el que se lee ("Financiadores" se dice "Obras sociales y prepagas", 10/12/2026).
 */
export const REPORTES: readonly { readonly codigo: CodigoDeReporte; readonly nombre: string }[] = [
  { codigo: 'OPERATIVO', nombre: 'Operativo de la sede' },
  { codigo: 'TURNOS', nombre: 'Turnos' },
  { codigo: 'CLINICO', nombre: 'Actividad clínica' },
  { codigo: 'ECONOMICO', nombre: 'Económico' },
  { codigo: 'FINANCIADORES', nombre: 'Obras sociales y prepagas' },
  { codigo: 'CLASES', nombre: 'Clases' },
  { codigo: 'CONTINUIDAD', nombre: 'Continuidad del circuito de salud' },
  { codigo: 'SERVICIOS', nombre: 'Ingresos por servicio' },
  { codigo: 'PASES', nombre: 'Pases y abonos' },
];

export function nombreDeReporte(codigo: string | undefined): string {
  return REPORTES.find((r) => r.codigo === codigo)?.nombre ?? codigo ?? '';
}

export function esCodigoDeReporte(valor: string | undefined): valor is CodigoDeReporte {
  return REPORTES.some((r) => r.codigo === valor);
}

/** El permiso en palabras, sin el codigo: "leer historia clínica". */
export function permisoEnPalabras(codigo: string | undefined): string {
  if (!codigo) {
    return '';
  }
  return tareaDelPermiso(codigo) ?? 'un permiso que no tenés';
}

/** Los atajos de periodo de la cabecera, en el orden en que se ofrecen. */
export type AtajoDePeriodo = 'mes' | 'mes-pasado' | 'ultimos-30' | 'anio' | 'otro';

export const ATAJOS_DE_PERIODO: readonly {
  readonly valor: AtajoDePeriodo;
  readonly etiqueta: string;
}[] = [
  { valor: 'mes', etiqueta: 'Este mes' },
  { valor: 'mes-pasado', etiqueta: 'Mes pasado' },
  { valor: 'ultimos-30', etiqueta: 'Últimos 30 días' },
  { valor: 'anio', etiqueta: 'Este año' },
  { valor: 'otro', etiqueta: 'Otro…' },
];

/**
 * El periodo de un atajo, contado desde `hoy` (`YYYY-MM-DD`, ya en la zona de la sede). "Este año"
 * va del 1 de enero a hoy: nunca pasa de 366 dias. `otro` no tiene periodo propio.
 */
export function rangoDelAtajo(
  atajo: Exclude<AtajoDePeriodo, 'otro'>,
  hoy: string,
): { desde: string; hasta: string } {
  const [anio, mes, dia] = hoy.split('-').map(Number);
  switch (atajo) {
    case 'mes':
      return { desde: `${hoy.slice(0, 8)}01`, hasta: hoy };
    case 'mes-pasado': {
      const ultimo = new Date(Date.UTC(anio, mes - 1, 0));
      return { desde: `${isoDia(ultimo).slice(0, 8)}01`, hasta: isoDia(ultimo) };
    }
    case 'ultimos-30':
      return { desde: isoDia(new Date(Date.UTC(anio, mes - 1, dia - 29))), hasta: hoy };
    case 'anio':
      return { desde: `${hoy.slice(0, 4)}-01-01`, hasta: hoy };
  }
}

function isoDia(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

/**
 * Valida un periodo con las mismas reglas que el backend: los dos extremos, en orden, y no mas
 * ancho que {@link MAXIMO_DIAS_DE_REPORTE} contando los dos dias. Devuelve el problema en
 * palabras, o `null` si el periodo sirve.
 */
export function problemaDelRango(desde: string, hasta: string): string | null {
  if (!desde || !hasta) {
    return 'Elegí el primer y el último día del periodo.';
  }
  const inicio = diaEnUtc(desde);
  const fin = diaEnUtc(hasta);
  if (inicio === null || fin === null) {
    return 'Alguna de las fechas no es valida.';
  }
  if (fin < inicio) {
    return 'El periodo termina antes de empezar. Revisa las fechas.';
  }
  const dias = Math.round((fin - inicio) / 86_400_000) + 1;
  if (dias > MAXIMO_DIAS_DE_REPORTE) {
    return (
      `El periodo tiene ${dias} días y un reporte abarca como máximo ` +
      `${MAXIMO_DIAS_DE_REPORTE}. Acortalo.`
    );
  }
  return null;
}

function diaEnUtc(fecha: string): number | null {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha);
  if (partes === null) {
    return null;
  }
  const [anio, mes, dia] = [Number(partes[1]), Number(partes[2]), Number(partes[3])];
  const instante = Date.UTC(anio, mes - 1, dia);
  const vuelta = new Date(instante);
  return vuelta.getUTCMonth() === mes - 1 && vuelta.getUTCDate() === dia ? instante : null;
}

/** `2026-09-01` → `01/09/2026`. */
export function fechaEnPalabras(fecha: string | undefined): string {
  const partes = fecha ? /^(\d{4})-(\d{2})-(\d{2})/.exec(fecha) : null;
  return partes ? `${partes[3]}/${partes[2]}/${partes[1]}` : (fecha ?? '');
}

/**
 * El valor de un indicador como se lee en pantalla, segun su `tipo`.
 *
 * <p>No suma ni convierte nada: el numero es el del servidor.
 */
export function valorDeIndicador(indicador: IndicadorDeReporteResponse): string {
  return valorSegunTipo(indicador.valor, indicador.tipo, indicador.moneda);
}

/** Un valor de una serie temporal (DP-45), con el tipo y la moneda de su serie. */
export function valorDeSerie(valor: number | undefined, serie: SerieDeIndicadorDeReporte): string {
  return valorSegunTipo(valor, serie.tipo, serie.moneda);
}

function valorSegunTipo(
  valor: number | undefined | null,
  tipo: string | undefined,
  moneda: string | undefined,
): string {
  if (valor === undefined || valor === null || !Number.isFinite(valor)) {
    return '—';
  }
  if (tipo === 'DINERO' && moneda) {
    try {
      return new Intl.NumberFormat('es-AR', {
        style: 'currency',
        currency: moneda,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(valor);
    } catch {
      // Moneda que Intl no conoce: el numero solo, con la moneda al lado.
    }
    return `${formatoDecimal(valor, 2)} ${moneda}`;
  }
  if (tipo === 'PORCENTAJE') {
    return `${formatoDecimal(valor, 1)} %`;
  }
  return formatoDecimal(valor, 0);
}

/**
 * Hasta cuantos dias la serie se pide por dia; mas ancho, por semana ISO. El backend admite 100
 * puntos por dia, pero mas de dos meses de barras diarias ya no se leen en una tarjeta.
 */
export const MAXIMO_DIAS_POR_DIA = 62;

/** La agrupacion de la serie para un periodo ya validado (`problemaDelRango` en `null`). */
export function agrupacionDeSerie(desde: string, hasta: string): 'DIA' | 'SEMANA' {
  const inicio = diaEnUtc(desde);
  const fin = diaEnUtc(hasta);
  if (inicio === null || fin === null) {
    return 'SEMANA';
  }
  const dias = Math.round((fin - inicio) / 86_400_000) + 1;
  return dias <= MAXIMO_DIAS_POR_DIA ? 'DIA' : 'SEMANA';
}

/** `2026-09-05` → `05/09`, para el eje horizontal. */
export function diaCorto(fecha: string | undefined): string {
  const partes = fecha ? /^(\d{4})-(\d{2})-(\d{2})/.exec(fecha) : null;
  return partes ? `${partes[3]}/${partes[2]}` : (fecha ?? '');
}

function formatoDecimal(valor: number, decimales: number): string {
  return new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  }).format(valor);
}

/**
 * Un importe que el backend manda en una celda como `BigDecimal.toPlainString()` de escala 2
 * (`1200.00`, `-35.50`): las secciones de dinero por fila (rentabilidad y caja por servicio,
 * DP-39) los mandan asi. Solo ese formato: un entero puede ser un año o una cantidad, y no se toca.
 */
const IMPORTE_EN_CELDA = /^-?\d+\.\d{2}$/;

export function esImporteEnCelda(celda: string | undefined): boolean {
  return celda !== undefined && IMPORTE_EN_CELDA.test(celda);
}

/** Una fecha sola en una celda, como la manda el backend: `2026-12-01`. */
const FECHA_EN_CELDA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Un valor de vocabulario del backend: `CANCELADO`, `EN_CURSO`. */
const CODIGO_EN_CELDA = /^[A-Z]+(?:_[A-Z]+)*$/;

/**
 * Columnas cuyas celdas son un valor de vocabulario y no un nombre propio. Solo esas se pasan a
 * palabras: un financiador "OSDE" o un servicio en mayusculas se dejan como los cargo el centro.
 */
const COLUMNAS_DE_CODIGO = new Set(['Estado', 'Naturaleza', 'Tipo', 'Movimiento']);

/** Un numero en una celda: `75`, `75.00`, `-3.5`. */
const NUMERO_EN_CELDA = /^-?\d+(?:\.\d+)?$/;

/** Una columna de porcentaje segun su titulo de la api: termina en `%` ("Ocupacion %"). */
export function esColumnaDePorcentaje(columna: string): boolean {
  return /%\s*\)?$/.test(columna.trim());
}

/** Una celda que no dice nada: vacia o un guion. */
export function esCeldaVacia(celda: string | undefined): boolean {
  const texto = (celda ?? '').trim();
  return texto === '' || texto === '-' || texto === '—';
}

/** Las palabras del vocabulario que llevan tilde; el resto se lee bien sin ella. */
const CON_TILDE: Readonly<Record<string, string>> = {
  CLINICO: 'clínico',
  TERAPEUTICO: 'terapéutico',
  DEVOLUCION: 'devolución',
  ANULACION: 'anulación',
  INSCRIPCION: 'inscripción',
};

/** `EN_CURSO` → `En curso`; `CLINICO` → `Clínico`. */
function codigoEnPalabras(codigo: string): string {
  const texto = codigo
    .split('_')
    .map((palabra) => CON_TILDE[palabra] ?? palabra.toLowerCase())
    .join(' ');
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/**
 * La celda como se lee: los importes con separadores de es-AR, las fechas como `01/12/2026` y, en
 * las columnas de vocabulario, el código en palabras. Lo demás, tal cual. El orden y el CSV siguen
 * usando el valor que mandó el backend.
 */
export function celdaEnPalabras(celda: string | undefined, columna?: string): string {
  if (celda === undefined) {
    return '';
  }
  if (columna !== undefined && esColumnaDePorcentaje(columna) && NUMERO_EN_CELDA.test(celda)) {
    return `${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 }).format(Number(celda))} %`;
  }
  if (Object.hasOwn(CELDAS, celda)) {
    return CELDAS[celda];
  }
  if (esImporteEnCelda(celda)) {
    return formatoDecimal(Number(celda), 2);
  }
  const fecha = FECHA_EN_CELDA.exec(celda);
  if (fecha) {
    return `${fecha[3]}/${fecha[2]}/${fecha[1]}`;
  }
  if (columna !== undefined && COLUMNAS_DE_CODIGO.has(columna) && CODIGO_EN_CELDA.test(celda)) {
    return codigoEnPalabras(celda);
  }
  return celda;
}

/** Nombre del archivo CSV que se descarga. */
export function nombreDeArchivo(codigo: string, desde: string, hasta: string): string {
  return `reporte-${codigo.toLowerCase()}-${desde}-a-${hasta}.csv`;
}
