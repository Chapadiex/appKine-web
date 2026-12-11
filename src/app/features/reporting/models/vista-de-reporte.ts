import { IndicadorDeReporteResponse } from '../../../api/generated/model/indicador-de-reporte-response';
import { ReporteResponse } from '../../../api/generated/model/reporte-response';
import { SeccionDeReporteResponse } from '../../../api/generated/model/seccion-de-reporte-response';
import { ADVERTENCIA_ACTIVIDAD_PROPIA, esImporteEnCelda, valorDeIndicador } from './reportes';
import {
  advertenciaClara,
  columnaClara,
  etiquetaClara,
  origenClaro,
  tituloClaro,
} from './textos-claros';

/*
 * Como se presenta cada reporte (rediseño del 10/12/2026, mockup `diseno-reportes.dc.html`): los
 * cuatro numeros grandes, las pestañas y que va en cada una. Todo por `clave` de indicador y por
 * nombre estable de seccion, nunca por etiqueta.
 *
 * Reglas que sostiene este archivo:
 * - **Ningun numero se pierde.** Lo que la configuracion no ubica cae en una pestaña con el
 *   titulo de su seccion (`armarVista`, "fallback").
 * - **Ningun numero cruza conceptos.** Las notas dicen que es cada numero; no hay porcentajes
 *   armados aca ni sumas: el unico calculo es el ancho de una barra, relativo a las demas.
 * - **Los indicadores de control** (los que deberian dar cero) no se muestran sueltos: alimentan
 *   la marca "Caja y cobros cuadran" o un aviso rojo.
 * - **La pestaña que es solo una tabla va ultima** en todos los reportes ({@link ordenarPestanas}):
 *   primero lo que se lee de un vistazo, despues el detalle fila por fila.
 * - **Mismo tema, mismo nombre de pestaña** en todos los reportes: "Evolución" (el grafico),
 *   "Sesiones", "Créditos", "Caja y deudas" (la plata de la sede en Operativo, que en Económico
 *   se abre en "Caja" y "Deudas y gastos") y "Detalle" para la pestaña que es solo una tabla.
 */

/** Tono de una parte de una barra apilada. Siempre va con su palabra y su numero al lado. */
export type Tono = 'exito' | 'info' | 'aviso' | 'peligro' | 'neutro';

interface NumeroConfig {
  readonly clave: string;
  /** Si la api lo declara como un saldo de hoy y no del periodo. */
  readonly hoy?: boolean;
  /** Un negativo se pinta en rojo (el signo ya esta escrito). */
  readonly signo?: boolean;
}

interface GrandeConfig extends NumeroConfig {
  /** Una linea que dice QUE es el numero, no de donde sale. */
  readonly nota: string;
  /** "29 de 34": el total contra el que se lee, otro indicador de la api. */
  readonly de?: string;
  /** Etiqueta propia del numero grande, si difiere de la del indicador. */
  readonly etiqueta?: string;
  /**
   * Numeros que lo reemplazan si vale cero, en orden: el primero con dato que no este ya en la
   * franja ({@link armarVista}, regla de la franja).
   */
  readonly alternativas?: readonly GrandeConfig[];
}

type BloqueConfig =
  | { readonly tipo: 'numeros'; readonly numeros: readonly NumeroConfig[] }
  | {
      readonly tipo: 'apilada';
      readonly titulo: string;
      readonly partes: readonly { readonly clave: string; readonly tono: Tono }[];
    }
  | { readonly tipo: 'barras'; readonly titulo: string; readonly claves: readonly string[] }
  | {
      readonly tipo: 'barras-de-tabla';
      readonly titulo: string;
      readonly seccion: string;
      readonly columnaEtiqueta: string;
      readonly columnaValor: string;
      /**
       * El indicador de la seccion que es la suma de esa columna: su `tipo` y su `moneda` dicen
       * como se escribe cada fila ("Pendiente" es DINERO, igual que `pendiente`).
       */
      readonly indicador: string;
    }
  | {
      readonly tipo: 'tabla';
      readonly seccion: string;
      /** Cuando la tabla no dice nada nuevo: se pliega detras de "Ver igual" con un aviso. */
      readonly plegarSi?: PlegadoConfig;
    }
  | { readonly tipo: 'evolucion'; readonly series: readonly string[] };

/**
 * Una tabla que repite numeros ya a la vista cuando falta un dato: si la api manda la advertencia
 * o el indicador vale cero, se lee el aviso (en lugar de la advertencia) y la tabla va plegada.
 */
interface PlegadoConfig {
  readonly advertencia: string;
  readonly enCero: string;
  readonly aviso: string;
}

interface PestanaConfig {
  readonly id: string;
  readonly etiqueta: string;
  /** La frase con que empieza la pestaña: que muestra. */
  readonly frase: string;
  /**
   * Lo que se lee en lugar de las barras cuando todas dan cero. Sin texto propio, va
   * {@link TEXTO_EN_CERO}.
   */
  readonly enCero?: string;
  readonly bloques: readonly BloqueConfig[];
}

/**
 * Las secciones de un reporte que la pantalla no muestra (`ignorar`). Tampoco cuentan para decidir
 * si el actor puede ver el reporte.
 */
export function seccionesIgnoradas(codigo: string | undefined): ReadonlySet<string> {
  return new Set(CONFIGURACION[codigo ?? '']?.ignorar ?? []);
}

/** Barras (o tramos) que dan todos cero: no se dibujan, se dice esto. */
export const TEXTO_EN_CERO = 'En este período no hubo movimientos para mostrar acá.';

interface ReporteConfig {
  readonly grandes: readonly GrandeConfig[];
  readonly pestanas: readonly PestanaConfig[];
  /**
   * Secciones que la api manda en este reporte y no se muestran (ni en la pestaña de respaldo):
   * las que repiten otro reporte entero.
   */
  readonly ignorar?: readonly string[];
  /**
   * La frase que reemplaza a la franja cuando casi todo da cero, con los numeros reales. Sin
   * frase propia va {@link FRASE_EN_CERO}.
   */
  readonly frase?: (valor: (clave: string) => number | undefined) => string;
  /**
   * Desde cuantos ceros va la frase, si no es {@link CEROS_PARA_FRASE}. Continuidad usa 2: sus
   * altas y personas casi nunca dan cero, asi que tres ceros no llegarian nunca.
   */
  readonly cerosParaFrase?: number;
}

/**
 * La franja de numeros grandes no muestra ceros si puede evitarlo (paquete final, 10/12/2026):
 * 1. Un numero que vale 0 se reemplaza por su primera alternativa con dato (`alternativas`, por
 *    reporte en la configuracion) que no este ya en la franja.
 * 2. Si aun asi quedan {@link CEROS_PARA_FRASE} o mas ceros (o los `cerosParaFrase` del
 *    reporte), la franja no dice nada: va una frase principal (la del reporte o
 *    {@link FRASE_EN_CERO}) y solo las tarjetas que tienen dato.
 * Las pestañas no cambian: ahi el cero es un dato.
 */
export const CEROS_PARA_FRASE = 3;
export const FRASE_EN_CERO =
  'En este período casi no hubo movimiento: los números principales dan cero.';

/**
 * Indicadores de control: dos numeros que tienen que coincidir y su resta, que deberia ser cero.
 * Son los de la conciliacion de `EconomiaEnElReporte` (cobrado en efectivo contra lo que entro a
 * la caja por cobros). No se muestran sueltos: la resta decide la marca de la cabecera.
 */
export const CLAVE_DE_CONTROL = 'conciliacion-diferencia';
export const CLAVES_DE_CONTROL: readonly string[] = [
  'conciliacion-cobrado-efectivo',
  'conciliacion-caja-de-cobros',
  CLAVE_DE_CONTROL,
];

/**
 * Advertencia de control de pases: si la api la manda, el saldo de creditos no cuadra. No tiene
 * marca verde (no hay un numero que lo confirme): solo el aviso rojo cuando aparece.
 */
export const ADVERTENCIA_DE_CONTROL_PASES = 'saldo-de-pase-no-reconcilia';

const n = (clave: string, extra: Omit<NumeroConfig, 'clave'> = {}): NumeroConfig => ({
  clave,
  ...extra,
});
const numeros = (...lista: (string | NumeroConfig)[]): BloqueConfig => ({
  tipo: 'numeros',
  numeros: lista.map((x) => (typeof x === 'string' ? { clave: x } : x)),
});
const tabla = (seccion: string, plegarSi?: PlegadoConfig): BloqueConfig => ({
  tipo: 'tabla',
  seccion,
  plegarSi,
});
const evolucion = (...series: string[]): PestanaConfig => ({
  id: 'evolucion',
  etiqueta: 'Evolución',
  frase:
    series.length > 1
      ? 'Cómo fueron cambiando estos números a lo largo del período.'
      : 'Cómo fue cambiando este número a lo largo del período.',
  bloques: [{ tipo: 'evolucion', series }],
});

const PRODUCIDO: GrandeConfig = {
  clave: 'devengado',
  nota: 'Lo que se atendió o vendió, se haya cobrado o no',
};
const COBRADO: GrandeConfig = {
  clave: 'cobrado',
  nota: 'Los pagos que se registraron, por cualquier medio',
};

const ESTADOS_DE_TURNOS: BloqueConfig = {
  tipo: 'apilada',
  titulo: 'Turnos por estado',
  partes: [
    { clave: 'turnos-reservados', tono: 'info' },
    { clave: 'turnos-confirmados', tono: 'exito' },
    { clave: 'turnos-cancelados', tono: 'neutro' },
    { clave: 'turnos-ausentes', tono: 'peligro' },
  ],
};

const SESIONES: PestanaConfig = {
  id: 'sesiones',
  etiqueta: 'Sesiones',
  frase: 'Las sesiones atendidas en el período y cuántas sesiones tuvo cada tratamiento.',
  bloques: [
    numeros(
      'sesiones-con-caso',
      'sesiones-sin-caso',
      'asistencia-presente',
      'asistencia-ausente',
      'sesiones-en-borrador',
    ),
    tabla('sesiones'),
  ],
};

const NATURALEZAS_EN_PALABRAS: readonly (readonly [string, string])[] = [
  ['continuidad-a-preventivo', 'en algo preventivo'],
  ['continuidad-a-clinico', 'en un servicio clínico'],
  ['continuidad-a-terapeutico', 'en un servicio terapéutico'],
  ['continuidad-a-bienestar', 'en un servicio de bienestar'],
];

/**
 * "De 18 personas con alta, 4 siguieron en algo preventivo y 2 en un servicio clínico." No suma
 * los destinos: una persona puede seguir en dos tipos de servicio y la api la cuenta en los dos.
 */
export function fraseDeContinuidad(valor: (clave: string) => number | undefined): string {
  const conAlta = valor('continuidad-personas-con-alta') ?? 0;
  if (conAlta === 0) {
    return 'En este período nadie recibió el alta.';
  }
  const de = conAlta === 1 ? 'De 1 persona con alta' : `De ${conAlta} personas con alta`;
  const destinos = NATURALEZAS_EN_PALABRAS.map(
    ([clave, donde]) => [valor(clave) ?? 0, donde] as const,
  )
    .filter(([cuantas]) => cuantas > 0)
    .map(([cuantas, donde], i) =>
      i === 0
        ? `${cuantas} ${cuantas === 1 ? 'siguió' : 'siguieron'} ${donde}`
        : `${cuantas} ${donde}`,
    );
  if (destinos.length === 0) {
    return `${de}, ${conAlta === 1 ? 'no siguió' : 'ninguna siguió'} en otro servicio.`;
  }
  const lista =
    destinos.length === 1
      ? destinos[0]
      : `${destinos.slice(0, -1).join(', ')} y ${destinos[destinos.length - 1]}`;
  return `${de}, ${lista}.`;
}

/** La configuracion de cada reporte, por su codigo. */
export const CONFIGURACION: Readonly<Record<string, ReporteConfig>> = {
  OPERATIVO: {
    grandes: [
      PRODUCIDO,
      COBRADO,
      {
        clave: 'sesiones-cerradas',
        nota: 'Sesiones terminadas y cerradas en el período',
        alternativas: [{ clave: 'turnos-totales', nota: 'Todos los turnos del período' }],
      },
      { clave: 'tasa-ausentismo', nota: 'Turnos en que el paciente faltó, de los no cancelados' },
    ],
    pestanas: [
      evolucion('devengado', 'cobrado'),
      {
        // Lo mismo que las pestañas "Caja" y "Deudas y gastos" del Económico, juntas.
        id: 'caja-y-deudas',
        etiqueta: 'Caja y deudas',
        frase: 'La plata de la sede: lo que te deben, la caja en efectivo y los gastos.',
        bloques: [
          numeros(
            n('deuda-vigente', { hoy: true }),
            'egresos-confirmados',
            n('egresos-saldo-pendiente', { hoy: true }),
            'caja-ingresos-efectivo',
            'caja-egresos-efectivo',
            n('caja-diferencias-de-arqueo', { signo: true }),
            'devengado-anulado',
          ),
        ],
      },
      SESIONES,
      {
        id: 'turnos',
        etiqueta: 'Turnos',
        frase: 'Cómo terminaron los turnos del período, día por día.',
        bloques: [
          ESTADOS_DE_TURNOS,
          numeros('turnos-totales', 'turnos-en-espera', 'turnos-reprogramados'),
          tabla('turnos'),
        ],
      },
    ],
  },
  TURNOS: {
    grandes: [
      { clave: 'turnos-totales', nota: 'Todos los turnos del período, sin los borrados' },
      { clave: 'turnos-reservados', nota: 'Turnos dados que no se cancelaron ni faltaron' },
      { clave: 'turnos-ausentes', nota: 'Turnos en que el paciente no vino' },
      { clave: 'tasa-ausentismo', nota: 'Turnos en que el paciente faltó, de los no cancelados' },
    ],
    pestanas: [
      evolucion('turnos-totales', 'turnos-ausentes'),
      {
        id: 'estados',
        etiqueta: 'Por estado',
        frase: 'Cuántos turnos quedaron en cada estado.',
        bloques: [
          ESTADOS_DE_TURNOS,
          numeros(
            'turnos-confirmados',
            'turnos-en-espera',
            'turnos-reprogramados',
            'turnos-cancelados',
          ),
        ],
      },
      {
        id: 'detalle',
        etiqueta: 'Detalle',
        frase: 'Los turnos de cada día, por estado.',
        bloques: [tabla('turnos')],
      },
    ],
  },
  CLINICO: {
    grandes: [
      { clave: 'casos-activos-al-corte', hoy: true, nota: 'Tratamientos que siguen abiertos hoy' },
      { clave: 'casos-abiertos-en-el-periodo', nota: 'Tratamientos que empezaron en el período' },
      { clave: 'casos-cerrados-en-el-periodo', nota: 'Tratamientos que terminaron en el período' },
      { clave: 'sesiones-cerradas', nota: 'Sesiones terminadas y cerradas en el período' },
    ],
    pestanas: [evolucion('sesiones-cerradas'), SESIONES],
  },
  ECONOMICO: {
    grandes: [
      PRODUCIDO,
      COBRADO,
      { clave: 'deuda-vigente', hoy: true, nota: 'Lo que pacientes y obras sociales deben hoy' },
      {
        clave: 'egresos-confirmados',
        nota: 'Los gastos de la sede registrados en el período',
        alternativas: [
          { clave: 'caja-ingresos-efectivo', nota: 'El efectivo que entró a la caja' },
        ],
      },
    ],
    pestanas: [
      evolucion('devengado', 'cobrado'),
      {
        id: 'caja',
        etiqueta: 'Caja',
        frase: 'El efectivo que entró y salió de la caja, y lo que faltó o sobró al contarla.',
        bloques: [
          numeros(
            'caja-ingresos-efectivo',
            'caja-egresos-efectivo',
            n('caja-diferencias-de-arqueo', { signo: true }),
          ),
        ],
      },
      {
        id: 'deudas',
        etiqueta: 'Deudas y gastos',
        frase: 'Lo que te deben, lo que falta pagar de los gastos y lo producido que se anuló.',
        bloques: [
          numeros(
            n('deuda-vigente', { hoy: true }),
            n('egresos-saldo-pendiente', { hoy: true }),
            'devengado-anulado',
          ),
        ],
      },
    ],
  },
  FINANCIADORES: {
    grandes: [
      { clave: 'prestado', nota: 'Lo atendido a cargo de obras sociales y prepagas' },
      {
        clave: 'facturado',
        nota: 'Lo que ya se les facturó',
        alternativas: [{ clave: 'presentado', nota: 'Lo que se les presentó para cobrar' }],
      },
      { clave: 'cobrado-de-financiadores', nota: 'Lo que pagaron dentro del período' },
      {
        clave: 'pendiente',
        nota: 'Lo que todavía no pagaron de lo presentado en el período',
      },
    ],
    pestanas: [
      {
        id: 'quien-debe',
        etiqueta: 'Quién debe',
        frase: 'Cuánto te debe cada obra social y prepaga.',
        enCero: 'En este período no quedó nada pendiente de cobro con obras sociales ni prepagas.',
        bloques: [
          {
            tipo: 'barras-de-tabla',
            titulo: 'Falta cobrar, por obra social o prepaga',
            seccion: 'financiadores',
            columnaEtiqueta: 'Financiador',
            columnaValor: 'Pendiente',
            indicador: 'pendiente',
          },
        ],
      },
      {
        id: 'recorrido',
        etiqueta: 'De la atención al cobro',
        frase:
          'Cada paso, de lo atendido a lo cobrado: se presenta, se factura, la obra social ' +
          'puede descontar algo y después paga.',
        bloques: [
          numeros(
            'prestado',
            'presentado',
            'facturado',
            'debitado',
            'cobrado-de-lotes-del-periodo',
            'pendiente',
          ),
        ],
      },
      {
        id: 'detalle',
        etiqueta: 'Detalle',
        frase: 'Los mismos pasos, para cada obra social y prepaga.',
        bloques: [tabla('financiadores')],
      },
    ],
  },
  CLASES: {
    grandes: [
      {
        clave: 'clases-dictadas',
        de: 'clases-programadas',
        etiqueta: 'Clases dictadas',
        nota: 'Clases ya dadas, de las programadas en el período',
      },
      { clave: 'clases-ocupacion', nota: 'Lugares ocupados, de los lugares que había' },
      {
        clave: 'participacion-tasa-asistencia',
        nota: 'Alumnos que vinieron, de las asistencias tomadas',
      },
      { clave: 'participacion-inscripciones', nota: 'Anotaciones a clases del período' },
    ],
    pestanas: [
      {
        id: 'clases',
        etiqueta: 'Clases',
        frase: 'Las clases del período, cuántas se dieron y cuánto se llenaron.',
        bloques: [
          numeros(
            'clases-programadas',
            'clases-dictadas',
            'clases-por-dictar',
            'clases-en-curso',
            'clases-canceladas',
            'clases-capacidad-ofrecida',
            'clases-lugares-ocupados',
          ),
        ],
      },
      {
        id: 'asistencia',
        etiqueta: 'Asistencia',
        frase: 'Quiénes vinieron a las clases y cómo se movieron las inscripciones.',
        bloques: [
          {
            tipo: 'apilada',
            titulo: 'Asistencias tomadas',
            partes: [
              { clave: 'participacion-presentes', tono: 'exito' },
              { clave: 'participacion-presentes-tarde', tono: 'aviso' },
              { clave: 'participacion-ausentes', tono: 'peligro' },
            ],
          },
          numeros(
            'participacion-asistencias',
            'participacion-asistencias-corregidas',
            'participacion-inscriptos',
            'participacion-confirmadas',
            'participacion-canceladas',
            'participacion-en-espera',
            'participacion-promovidas',
          ),
        ],
      },
      {
        id: 'detalle',
        etiqueta: 'Detalle',
        frase: 'Cada clase del período: cuándo fue, en qué estado quedó y cuánto se llenó.',
        bloques: [tabla('clases')],
      },
    ],
  },
  PASES: {
    grandes: [
      {
        clave: 'pases-packs-vendidos',
        nota: 'Packs de clases o sesiones vendidos en el período',
        alternativas: [
          { clave: 'pases-packs-vigentes', hoy: true, nota: 'Packs que siguen vigentes' },
        ],
      },
      {
        clave: 'pases-abonos-vendidos',
        nota: 'Abonos mensuales vendidos en el período',
        alternativas: [
          { clave: 'pases-abonos-vigentes', hoy: true, nota: 'Abonos que siguen vigentes' },
        ],
      },
      {
        clave: 'pases-creditos-disponibles',
        hoy: true,
        nota: 'Clases o sesiones pagas que quedan por usar',
      },
      {
        clave: 'pases-creditos-vencidos',
        nota: 'Clases o sesiones pagas que vencieron sin usarse',
        alternativas: [
          { clave: 'pases-creditos-consumidos', nota: 'Clases o sesiones pagas que se usaron' },
        ],
      },
    ],
    pestanas: [
      {
        id: 'creditos',
        etiqueta: 'Créditos',
        frase:
          'Un crédito es una clase o sesión incluida en un pack o abono. Así se movieron en el ' +
          'período.',
        bloques: [
          {
            tipo: 'barras',
            titulo: 'Créditos en el período',
            claves: [
              'pases-creditos-vendidos',
              'pases-creditos-consumidos',
              'pases-creditos-vencidos',
              'pases-creditos-devueltos',
            ],
          },
          numeros('pases-creditos-ajustados'),
        ],
      },
      {
        id: 'vigentes',
        etiqueta: 'Vigentes y vencidos',
        frase: 'Los packs y abonos que siguen vigentes hoy y los que vencieron o se anularon.',
        bloques: [
          numeros(
            n('pases-packs-vigentes', { hoy: true }),
            n('pases-abonos-vigentes', { hoy: true }),
            'pases-packs-vencidos',
            'pases-abonos-vencidos',
            'pases-packs-anulados',
            'pases-abonos-anulados',
            'pases-abonos-renovados',
          ),
        ],
      },
      {
        id: 'detalle',
        etiqueta: 'Detalle',
        frase: 'Los movimientos de cada pack y abono.',
        bloques: [tabla('pases')],
      },
    ],
  },
  CONTINUIDAD: {
    frase: fraseDeContinuidad,
    cerosParaFrase: 2,
    grandes: [
      { clave: 'continuidad-altas', nota: 'Altas que se dieron en el período' },
      { clave: 'continuidad-personas-con-alta', nota: 'Personas distintas que recibieron el alta' },
      {
        clave: 'continuidad-a-preventivo',
        nota: 'Personas con alta que siguieron en algo preventivo',
        alternativas: [
          {
            clave: 'continuidad-a-terapeutico',
            nota: 'Personas con alta que siguieron en un servicio terapéutico',
          },
          {
            clave: 'continuidad-a-clinico',
            nota: 'Personas con alta que siguieron en un servicio clínico',
          },
          {
            clave: 'continuidad-a-bienestar',
            nota: 'Personas con alta que siguieron en un servicio de bienestar',
          },
        ],
      },
      {
        clave: 'continuidad-tasa-preventivo',
        nota: 'De las personas con alta, las que siguieron en algo preventivo',
      },
    ],
    pestanas: [
      {
        id: 'adonde',
        etiqueta: 'Adónde van',
        frase: 'Qué hicieron después las personas que recibieron el alta.',
        bloques: [
          {
            tipo: 'barras',
            titulo: 'Personas con alta que siguen en otro servicio',
            claves: [
              'continuidad-a-clinico',
              'continuidad-a-terapeutico',
              'continuidad-a-preventivo',
              'continuidad-a-bienestar',
            ],
          },
        ],
      },
      {
        id: 'detalle',
        etiqueta: 'Detalle',
        frase: 'Cuántas personas con alta siguieron en cada servicio.',
        bloques: [tabla('continuidad')],
      },
    ],
  },
  SERVICIOS: {
    // La api suma la seccion `clases` (CA-M23-009-06): es el reporte Clases entero, que tiene el
    // suyo. Aca solo se repetiria como una quinta pestaña.
    ignorar: ['clases'],
    grandes: [
      { clave: 'rentabilidad-ingresos', nota: 'Lo que se atendió o vendió, se haya cobrado o no' },
      {
        clave: 'servicios-caja-cobrado',
        nota: 'Los pagos que se registraron, por cualquier medio',
      },
      { clave: 'rentabilidad-resultado', nota: 'Lo producido menos todos los gastos' },
      {
        clave: 'servicios-creditos-consumidos',
        nota: 'Clases o sesiones de packs y abonos que se usaron',
        alternativas: [
          {
            clave: 'servicios-creditos-vendidos',
            nota: 'Clases o sesiones de packs y abonos que se vendieron',
          },
        ],
      },
    ],
    pestanas: [
      {
        id: 'por-tipo',
        etiqueta: 'Por tipo',
        frase: 'Lo producido y lo cobrado de cada tipo de servicio.',
        bloques: [
          {
            tipo: 'barras',
            titulo: 'Producido por tipo de servicio',
            claves: [
              'servicios-devengado-prestaciones',
              'servicios-devengado-clases',
              'servicios-devengado-packs',
              'servicios-devengado-abonos',
            ],
          },
          numeros(
            'servicios-cobrado-prestaciones',
            'servicios-cobrado-clases',
            'servicios-cobrado-packs',
            'servicios-cobrado-abonos',
            'servicios-anticipos-sin-imputar',
          ),
          tabla('ingresos-por-servicio'),
        ],
      },
      {
        id: 'ganancia',
        etiqueta: 'Ganancia',
        frase: 'Lo producido por cada servicio menos sus gastos.',
        bloques: [
          numeros(
            'rentabilidad-egresos-imputados',
            'rentabilidad-egresos-sin-imputar',
            'rentabilidad-margen-de-servicios',
            n('rentabilidad-resultado', { signo: true }),
          ),
          // Sin gastos asignados a un servicio, la ganancia de cada uno es lo que produjo: la
          // tabla repite los numeros de "Por tipo" y lo util es decir como verla.
          tabla('rentabilidad-por-servicio', {
            advertencia: 'rentabilidad-sin-costos',
            enCero: 'rentabilidad-egresos-imputados',
            aviso:
              'Para ver la ganancia de cada servicio, al cargar un gasto elegí a qué servicio ' +
              'corresponde.',
          }),
        ],
      },
      {
        id: 'cobrado',
        etiqueta: 'Cobrado por servicio',
        frase: 'Lo cobrado en el período, repartido por servicio y por medio de pago.',
        bloques: [
          numeros('servicios-caja-imputado', 'servicios-caja-sin-imputar'),
          tabla('caja-por-servicio'),
        ],
      },
      {
        id: 'creditos',
        etiqueta: 'Créditos',
        frase:
          'Clases o sesiones de packs y abonos, por servicio. Usar un crédito no es plata nueva: ' +
          'se cobró al vender el pack o el abono.',
        bloques: [
          numeros('servicios-creditos-vendidos', 'servicios-creditos-devueltos'),
          tabla('creditos-por-servicio'),
        ],
      },
    ],
  },
};

// --- Lo que se dibuja ----------------------------------------------------------------------

/** De donde sale un numero, ya en claro. */
export interface Origen {
  readonly etiqueta: string;
  readonly fuente: string;
  readonly criterio: string;
}

export interface Numero {
  readonly clave: string;
  readonly etiqueta: string;
  readonly valor: string;
  readonly hoy: boolean;
  readonly negativo: boolean;
  readonly origen: Origen;
}

export interface NumeroGrande extends Numero {
  readonly nota: string;
}

export interface ParteApilada {
  readonly etiqueta: string;
  readonly valor: number;
  readonly texto: string;
  readonly tono: Tono;
}

export interface BarraHorizontal {
  readonly etiqueta: string;
  readonly valor: number;
  readonly texto: string;
}

export type Bloque =
  | { readonly tipo: 'numeros'; readonly numeros: readonly Numero[] }
  | {
      readonly tipo: 'apilada';
      readonly titulo: string;
      readonly partes: readonly ParteApilada[];
      /** Lo que se lee si todos los tramos dan cero. */
      readonly textoEnCero: string;
    }
  | {
      readonly tipo: 'barras';
      readonly titulo: string;
      readonly barras: readonly BarraHorizontal[];
      /** Lo que se lee si todas las barras dan cero. */
      readonly textoEnCero: string;
    }
  | {
      readonly tipo: 'tabla';
      readonly titulo: string;
      readonly columnas: readonly string[];
      readonly encabezados: readonly string[];
      readonly filas: readonly (readonly string[])[];
      /** Plegada detras de "Ver igual": repite lo que ya esta a la vista. */
      readonly plegada: boolean;
    }
  | { readonly tipo: 'evolucion'; readonly series: readonly string[] };

export interface PestanaDeReporte {
  readonly id: string;
  readonly etiqueta: string;
  readonly frase: string;
  /** Lo primero que se lee de la pestaña, antes que cualquier numero (una tabla plegada). */
  readonly avisoPrincipal: string | null;
  readonly bloques: readonly Bloque[];
  /** Advertencias de las secciones que esta pestaña muestra, ya en claro. */
  readonly avisos: readonly string[];
  /** De donde sale cada numero de la pestaña. */
  readonly origenes: readonly Origen[];
}

/** El resultado del control de la caja: cuadra o no, y los dos numeros que se comparan. */
export interface Control {
  readonly cuadra: boolean;
  readonly diferencia: string;
  readonly cobradoEfectivo: string;
  readonly cajaDeCobros: string;
}

export interface VistaDeReporte {
  /** La frase que reemplaza a la franja cuando casi todo da cero; si no, null. */
  readonly frasePrincipal: string | null;
  readonly grandes: readonly NumeroGrande[];
  readonly control: Control | null;
  /** Aviso rojo de pases cuyo saldo de creditos no cuadra, si la api lo manda. */
  readonly avisoDeControl: string | null;
  readonly pestanas: readonly PestanaDeReporte[];
  /** Advertencias que no son de ninguna pestaña visible, ya en claro. */
  readonly avisosGenerales: readonly string[];
}

/**
 * Arma lo que se dibuja a partir de la respuesta de la api y la configuracion del reporte. Pura:
 * no formatea nada que `valorDeIndicador` no formatee y no suma ni resta numeros.
 */
export function armarVista(reporte: ReporteResponse): VistaDeReporte {
  const config: ReporteConfig = CONFIGURACION[reporte.reporte ?? ''] ?? {
    grandes: [],
    pestanas: [],
  };
  const ignoradas = new Set(config.ignorar ?? []);
  const secciones = (reporte.secciones ?? []).filter((s) => !ignoradas.has(s.seccion ?? ''));
  const indicadores = new Map<string, { ind: IndicadorDeReporteResponse; seccion: string }>();
  for (const s of secciones) {
    for (const ind of s.indicadores ?? []) {
      if (ind.clave && !indicadores.has(ind.clave)) {
        indicadores.set(ind.clave, { ind, seccion: s.seccion ?? '' });
      }
    }
  }
  const porSeccion = new Map(secciones.map((s) => [s.seccion ?? '', s]));
  // Los importes de control se leen en la marca de caja; sin una diferencia con valor no hay
  // marca, y entonces se muestran como cualquier otro numero (no se pierden).
  const control = controlDe(indicadores.get(CLAVE_DE_CONTROL)?.ind, indicadores);
  const usados = new Set<string>(control !== null ? CLAVES_DE_CONTROL : []);
  const tablasUsadas = new Set<string>();

  const numero = (c: NumeroConfig): Numero | null => {
    const encontrado = indicadores.get(c.clave);
    if (!encontrado) {
      return null;
    }
    usados.add(c.clave);
    const { ind } = encontrado;
    return {
      clave: c.clave,
      etiqueta: etiquetaClara(ind.clave, ind.etiqueta),
      valor: valorDeIndicador(ind),
      hoy: c.hoy ?? false,
      negativo: (c.signo ?? false) && (ind.valor ?? 0) < 0,
      origen: origenDe(ind),
    };
  };

  const valorDe = (clave: string) => indicadores.get(clave)?.ind.valor;
  const enLaFranja = new Set(config.grandes.map((g) => g.clave));
  const elegidos = config.grandes.map((g) => {
    if ((valorDe(g.clave) ?? 0) !== 0 || !indicadores.has(g.clave)) {
      return g;
    }
    const alternativa = (g.alternativas ?? []).find(
      (a) => !enLaFranja.has(a.clave) && (valorDe(a.clave) ?? 0) !== 0,
    );
    if (alternativa) {
      enLaFranja.add(alternativa.clave);
    }
    return alternativa ?? g;
  });
  const ceros = elegidos.filter(
    (g) => indicadores.has(g.clave) && (valorDe(g.clave) ?? 0) === 0,
  ).length;
  const frasePrincipal =
    ceros >= (config.cerosParaFrase ?? CEROS_PARA_FRASE)
      ? (config.frase?.(valorDe) ?? FRASE_EN_CERO)
      : null;

  // Un numero de la franja que se reemplazo o se saco por cero ya se leyo (en la frase o en su
  // lugar): no cae en una pestaña de respaldo.
  config.grandes.forEach((g) => usados.add(g.clave));
  const grandes: NumeroGrande[] = [];
  for (const g of elegidos) {
    usados.add(g.clave);
    if (frasePrincipal !== null && (valorDe(g.clave) ?? 0) === 0) {
      continue;
    }
    const base = numero(g);
    if (base === null) {
      continue;
    }
    const total = g.de ? numero({ clave: g.de }) : null;
    grandes.push({
      ...base,
      etiqueta: g.etiqueta ?? base.etiqueta,
      valor: total ? `${base.valor} de ${total.valor}` : base.valor,
      nota: g.nota,
    });
  }

  const pestanas: PestanaDeReporte[] = [];
  // Las advertencias que una pestaña reemplazo por su aviso principal no se repiten arriba.
  const reemplazadasEnElReporte = new Set<string>();
  for (const p of config.pestanas) {
    const textoEnCero = p.enCero ?? TEXTO_EN_CERO;
    // Lo que ya esta en una barra apilada de la pestaña no se repite como numero chico.
    const enLaBarra = new Set(
      p.bloques.flatMap((b) => (b.tipo === 'apilada' ? b.partes.map((x) => x.clave) : [])),
    );
    const bloques: Bloque[] = [];
    const seccionesDeLaPestana = new Set<string>();
    const origenes: Origen[] = [];
    let avisoPrincipal: string | null = null;
    const advertenciasReemplazadas = new Set<string>();
    const anotar = (clave: string) => {
      const encontrado = indicadores.get(clave);
      if (encontrado) {
        seccionesDeLaPestana.add(encontrado.seccion);
        origenes.push(origenDe(encontrado.ind));
      }
    };

    for (const b of p.bloques) {
      switch (b.tipo) {
        case 'numeros': {
          const lista = b.numeros
            .filter((x) => !enLaBarra.has(x.clave))
            .map(numero)
            .filter((x): x is Numero => x !== null);
          lista.forEach((x) => anotar(x.clave));
          if (lista.length > 0) {
            bloques.push({ tipo: 'numeros', numeros: lista });
          }
          break;
        }
        case 'apilada': {
          const partes: ParteApilada[] = [];
          for (const parte of b.partes) {
            const x = numero({ clave: parte.clave });
            const ind = indicadores.get(parte.clave)?.ind;
            if (x !== null && ind) {
              anotar(parte.clave);
              partes.push({
                etiqueta: x.etiqueta,
                valor: ind.valor ?? 0,
                texto: x.valor,
                tono: parte.tono,
              });
            }
          }
          if (partes.length > 0) {
            bloques.push({ tipo: 'apilada', titulo: b.titulo, partes, textoEnCero });
          }
          break;
        }
        case 'barras': {
          const barras: BarraHorizontal[] = [];
          for (const clave of b.claves) {
            const x = numero({ clave });
            const ind = indicadores.get(clave)?.ind;
            if (x !== null && ind) {
              anotar(clave);
              barras.push({ etiqueta: x.etiqueta, valor: ind.valor ?? 0, texto: x.valor });
            }
          }
          if (barras.length > 0) {
            bloques.push({ tipo: 'barras', titulo: b.titulo, barras, textoEnCero });
          }
          break;
        }
        case 'barras-de-tabla': {
          const seccion = porSeccion.get(b.seccion);
          const barras = barrasDeTabla(
            seccion,
            b.columnaEtiqueta,
            b.columnaValor,
            indicadores.get(b.indicador)?.ind,
          );
          if (seccion) {
            seccionesDeLaPestana.add(b.seccion);
          }
          if (barras !== null) {
            bloques.push({ tipo: 'barras', titulo: b.titulo, barras, textoEnCero });
          }
          break;
        }
        case 'tabla': {
          const seccion = porSeccion.get(b.seccion);
          const plegada =
            b.plegarSi !== undefined && hayQuePlegar(b.plegarSi, reporte, indicadores);
          const bloque = seccion ? bloqueDeTabla(seccion, plegada) : null;
          if (seccion) {
            seccionesDeLaPestana.add(b.seccion);
          }
          if (bloque !== null) {
            tablasUsadas.add(b.seccion);
            bloques.push(bloque);
            if (plegada && b.plegarSi) {
              avisoPrincipal = b.plegarSi.aviso;
              advertenciasReemplazadas.add(b.plegarSi.advertencia);
              reemplazadasEnElReporte.add(b.plegarSi.advertencia);
            }
          }
          break;
        }
        case 'evolucion':
          // La serie llega aparte (DP-45): la pagina decide si la pestaña queda.
          bloques.push({ tipo: 'evolucion', series: b.series });
          break;
      }
    }

    if (bloques.length > 0) {
      pestanas.push({
        id: p.id,
        etiqueta: p.etiqueta,
        frase: p.frase,
        avisoPrincipal,
        bloques,
        avisos: avisosDe(reporte, seccionesDeLaPestana, advertenciasReemplazadas),
        origenes,
      });
    }
  }

  // Fallback: lo que la configuracion no ubico, en una pestaña con el titulo de su seccion.
  for (const s of secciones) {
    const nombre = s.seccion ?? '';
    const sueltos = (s.indicadores ?? []).filter((ind) => ind.clave && !usados.has(ind.clave));
    const tablaSuelta = tablasUsadas.has(nombre) ? null : bloqueDeTabla(s);
    if (sueltos.length === 0 && tablaSuelta === null) {
      continue;
    }
    const bloques: Bloque[] = [];
    if (sueltos.length > 0) {
      bloques.push({
        tipo: 'numeros',
        numeros: sueltos.map((ind) => ({
          clave: ind.clave ?? '',
          etiqueta: etiquetaClara(ind.clave, ind.etiqueta),
          valor: valorDeIndicador(ind),
          hoy: false,
          negativo: false,
          origen: origenDe(ind),
        })),
      });
    }
    if (tablaSuelta !== null) {
      bloques.push(tablaSuelta);
    }
    const titulo = tituloClaro(nombre, s.titulo);
    pestanas.push({
      id: `seccion-${nombre}`,
      etiqueta: titulo,
      frase: `Otros números de ${titulo.toLowerCase()} en este período.`,
      avisoPrincipal: null,
      bloques,
      avisos: avisosDe(reporte, new Set([nombre])),
      origenes: sueltos.map(origenDe),
    });
  }

  ordenarPestanas(pestanas);
  const avisosEnPestanas = new Set(pestanas.flatMap((p) => p.avisos));

  return {
    frasePrincipal,
    grandes,
    control,
    avisoDeControl: avisoDePases(reporte),
    pestanas,
    avisosGenerales: (reporte.advertencias ?? [])
      .filter(
        (a) =>
          a.codigo !== ADVERTENCIA_ACTIVIDAD_PROPIA &&
          a.codigo !== ADVERTENCIA_DE_CONTROL_PASES &&
          !reemplazadasEnElReporte.has(a.codigo ?? ''),
      )
      .map((a) => advertenciaClara(a.codigo, a.detalle))
      .filter((texto) => !avisosEnPestanas.has(texto)),
  };
}

/**
 * Las pestañas que son solo una tabla, al final y en su orden; las demas quedan como estan. Vale
 * tambien para las de respaldo, que pueden venir despues de un "Detalle" de la configuracion.
 */
export function ordenarPestanas(pestanas: PestanaDeReporte[]): void {
  const soloTabla = (p: PestanaDeReporte) => p.bloques.every((b) => b.tipo === 'tabla');
  const ordenadas = [...pestanas.filter((p) => !soloTabla(p)), ...pestanas.filter(soloTabla)];
  pestanas.splice(0, pestanas.length, ...ordenadas);
}

function origenDe(ind: IndicadorDeReporteResponse): Origen {
  return {
    etiqueta: etiquetaClara(ind.clave, ind.etiqueta),
    ...origenClaro(ind.clave, ind.fuente, ind.criterioDeFecha),
  };
}

function avisosDe(
  reporte: ReporteResponse,
  secciones: ReadonlySet<string>,
  reemplazadas: ReadonlySet<string> = new Set(),
): string[] {
  return (reporte.advertencias ?? [])
    .filter(
      (a) =>
        a.seccion !== undefined &&
        secciones.has(a.seccion) &&
        !reemplazadas.has(a.codigo ?? '') &&
        a.codigo !== ADVERTENCIA_ACTIVIDAD_PROPIA &&
        a.codigo !== ADVERTENCIA_DE_CONTROL_PASES,
    )
    .map((a) => advertenciaClara(a.codigo, a.detalle));
}

function hayQuePlegar(
  plegado: PlegadoConfig,
  reporte: ReporteResponse,
  indicadores: ReadonlyMap<string, { ind: IndicadorDeReporteResponse }>,
): boolean {
  const enCero = indicadores.get(plegado.enCero)?.ind;
  return (
    (reporte.advertencias ?? []).some((a) => a.codigo === plegado.advertencia) ||
    (enCero !== undefined && (enCero.valor ?? 0) === 0)
  );
}

function bloqueDeTabla(seccion: SeccionDeReporteResponse, plegada = false): Bloque | null {
  const columnas = seccion.columnas ?? [];
  if (columnas.length === 0) {
    return null;
  }
  return {
    tipo: 'tabla',
    titulo: tituloClaro(seccion.seccion, seccion.titulo),
    columnas,
    encabezados: columnas.map(columnaClara),
    filas: seccion.filas ?? [],
    plegada,
  };
}

/**
 * Barras horizontales desde dos columnas de una tabla: un nombre y un valor por fila. Cada valor
 * se escribe con el tipo y la moneda del indicador que suma esa columna, como los numeros grandes
 * ("0" llega sin decimales y es "$ 0,00"). Sin ese indicador, solo se formatea lo que ya parece
 * un importe.
 */
function barrasDeTabla(
  seccion: SeccionDeReporteResponse | undefined,
  columnaEtiqueta: string,
  columnaValor: string,
  indicador: IndicadorDeReporteResponse | undefined,
): BarraHorizontal[] | null {
  const columnas = seccion?.columnas ?? [];
  const iEtiqueta = columnas.indexOf(columnaEtiqueta);
  const iValor = columnas.indexOf(columnaValor);
  if (!seccion || iEtiqueta < 0 || iValor < 0) {
    return null;
  }
  const moneda = seccion.indicadores?.find((i) => i.tipo === 'DINERO')?.moneda ?? 'ARS';
  return (seccion.filas ?? [])
    .map((fila) => {
      const celda = fila[iValor] ?? '';
      const numero = celda.trim() === '' ? NaN : Number(celda);
      const valor = Number.isFinite(numero) ? numero : 0;
      let texto = celda;
      if (indicador?.tipo !== undefined && Number.isFinite(numero)) {
        texto = valorDeIndicador({ tipo: indicador.tipo, moneda: indicador.moneda, valor });
      } else if (esImporteEnCelda(celda)) {
        texto = valorDeIndicador({ tipo: 'DINERO', moneda, valor });
      }
      return { etiqueta: fila[iEtiqueta] ?? '', valor, texto };
    })
    .sort((a, b) => b.valor - a.valor);
}

function controlDe(
  diferencia: IndicadorDeReporteResponse | undefined,
  indicadores: ReadonlyMap<string, { ind: IndicadorDeReporteResponse }>,
): Control | null {
  const valor = diferencia?.valor;
  if (diferencia === undefined || valor === undefined || valor === null) {
    // Sin el dato no se dice que cuadra ni que no cuadra.
    return null;
  }
  const texto = (clave: string) => {
    const ind = indicadores.get(clave)?.ind;
    return ind ? valorDeIndicador(ind) : '—';
  };
  return {
    cuadra: valor === 0,
    diferencia: valorDeIndicador(diferencia),
    cobradoEfectivo: texto('conciliacion-cobrado-efectivo'),
    cajaDeCobros: texto('conciliacion-caja-de-cobros'),
  };
}

function avisoDePases(reporte: ReporteResponse): string | null {
  const advertencia = reporte.advertencias?.find((a) => a.codigo === ADVERTENCIA_DE_CONTROL_PASES);
  return advertencia ? advertenciaClara(advertencia.codigo, advertencia.detalle) : null;
}
