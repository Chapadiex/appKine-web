import { PlanResponse } from '../../../api/generated/model/plan-response';
import { SolicitudDePruebaResponse } from '../../../api/generated/model/solicitud-de-prueba-response';

/**
 * Vocabulario de la contratacion de un centro (landing y prueba gratis, 18/11/2026): plan, servicios
 * y adicional de IA. Lo comparten la bandeja de pedidos, el alta de un centro y la suscripcion.
 *
 * <p>Los valores salen de los enums del cliente generado; aca solo viven los rotulos y las reglas de
 * presentacion (que plan sugerir para un pedido, cuantos dias le quedan a una prueba).
 */
export type Servicio = 'KINESIOLOGIA' | 'ACTIVIDADES';
export type Sedes = NonNullable<SolicitudDePruebaResponse['sedes']>;

export const SERVICIOS: readonly { readonly valor: Servicio; readonly etiqueta: string }[] = [
  { valor: 'KINESIOLOGIA', etiqueta: 'Kinesiología y rehabilitación' },
  { valor: 'ACTIVIDADES', etiqueta: 'Actividades' },
];

const ETIQUETA_CORTA: Readonly<Record<Servicio, string>> = {
  KINESIOLOGIA: 'Kinesiología',
  ACTIVIDADES: 'Actividades',
};

/** "Kinesiología y Actividades", "Actividades" o "Ninguno". */
export function serviciosEnTexto(servicios: readonly string[] | undefined): string {
  const nombres = (servicios ?? [])
    .filter((s): s is Servicio => s in ETIQUETA_CORTA)
    .map((s) => ETIQUETA_CORTA[s]);
  return nombres.length === 0 ? 'Ninguno' : nombres.join(' y ');
}

/** Los servicios que pidio un pedido de prueba, como lista. */
export function serviciosDelPedido(pedido: SolicitudDePruebaResponse): Servicio[] {
  return [
    ...(pedido.kinesiologia ? (['KINESIOLOGIA'] as const) : []),
    ...(pedido.actividades ? (['ACTIVIDADES'] as const) : []),
  ];
}

const ETIQUETA_DE_SEDES: Readonly<Record<Sedes, string>> = {
  UNA: 'Una',
  HASTA_TRES: 'Hasta tres',
  MAS_DE_TRES: 'Más de tres',
};

export function etiquetaDeSedes(sedes: Sedes | undefined): string {
  return sedes ? ETIQUETA_DE_SEDES[sedes] : 'Sin dato';
}

/** El plan que corresponde a las sedes que declaro el pedido (diseño §2.1). */
export const PLAN_SUGERIDO: Readonly<Record<Sedes, string>> = {
  UNA: 'BASE',
  HASTA_TRES: 'CRECIMIENTO',
  MAS_DE_TRES: 'RED',
};

/** Solo los planes que el catalogo marca como ofrecidos. */
export function planesOfrecidos(planes: readonly PlanResponse[]): PlanResponse[] {
  return planes.filter((plan) => plan.ofrecido === true);
}

/** "Hasta 1 sede", "Hasta 3 sedes" o "Sin tope de sedes". */
export function topeDeSedes(plan: PlanResponse | undefined): string {
  const limite = plan?.limits?.find((l) => l.code === 'MAX_CONSULTORIOS');
  return rotuloDeTope(limite === undefined || limite.unlimited ? null : (limite.value ?? null));
}

export function rotuloDeTope(maxSedes: number | null | undefined): string {
  if (maxSedes === null || maxSedes === undefined) return 'Sin tope de sedes';
  return maxSedes === 1 ? 'Hasta 1 sede' : `Hasta ${maxSedes} sedes`;
}

/** "Hasta 2 profesionales", "Hasta 6 profesionales" o "Sin tope de profesionales". */
export function topeDeProfesionales(plan: PlanResponse | undefined): string {
  const limite = plan?.limits?.find((l) => l.code === 'MAX_PROFESIONALES');
  return rotuloDeProfesionales(
    limite === undefined || limite.unlimited ? null : (limite.value ?? null),
  );
}

export function rotuloDeProfesionales(maxProfesionales: number | null | undefined): string {
  if (maxProfesionales === null || maxProfesionales === undefined) {
    return 'Sin tope de profesionales';
  }
  return maxProfesionales === 1 ? 'Hasta 1 profesional' : `Hasta ${maxProfesionales} profesionales`;
}

/** "Hasta 20 pacientes", "Hasta 60 pacientes" o "Pacientes sin tope" (28/11/2026). */
export function topeDePacientes(plan: PlanResponse | undefined): string {
  const limite = plan?.limits?.find((l) => l.code === 'MAX_PACIENTES');
  return rotuloDePacientes(
    limite === undefined || limite.unlimited ? null : (limite.value ?? null),
  );
}

export function rotuloDePacientes(maxPacientes: number | null | undefined): string {
  if (maxPacientes === null || maxPacientes === undefined) return 'Pacientes sin tope';
  return maxPacientes === 1 ? 'Hasta 1 paciente' : `Hasta ${maxPacientes} pacientes`;
}

/**
 * Sedes, profesionales y pacientes del plan en una línea:
 * "Hasta 1 sede · Hasta 2 profesionales · Hasta 20 pacientes".
 */
export function topesDelPlan(plan: PlanResponse | undefined): string {
  return `${topeDeSedes(plan)} · ${topeDeProfesionales(plan)} · ${topeDePacientes(plan)}`;
}

const UN_DIA = 24 * 60 * 60 * 1000;

/** Dias que le quedan a una prueba, redondeando para arriba; 0 o menos = vencida. */
export function diasRestantes(pruebaHasta: string | undefined, ahora = Date.now()): number | null {
  if (!pruebaHasta) return null;
  const fin = Date.parse(pruebaHasta);
  return Number.isNaN(fin) ? null : Math.ceil((fin - ahora) / UN_DIA);
}

/** Marca de estado (color + texto + icono, norma §3) de una suscripcion. */
export interface MarcaDeEstado {
  readonly clase: string;
  readonly texto: string;
}

/**
 * El rotulo de una suscripcion. Una prueba vencida sigue guardada como `PRUEBA` pero el centro
 * opera en solo lectura: se rotula aparte para que no parezca vigente.
 */
export function marcaDeSuscripcion(estado: string | undefined, vencida = false): MarcaDeEstado {
  switch (estado) {
    case 'PRUEBA':
      return vencida
        ? { clase: 'marca-estado--suspendida', texto: 'Prueba vencida' }
        : { clase: 'marca-estado--info', texto: 'En prueba' };
    case 'ACTIVA':
      return { clase: 'marca-estado--activa', texto: 'Activa' };
    case 'SUSPENDIDA':
      return { clase: 'marca-estado--suspendida', texto: 'Suspendida' };
    case 'CANCELADA':
      return { clase: 'marca-estado--revocada', texto: 'Cancelada' };
    default:
      return { clase: 'marca-estado--neutra', texto: estado ?? 'Sin dato' };
  }
}

/** Marca del estado de un pedido de prueba. */
export function marcaDePedido(estado: SolicitudDePruebaResponse['estado']): MarcaDeEstado {
  switch (estado) {
    case 'PENDIENTE':
      return { clase: 'marca-estado--info', texto: 'Pendiente' };
    case 'APROBADA':
      return { clase: 'marca-estado--activa', texto: 'Aprobado' };
    case 'DESCARTADA':
      return { clase: 'marca-estado--revocada', texto: 'Descartado' };
    default:
      return { clase: 'marca-estado--neutra', texto: 'Sin dato' };
  }
}

/** Si la lista de adicionales trae la IA, integrada o con la key del centro. */
export function tieneIa(adicionales: readonly string[] | undefined): boolean {
  return nivelDeIa(adicionales) !== 'no';
}

/** Los tres niveles de IA que se venden (06/12/2026): sin IA, con la key del centro o la de AKINE. */
export type NivelDeIa = 'no' | 'propia' | 'integrada';

export function nivelDeIa(adicionales: readonly string[] | undefined): NivelDeIa {
  const lista = adicionales ?? [];
  if (lista.includes('IA_PROPIA')) return 'propia';
  return lista.includes('IA') ? 'integrada' : 'no';
}

/** Los adicionales que corresponden a un nivel; son excluyentes. */
export function adicionalesDeNivel(nivel: NivelDeIa): ('IA' | 'IA_PROPIA')[] {
  if (nivel === 'propia') return ['IA_PROPIA'];
  return nivel === 'integrada' ? ['IA'] : [];
}

/** El nivel en palabras, para resúmenes: "sin IA", "con IA (su key)", "con IA". */
export const TEXTO_NIVEL_DE_IA: Readonly<Record<NivelDeIa, string>> = {
  no: 'sin IA',
  propia: 'con IA (su key)',
  integrada: 'con IA',
};

/** El nivel que pidió quien completó el pedido de prueba; un pedido viejo solo trae interesaIa. */
export function nivelDeIaDelPedido(pedido: { nivelIa?: string; interesaIa?: boolean }): NivelDeIa {
  if (pedido.nivelIa === 'PROPIA') return 'propia';
  if (pedido.nivelIa === 'INTEGRADA') return 'integrada';
  if (pedido.nivelIa === 'NINGUNA') return 'no';
  return pedido.interesaIa === true ? 'integrada' : 'no';
}

/** Los niveles en orden, con la etiqueta de su opción en los formularios de la consola. */
export const NIVELES_DE_IA: readonly { valor: NivelDeIa; etiqueta: string }[] = [
  { valor: 'no', etiqueta: 'Sin IA' },
  { valor: 'propia', etiqueta: 'IA con su key' },
  { valor: 'integrada', etiqueta: 'IA integrada' },
];

/** Insignia de un plan en un listado: sigla, nombre y la clase de color (texto + color, nunca solo color). */
export interface MarcaDePlan {
  readonly sigla: string;
  readonly texto: string;
  readonly clase: string;
}

/**
 * Los tres escalones que se venden, con la sigla que se muestra en los listados (19/11/2026):
 * IN = Inicial, CO = Consultorio, CE = Centro.
 */
const ESCALON_DE_PLAN: Readonly<Record<string, Omit<MarcaDePlan, 'texto'> & { nombre: string }>> = {
  BASE: { sigla: 'IN', clase: 'marca-plan--base', nombre: 'Inicial' },
  CRECIMIENTO: { sigla: 'CO', clase: 'marca-plan--crecimiento', nombre: 'Consultorio' },
  RED: { sigla: 'CE', clase: 'marca-plan--red', nombre: 'Centro' },
  // Transicion: una base que todavia no corrio la migracion que borra los planes viejos los sigue
  // devolviendo. Se muestran como el plan al que pasan; borrar estas dos lineas despues.
  BASICO: { sigla: 'IN', clase: 'marca-plan--base', nombre: 'Inicial' },
  PROFESIONAL: { sigla: 'CE', clase: 'marca-plan--red', nombre: 'Centro' },
};

/** La leyenda de las siglas, en el orden de los escalones, para la ayuda del listado. */
export const SIGLAS_DE_PLAN: readonly Pick<MarcaDePlan, 'sigla' | 'texto'>[] = [
  { sigla: 'IN', texto: 'Inicial' },
  { sigla: 'CO', texto: 'Consultorio' },
  { sigla: 'CE', texto: 'Centro' },
];

/**
 * Un escalón conocido lleva su sigla y su nombre fijo, para que la sigla signifique siempre lo
 * mismo. Un plan desconocido va sin sigla, en neutro y con el nombre que manda el servidor.
 */
export function marcaDePlan(code: string | undefined, name?: string): MarcaDePlan {
  const escalon = code === undefined ? undefined : ESCALON_DE_PLAN[code];
  return escalon
    ? { sigla: escalon.sigla, texto: escalon.nombre, clase: escalon.clase }
    : { sigla: '', texto: name?.trim() || code || 'Sin plan', clase: 'marca-plan--otro' };
}

/** El nombre que se muestra de un plan: el fijo del escalon, o el del servidor si no se conoce. */
export function nombreVisibleDePlan(code: string | undefined, name?: string): string {
  return marcaDePlan(code, name).texto;
}

/**
 * Transicion, junto con los alias de arriba: el plan vigente al que equivale uno viejo. El panel lo
 * preselecciona, asi el centro se edita sin elegir plan a mano y al guardar queda en el vigente.
 */
const PLAN_EQUIVALENTE: Readonly<Record<string, string>> = { BASICO: 'BASE', PROFESIONAL: 'RED' };

export function planEquivalente(code: string | undefined): string {
  return code === undefined ? '' : (PLAN_EQUIVALENTE[code] ?? code);
}

/** Un servicio contratado como insignia del listado: icono y nombre corto (va en el globo). */
export interface MarcaDeServicio {
  readonly valor: Servicio;
  readonly icono: 'pacientes' | 'actividades';
  readonly texto: string;
}

const MARCAS_DE_SERVICIO: readonly MarcaDeServicio[] = [
  { valor: 'KINESIOLOGIA', icono: 'pacientes', texto: ETIQUETA_CORTA.KINESIOLOGIA },
  { valor: 'ACTIVIDADES', icono: 'actividades', texto: ETIQUETA_CORTA.ACTIVIDADES },
];

/** Qué incluye cada servicio y la IA: el texto de los globos de la consola (01/12/2026). */
export const DETALLE_DE_SERVICIO: Readonly<Record<string, string>> = {
  KINESIOLOGIA:
    'Kinesiología y rehabilitación: historia clínica, casos, sesiones, coberturas, convenios y presentaciones a obras sociales.',
  ACTIVIDADES: 'Actividades: clases, inscripciones, asistencia, pases y abonos.',
  IA: 'IA integrada: asistente de datos, dictado por voz, análisis de la evolución y biblioteca, con la IA de AKINE.',
  IA_PROPIA:
    'IA con su key: las mismas funciones de IA usando la cuenta del centro en su proveedor (Anthropic o compatible con OpenAI).',
};

/** Los servicios contratados, siempre en el mismo orden: Kinesiologia y despues Actividades. */
export function marcasDeServicios(servicios: readonly string[] | undefined): MarcaDeServicio[] {
  return MARCAS_DE_SERVICIO.filter((marca) => (servicios ?? []).includes(marca.valor));
}

/**
 * Rotulo de la situacion de cobro de un centro (cobro mensual, contrato 0.191.0). La calcula el
 * servidor al leer; la consola solo la rotula.
 */
export function marcaDeCobro(situacion: string | undefined): MarcaDeEstado {
  switch (situacion) {
    case 'AL_DIA':
      return { clase: 'marca-estado--activa', texto: 'Al día' };
    case 'POR_VENCER':
      return { clase: 'marca-estado--info', texto: 'Por vencer' };
    case 'EN_GRACIA':
      return { clase: 'marca-estado--suspendida', texto: 'Vencida, en gracia' };
    case 'SOLO_LECTURA':
      return { clase: 'marca-estado--suspendida', texto: 'Solo lectura por falta de pago' };
    case 'SIN_ACCESO':
      return { clase: 'marca-estado--revocada', texto: 'Sin acceso por falta de pago' };
    default:
      return { clase: 'marca-estado--neutra', texto: 'Sin control de cobro' };
  }
}
