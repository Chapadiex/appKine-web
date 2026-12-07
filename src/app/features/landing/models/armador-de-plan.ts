/**
 * El armador de la landing: con cuántas sedes, qué servicios y si suma IA, qué plan corresponde y
 * qué incluye (`appKine-api/docs/diseno/AKINE-landing-y-ofertas.md` §2). Los precios los pone la
 * plataforma y se leen de `/public/precios` (`precios-del-armador.ts`).
 *
 * <p>Es texto de venta, no una regla del sistema: el tope de sedes lo hace cumplir el backend con
 * `plan_limit` y lo que se contrata lo carga la plataforma.
 */

export type CantidadDeSedes = 'una' | 'hasta-tres' | 'mas-de-tres';
export type ServiciosElegidos = 'kinesiologia' | 'actividades' | 'ambos';
/**
 * Nivel de IA: sin IA, con la API key del proveedor del centro (Anthropic u OpenAI compatible; el
 * consumo lo paga el centro) o integrada (la IA de AKINE).
 */
export type ConIa = 'no' | 'propia' | 'integrada';

export type CodigoDePlan = 'base' | 'crecimiento' | 'red';

export interface OpcionesDelArmador {
  readonly sedes: CantidadDeSedes;
  readonly servicios: ServiciosElegidos;
  readonly ia: ConIa;
}

export interface Plan {
  readonly codigo: CodigoDePlan;
  readonly nombre: string;
  readonly sedes: string;
  readonly profesionales: string;
  readonly pacientes: string;
  /** Los topes en grande, para la tarjeta del plan: la cifra y lo que cuenta. */
  readonly topes: readonly { readonly cifra: string; readonly que: string }[];
  readonly paraQuien: string;
}

export interface GrupoIncluido {
  readonly titulo: string;
  readonly items: readonly string[];
}

export interface Recomendacion {
  readonly plan: Plan;
  readonly incluye: readonly GrupoIncluido[];
}

export const PLANES: readonly Plan[] = [
  {
    codigo: 'base',
    nombre: 'Inicial',
    sedes: '1 sede',
    profesionales: 'Hasta 2 profesionales',
    pacientes: 'Hasta 20 pacientes',
    topes: [
      { cifra: '1', que: 'sede' },
      { cifra: '2', que: 'profesionales' },
      { cifra: '20', que: 'pacientes' },
    ],
    paraQuien: 'Un consultorio o un estudio.',
  },
  {
    codigo: 'crecimiento',
    nombre: 'Consultorio',
    sedes: 'De 1 a 3 sedes',
    profesionales: 'Hasta 6 profesionales',
    pacientes: 'Hasta 60 pacientes',
    topes: [
      { cifra: '3', que: 'sedes' },
      { cifra: '6', que: 'profesionales' },
      { cifra: '60', que: 'pacientes' },
    ],
    paraQuien: 'El centro que abre su segunda o su tercera sede.',
  },
  {
    codigo: 'red',
    nombre: 'Centro',
    sedes: 'Más de 3 sedes, a convenir',
    profesionales: 'Profesionales sin tope',
    pacientes: 'Pacientes sin tope',
    topes: [
      { cifra: '∞', que: 'sedes, a convenir' },
      { cifra: '∞', que: 'profesionales' },
      { cifra: '∞', que: 'pacientes' },
    ],
    paraQuien: 'Cadenas y franquicias. Lo armamos con vos.',
  },
];

/** Los topes de cada plan, cortos: entran en un renglón y la tarjeta del plan no cambia de alto. */
export const TOPES_EN_UNA_LINEA: Record<CodigoDePlan, string> = {
  base: '1 sede · 2 profesionales · 20 pacientes',
  crecimiento: 'Hasta 3 sedes · 6 profesionales · 60 pacientes',
  red: 'Sedes a convenir · profesionales y pacientes sin tope',
};

const PLAN_POR_SEDES: Record<CantidadDeSedes, CodigoDePlan> = {
  una: 'base',
  'hasta-tres': 'crecimiento',
  'mas-de-tres': 'red',
};

const SIEMPRE: readonly string[] = [
  'Padrón de personas, agenda y turnos',
  'Recepción del día',
  'Caja, cobros y egresos',
  'Colaboradores con permisos por sede',
  'Marca propia del centro',
  'Reportes de lo que tengas contratado',
];

const KINESIOLOGIA: readonly string[] = [
  'Historia clínica, casos y plan de tratamiento',
  'Sesiones de evaluación con examen y mediciones',
  'Coberturas, convenios, órdenes y autorizaciones',
  'Presentaciones a financiadores',
];

const ACTIVIDADES: readonly string[] = [
  'Clases, inscripciones y asistencia',
  'Pases, abonos y productos',
  'Honorarios por clase',
];

const IA_PARA_TODOS: readonly string[] = ['Asistente de datos', 'Dictado por voz'];

/** Sólo tienen sentido con Kinesiología (§2.3). */
const IA_CLINICA: readonly string[] = [
  'Analizador de evolución del caso',
  'Sugerencias con citas de tu biblioteca',
  'Biblioteca del centro',
];

export function planPorCodigo(codigo: CodigoDePlan): Plan {
  return PLANES.find((plan) => plan.codigo === codigo) ?? PLANES[0];
}

export function recomendarPlan(opciones: OpcionesDelArmador): Recomendacion {
  const plan = planPorCodigo(PLAN_POR_SEDES[opciones.sedes]);
  const conKine = opciones.servicios !== 'actividades';
  const conActividades = opciones.servicios !== 'kinesiologia';

  const incluye: GrupoIncluido[] = [{ titulo: plan.sedes, items: SIEMPRE }];
  if (conKine) {
    incluye.push({ titulo: 'Kinesiología y rehabilitación', items: KINESIOLOGIA });
  }
  if (conActividades) {
    incluye.push({ titulo: 'Actividades', items: ACTIVIDADES });
  }
  if (opciones.ia !== 'no') {
    const funciones = conKine ? [...IA_PARA_TODOS, ...IA_CLINICA] : IA_PARA_TODOS;
    incluye.push(
      opciones.ia === 'propia'
        ? { titulo: 'IA con tu key', items: ['Con la API key de tu proveedor', ...funciones] }
        : { titulo: 'Adicional de IA', items: funciones },
    );
  }

  return { plan, incluye };
}
