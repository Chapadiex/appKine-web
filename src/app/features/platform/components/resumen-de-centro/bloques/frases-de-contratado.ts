import { formatearFecha } from '../../../../../shared/utils/instantes';
import { NivelDeIa, nombreVisibleDePlan, serviciosEnTexto } from '../../../models/contratacion';
import { ContenidoDelBloque } from '../resumen-de-centro.model';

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

/** "Kinesiología + Actividades"; `null` si no hay servicios conocidos. */
function datoDeServicios(servicios: readonly string[] | undefined): string | null {
  const texto = serviciosEnTexto(servicios);
  return texto === 'Ninguno' ? null : texto.split(' y ').join(' + ');
}

/** Sin IA no se dice nada: lo que no hay no ocupa lugar. */
const DATO_DE_IA: Readonly<Record<NivelDeIa, string | null>> = {
  integrada: 'IA',
  propia: 'IA con su clave',
  no: null,
};

function diaYMes(valor: string): string {
  return formatearFecha(valor).slice(0, 5);
}

function datoDeCambio(d: DatosDeContratado): string | null {
  const c = d.cambioProgramado;
  if (!d.ajustesLeidos || !c) return null;
  const plan = nombreVisibleDePlan(c.planCode, c.planNombre);
  return c.rigeDesde ? `pasa a Plan ${plan} el ${diaYMes(c.rigeDesde)}` : `pasa a Plan ${plan}`;
}

/** Arma el bloque "Contratado" de un centro. Un dato que no se pudo leer no va. */
export function contenidoDeContratado(d: DatosDeContratado): ContenidoDelBloque {
  const servicios = [datoDeServicios(d.servicios), DATO_DE_IA[d.nivelIa]]
    .filter((x): x is string => x !== null)
    .join(' · ');
  const renglones = [d.soloLectura ? 'en solo lectura' : null, servicios || null, datoDeCambio(d)]
    .filter((x): x is string => x !== null)
    .slice(0, 2);
  return {
    estado: {
      tono: d.soloLectura ? 'alerta' : 'neutro',
      texto: `Plan ${nombreVisibleDePlan(d.planCode, d.planName)}`,
    },
    renglones,
  };
}

/** Los topes que fija el plan; `null`/ausente = sin tope. No incluye el uso real del centro. */
export interface DatosDeTopes {
  readonly maxPacientes?: number | null;
  readonly maxProfesionales?: number | null;
  readonly maxSedes?: number | null;
}

function cantidad(n: number, singular: string, plural: string): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

/** Arma el bloque "Topes del plan": solo lo que el plan permite, nunca lo que el centro usa. */
export function contenidoDeTopes(d: DatosDeTopes): ContenidoDelBloque {
  const { maxPacientes: p, maxProfesionales: pr, maxSedes: s } = d;
  const sinTopes = p == null && pr == null && s == null;
  if (sinTopes) {
    return {
      estado: { tono: 'ok', texto: 'Sin topes' },
      renglones: ['sin límite de pacientes', 'ni de profesionales'],
    };
  }
  const personas =
    p == null && pr == null
      ? 'pacientes y profesionales sin tope'
      : [
          p == null ? 'pacientes sin tope' : cantidad(p, 'paciente', 'pacientes'),
          pr == null ? 'profesionales sin tope' : cantidad(pr, 'profesional', 'profesionales'),
        ].join(' · ');
  return {
    estado: { tono: 'neutro', texto: 'Con topes' },
    renglones: [personas, s == null ? 'sedes sin tope' : cantidad(s, 'sede', 'sedes')],
  };
}
