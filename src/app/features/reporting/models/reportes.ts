import { GenerarReporteRequestParams } from '../../../api/generated/api/reportes.serviceInterface';
import { IndicadorDeReporteResponse } from '../../../api/generated/model/indicador-de-reporte-response';
import { SerieDeIndicadorDeReporte } from '../../../api/generated/model/serie-de-indicador-de-reporte';
import { PERMISO_REPORTE_READ, tareaDelPermiso } from '../../../core/models/permisos';
import { CELDAS, CODIGOS_POR_COLUMNA, COLUMNAS_DE_PLATA } from './textos-claros';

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

/**
 * Los grupos del desplegable de reportes (paquete final, 10/12/2026), en el orden en que se leen.
 * Cada reporte esta en uno solo; el orden dentro del grupo es el de la lista.
 */
export const GRUPOS_DE_REPORTES: readonly {
  readonly nombre: string;
  readonly codigos: readonly CodigoDeReporte[];
}[] = [
  { nombre: 'Resumen', codigos: ['OPERATIVO'] },
  { nombre: 'Plata', codigos: ['ECONOMICO', 'FINANCIADORES', 'SERVICIOS'] },
  { nombre: 'Agenda y clases', codigos: ['TURNOS', 'CLASES', 'PASES'] },
  { nombre: 'Clínica', codigos: ['CLINICO', 'CONTINUIDAD'] },
];

export interface GrupoDeReportes {
  readonly nombre: string;
  readonly reportes: readonly { readonly codigo: CodigoDeReporte; readonly nombre: string }[];
}

/** Los reportes ofrecidos, en sus grupos. Un grupo sin ningun reporte ofrecido no aparece. */
export function agruparReportes(
  ofrecidos: readonly { readonly codigo: CodigoDeReporte; readonly nombre: string }[],
): GrupoDeReportes[] {
  return GRUPOS_DE_REPORTES.map((g) => ({
    nombre: g.nombre,
    reportes: g.codigos
      .map((codigo) => ofrecidos.find((r) => r.codigo === codigo))
      .filter((r): r is (typeof ofrecidos)[number] => r !== undefined),
  })).filter((g) => g.reportes.length > 0);
}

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

/**
 * Lo que falta para ver una seccion, en una frase: "hace falta poder registrar cobros". Un permiso
 * sin traduccion no se nombra ("hace falta un permiso que no tenés"): nunca "poder un permiso".
 */
export function faltaParaVer(codigo: string | undefined): string {
  const tarea = tareaDelPermiso(codigo);
  return tarea ? `hace falta poder ${tarea}` : 'hace falta un permiso que no tenés';
}

/**
 * Las secciones que la api sabe recortar a la actividad propia (`filtraPorActividadPropia()` en
 * `TurnosEnElReporte`, `SesionesEnElReporte`, `CasosEnElReporte`, `ClasesEnElReporte` y
 * `ParticipacionEnElReporte`). Con `reporte:read` limitado a lo propio (el profesional, DP-15) la
 * api omite las demas declarando `reporte:read` (`ReporteService.PERMISO_SIN_LIMITAR`). El catalogo
 * no lo dice: es un pedido al backend; mientras tanto, la lista vive aca.
 */
export const SECCIONES_CON_ACTIVIDAD_PROPIA: ReadonlySet<string> = new Set([
  'turnos',
  'sesiones',
  'casos',
  'clases',
  'participacion',
]);

/** Lo que la pantalla sabe de los permisos del actor. */
export interface LectorDePermisos {
  readonly cargados: boolean;
  tiene(permiso: string): boolean;
  soloPropio(permiso: string): boolean;
}

/**
 * El permiso que le falta al actor para ver una seccion del catalogo, o `null` si la puede ver. Sin
 * permisos cargados no se sabe: se ofrece todo y el servidor decide.
 */
export function permisoQueFalta(
  seccion: { readonly seccion?: string; readonly permisoRequerido?: string },
  permisos: LectorDePermisos,
): string | null {
  if (!permisos.cargados) {
    return null;
  }
  const requerido = seccion.permisoRequerido;
  if (requerido && !permisos.tiene(requerido)) {
    return requerido;
  }
  if (
    permisos.soloPropio(PERMISO_REPORTE_READ) &&
    !SECCIONES_CON_ACTIVIDAD_PROPIA.has(seccion.seccion ?? '')
  ) {
    return PERMISO_REPORTE_READ;
  }
  return null;
}

/** Un reporte del catalogo como lo ve el actor: si puede ver algo y si eso toca datos clinicos. */
export interface ReporteAlAlcance {
  readonly codigo: CodigoDeReporte;
  readonly visible: boolean;
  readonly clinico: boolean;
}

export function reportesAlAlcance(
  catalogo: readonly {
    readonly reporte?: string;
    readonly secciones?: readonly {
      readonly seccion?: string;
      readonly permisoRequerido?: string;
      readonly clinica?: boolean;
    }[];
  }[],
  permisos: LectorDePermisos,
): ReporteAlAlcance[] {
  const lista: ReporteAlAlcance[] = [];
  for (const r of catalogo) {
    if (!esCodigoDeReporte(r.reporte)) {
      continue;
    }
    const secciones = r.secciones ?? [];
    const vistas = secciones.filter((s) => permisoQueFalta(s, permisos) === null);
    lista.push({
      codigo: r.reporte,
      // Sin secciones declaradas no hay como saberlo: se ofrece y el servidor decide.
      visible: secciones.length === 0 || vistas.length > 0,
      clinico: vistas.some((s) => s.clinica === true),
    });
  }
  return lista;
}

/** Preferencia del reporte inicial entre los visibles y no clinicos. */
const PREFERIDOS: readonly CodigoDeReporte[] = ['ECONOMICO', 'TURNOS', 'CLASES'];

/**
 * El reporte con que se abre la pantalla: el primero visible y no clinico (Economico, Turnos,
 * Clases y despues el orden del catalogo); si todos los visibles son clinicos, el primero visible
 * (con su "Ver reporte"). Con un catalogo vacio, el Economico, y el servidor decide; con reportes
 * pero ninguno visible, `null`: no hay nada que pedir.
 */
export function reporteInicial(alcance: readonly ReporteAlAlcance[]): CodigoDeReporte | null {
  const visibles = alcance.filter((r) => r.visible);
  const noClinicos = visibles.filter((r) => !r.clinico);
  const preferido = PREFERIDOS.find((c) => noClinicos.some((r) => r.codigo === c));
  return (
    preferido ??
    noClinicos[0]?.codigo ??
    visibles[0]?.codigo ??
    (alcance.length === 0 ? 'ECONOMICO' : null)
  );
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
    return 'Elegí el primer y el último día del período.';
  }
  const inicio = diaEnUtc(desde);
  const fin = diaEnUtc(hasta);
  if (inicio === null || fin === null) {
    return 'Alguna de las fechas no es válida.';
  }
  if (fin < inicio) {
    return 'El período termina antes de empezar. Revisá las fechas.';
  }
  const dias = Math.round((fin - inicio) / 86_400_000) + 1;
  if (dias > MAXIMO_DIAS_DE_REPORTE) {
    return (
      `El período tiene ${dias} días y un reporte abarca como máximo ` +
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
  if (tipo === 'DINERO' && !moneda) {
    // Plata sin moneda declarada: con centavos, como el resto de los importes.
    return formatoDecimal(valor, 2);
  }
  if (tipo === 'DINERO') {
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
    return porcentaje(valor);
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

/**
 * Un porcentaje, igual en los numeros y en las tablas: un decimal siempre ("75,0 %"), asi una
 * columna se lee alineada y el mismo dato no cambia de forma segun donde aparezca.
 */
function porcentaje(valor: number): string {
  return `${formatoDecimal(valor, 1)} %`;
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
/** Como se lee una columna entera del detalle. */
export type TipoDeColumna = 'plata' | 'porcentaje' | 'texto';

/**
 * El tipo de una columna, para formatear todas sus celdas igual: de plata si el titulo es de
 * plata o si alguna celda es un importe ("1200.00"); de porcentaje si el titulo termina en "%".
 * Asi un "0" en una columna de plata se lee "0,00" como sus vecinos.
 */
export function tipoDeColumna(
  columna: string,
  celdas: readonly (string | undefined)[],
): TipoDeColumna {
  if (esColumnaDePorcentaje(columna)) {
    return 'porcentaje';
  }
  if (COLUMNAS_DE_PLATA.has(columna) || celdas.some((c) => esImporteEnCelda(c))) {
    return 'plata';
  }
  return 'texto';
}

/**
 * Una celda del detalle como se lee: importes en formato es-AR, fechas dd/mm/aaaa, porcentajes
 * con "%" y los codigos del vocabulario (`EN_CURSO`) en palabras. `tipo` es el de la columna
 * entera ({@link tipoDeColumna}); sin el, se decide por la celda sola.
 */
export function celdaEnPalabras(
  celda: string | undefined,
  columna?: string,
  tipo?: TipoDeColumna,
): string {
  if (celda === undefined) {
    return '';
  }
  const deColumna =
    tipo ?? (columna !== undefined && esColumnaDePorcentaje(columna) ? 'porcentaje' : 'texto');
  if (deColumna === 'porcentaje' && NUMERO_EN_CELDA.test(celda)) {
    return porcentaje(Number(celda));
  }
  if (Object.hasOwn(CELDAS, celda)) {
    return CELDAS[celda];
  }
  if (esImporteEnCelda(celda) || (deColumna === 'plata' && NUMERO_EN_CELDA.test(celda))) {
    return formatoDecimal(Number(celda), 2);
  }
  const fecha = FECHA_EN_CELDA.exec(celda);
  if (fecha) {
    return `${fecha[3]}/${fecha[2]}/${fecha[1]}`;
  }
  const propios = columna !== undefined ? CODIGOS_POR_COLUMNA[columna] : undefined;
  if (propios && Object.hasOwn(propios, celda)) {
    return propios[celda];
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
