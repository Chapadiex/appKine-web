import { formatearFecha } from '../../../../../shared/utils/instantes';
import { NivelDeIa, nombreVisibleDePlan, serviciosEnTexto } from '../../../models/contratacion';
import { ContenidoDelBloque, RenglonDelBloque } from '../resumen-de-centro.model';

/** Los datos que arman el bloque: la fila del listado, la contratación y el cambio programado. */
export interface DatosDeContratado {
  readonly planCode?: string;
  readonly planName?: string;
  readonly servicios?: readonly string[];
  readonly nivelIa: NivelDeIa;
  /** `true` si la contratación del centro está en solo lectura. */
  readonly soloLectura?: boolean;
  /** Cambio programado; `null` si no hay o si no se pudo leer (entonces no se dice nada). */
  readonly cambioProgramado?: {
    readonly planCode?: string;
    readonly planNombre?: string;
    readonly rigeDesde?: string;
  } | null;
  /** `true` si se pudo leer el cambio programado: sin lectura, la frase no va. */
  readonly ajustesLeidos: boolean;
}

/** "Kinesiología y Actividades"; `null` si no hay servicios conocidos. */
function datoDeServicios(servicios: readonly string[] | undefined): string | null {
  const texto = serviciosEnTexto(servicios);
  return texto === 'Ninguno' ? null : texto;
}

/** Sin IA no se dice nada: lo que no hay no ocupa lugar. */
const DATO_DE_IA: Readonly<Record<NivelDeIa, string | null>> = {
  integrada: 'IA integrada',
  propia: 'IA con su propia clave',
  no: null,
};

function diaYMes(valor: string): string {
  return formatearFecha(valor).slice(0, 5);
}

function datoDeCambio(d: DatosDeContratado): string | null {
  const c = d.cambioProgramado;
  if (!d.ajustesLeidos || !c) return null;
  const plan = nombreVisibleDePlan(c.planCode, c.planNombre);
  return c.rigeDesde ? `Pasa a Plan ${plan} el ${diaYMes(c.rigeDesde)}` : `Pasa a Plan ${plan}`;
}

/** Arma el bloque "Contratado" de un centro. Un dato que no se pudo leer no va. */
export function contenidoDeContratado(d: DatosDeContratado): ContenidoDelBloque {
  const textos = [datoDeServicios(d.servicios), DATO_DE_IA[d.nivelIa], datoDeCambio(d)].filter(
    (x): x is string => x !== null,
  );
  const renglones: RenglonDelBloque[] = [
    ...(d.soloLectura ? [{ texto: 'En solo lectura', aviso: true }] : []),
    ...textos.map((texto) => ({ texto })),
  ].slice(0, 3);
  return {
    titular: `Plan ${nombreVisibleDePlan(d.planCode, d.planName)}`,
    atencion: d.soloLectura === true,
    renglones,
  };
}

/** Los topes que fija el plan; `null`/ausente = sin tope. No incluye el uso real del centro. */
export interface DatosDeTopes {
  readonly maxPacientes?: number | null;
  readonly maxProfesionales?: number | null;
  readonly maxSedes?: number | null;
}

function renglonDeTope(
  n: number | null | undefined,
  singular: string,
  plural: string,
): RenglonDelBloque {
  if (n == null) {
    return {
      texto: plural.charAt(0).toUpperCase() + plural.slice(1),
      fuerte: 'sin límite',
      fuerteAlFinal: true,
    };
  }
  return { fuerte: String(n), texto: n === 1 ? singular : plural };
}

/** Arma el bloque "Topes del plan": solo lo que el plan permite, nunca lo que el centro usa. */
export function contenidoDeTopes(d: DatosDeTopes): ContenidoDelBloque {
  return {
    titular: null,
    renglones: [
      renglonDeTope(d.maxPacientes, 'paciente', 'pacientes'),
      renglonDeTope(d.maxProfesionales, 'profesional', 'profesionales'),
      renglonDeTope(d.maxSedes, 'sede', 'sedes'),
    ],
  };
}
