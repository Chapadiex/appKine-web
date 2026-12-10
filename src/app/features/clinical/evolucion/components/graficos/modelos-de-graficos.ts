/**
 * Entrada de los gráficos de la pestaña «Evolución» del paciente.
 *
 * <p><b>Independientes del cliente generado.</b> Los gráficos no saben de la API: quien los usa
 * (la página de la pestaña) traduce `EvolucionDelCasoResponse` a estas formas. Así el dibujo no se
 * rompe si el contrato agrega campos y se puede probar con los datos de la maqueta tal cual.
 *
 * <p><b>Fechas.</b> Todas son fechas ISO sin hora (`2026-12-07`), como las manda el servidor
 * (`LocalDate`). Los gráficos nunca las pasan por `Date` con zona: las ubican por día calendario.
 *
 * <p><b>Textos.</b> Los que vienen armados (huecos, eventos del plan, lectura) los escribe el
 * servidor en castellano y se muestran tal cual.
 */

/** Lo que el paciente refiere respecto de la sesión anterior (columna `sesion.evolucion`). */
export type RefiereElPaciente = 'MEJOR' | 'IGUAL' | 'PEOR' | 'SIN_REFERENCIA';

/** Un valor de una serie en el tiempo: una toma de una medida o el dolor de una sesión. */
export interface PuntoDeSerie {
  /** Fecha ISO de la toma (`2026-12-07`). Es la posición en el eje horizontal. */
  readonly x: string;
  /** El valor medido, en la unidad de la medida. */
  readonly y: number;
  /** Sesión en la que se tomó, si se conoce. Solo identifica; el gráfico no la usa para ubicar. */
  readonly sesionId?: string;
}

/** Una sesión cerrada del caso, tal como la dibuja «Sesión por sesión». */
export interface SesionDelGrafico {
  /** Identificador de la sesión: clave estable para el `@for`. Si falta se usa el número. */
  readonly sesionId?: string;
  /** Fecha ISO de la sesión. Cada sesión es una línea vertical en esa fecha. */
  readonly fecha: string;
  /** Número de la sesión dentro del caso (`numero_en_caso`): «sesión 13». */
  readonly numero: number;
  /** Dolor EVA de 0 a 10, o `null` si no se registró: la sesión queda sin punto de dolor. */
  readonly dolor: number | null;
  /** Lo que refirió el paciente respecto de la sesión anterior; `null` o `SIN_REFERENCIA` no se escribe. */
  readonly refiere: RefiereElPaciente | null;
  /** Ids de los tratamientos aplicados (los `id` de {@link TratamientoDelGrafico}). */
  readonly practicas: readonly string[];
  /** `false` si el paciente no vino: esas sesiones no se dibujan. Si falta, se toma como presente. */
  readonly presente?: boolean;
}

/** Un tratamiento (práctica) del caso: una fila del bloque «Tratamientos aplicados». */
export interface TratamientoDelGrafico {
  /** Id de la práctica; es lo que traen las sesiones en `practicas`. */
  readonly id: string;
  /** Nombre visible («Ejercicios terapéuticos»). */
  readonly nombre: string;
  /** En cuántas sesiones del caso se aplicó: el número al lado del nombre. */
  readonly total: number;
}

/** Un tramo sin sesiones (≥ 14 días): se raya en todo el alto y corta la línea. */
export interface Hueco {
  /** Primer día sin sesiones (ISO). */
  readonly desde: string;
  /** Último día sin sesiones (ISO). */
  readonly hasta: string;
  /** Rótulo armado por el servidor: «Sin sesiones: 3 semanas». */
  readonly texto: string;
}

/** Una versión del plan de tratamiento: línea vertical violeta con su rótulo. */
export interface EventoDelPlan {
  /** Fecha ISO en que se registró la versión. */
  readonly fecha: string;
  /** Rótulo armado por el servidor: «Plan v2: se suma magnetoterapia». */
  readonly texto: string;
}

/** Cómo se lee el cambio de una medida (lo decide el servidor). */
export type EstadoDeLectura =
  'POCOS_DATOS' | 'EMPEZO_BAJO' | 'MEJORA_IMPORTANTE' | 'MEJORA' | 'SIN_CAMBIO' | 'EMPEORA';

/** Un valor con la fecha en que se tomó. */
export interface ValorFechado {
  readonly valor: number;
  /** Fecha ISO de la toma. */
  readonly fecha: string;
}

/** Una fila de «Todas las medidas». El dolor es una medida más, con `esDolor`. */
export interface MedidaDeLaTabla {
  /** Clave estable de la fila (código de la medida y lado). Se usa para recordar qué fila está abierta. */
  readonly clave: string;
  /** Nombre corto de la medida («Flexión de rodilla», «LEFS»). */
  readonly nombre: string;
  /** Segunda línea debajo del nombre: escala y sentido («0 a 10 · mejora cuando baja»). */
  readonly detalle: string;
  /** Código de la medida en el catálogo («LEFS», «GONIO_RODILLA_FLEXION»; «ACTIVIDAD_7» en una actividad). */
  readonly codigo?: string | null;
  /** Grupo de la tabla («Función», «Dolor», «Movilidad», «Fuerza»…). Las filas llegan ya ordenadas por grupo. */
  readonly grupo: string;
  /** Unidad para escribir los valores: `°`, `/5` y `/10` van pegados; el resto con espacio («38,6 cm»). */
  readonly unidad: string;
  /** Primera toma del caso: columna «Al empezar». */
  readonly primero: ValorFechado;
  /** Última toma: columna «Última». */
  readonly ultimo: ValorFechado;
  /** Sesiones presentes del caso después de la última toma (0 = se tomó en la última sesión). */
  readonly sesionesDesdeUltima: number;
  /** Última menos primera, en la unidad de la medida: columna «Cambio». */
  readonly cambio: number;
  /** Lectura del cambio armada por el servidor; `EMPEORA` se resalta. */
  readonly lectura: { readonly estado: EstadoDeLectura; readonly texto: string };
  /** Texto de la referencia («Referencia: 9 puntos»), o `null` si la medida no tiene. */
  readonly referencia: string | null;
  /**
   * Valor numérico de la referencia (cambio importante), para dibujarla en el gráfico grande en
   * puntos a esa distancia del valor al empezar. `null`: no se dibuja.
   */
  readonly cambioImportante?: number | null;
  /** Hacia dónde mejora la medida; ubica la línea de referencia. `null`: sin sentido conocido. */
  readonly mejoraCuando?: 'SUBE' | 'BAJA' | null;
  /**
   * Meta de la medida: valor, fecha ISO límite (o `null` si la meta no tiene fecha) y cuánto falta
   * en el sentido en que mejora (0 o menos: alcanzada). `null`: sin meta.
   */
  readonly meta: {
    readonly valor: number;
    readonly fecha: string | null;
    readonly faltan: number;
  } | null;
  /**
   * Mínimo y máximo de la definición (escalas, actividades de 0 a 10). Con los dos, el eje de los
   * gráficos va de uno al otro; `null` o ausente: el eje sale de los valores.
   */
  readonly minimo?: number | null;
  readonly maximo?: number | null;
  /** Todas las tomas del caso, en orden cronológico. */
  readonly puntos: readonly PuntoDeSerie[];
  /** El dolor: escala fija 0 a 10 con el piso marcado. */
  readonly esDolor: boolean;
  /** Actividad que eligió el paciente (0 no puede, 10 como antes): agrega la aclaración del grupo. */
  readonly esActividad?: boolean;
}

/** Período del gráfico «Sesión por sesión». */
export type PeriodoDelGrafico = 'ultimas-4-semanas' | 'todo-el-caso';
