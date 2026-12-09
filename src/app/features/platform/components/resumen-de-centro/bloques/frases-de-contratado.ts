import { formatearFecha } from '../../../../../shared/utils/instantes';
import { NivelDeIa, nombreVisibleDePlan, serviciosEnTexto } from '../../../models/contratacion';
import { ContenidoDelBloque, FraseDelResumen } from '../resumen-de-centro.model';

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

function fraseDeServicios(servicios: readonly string[] | undefined): FraseDelResumen | null {
  const texto = serviciosEnTexto(servicios);
  return texto === 'Ninguno' ? null : { texto: `Servicios: ${texto}.` };
}

const FRASE_DE_IA: Readonly<Record<NivelDeIa, string>> = {
  integrada: 'Con IA integrada.',
  propia: 'Usa IA con su propia clave.',
  no: 'Sin IA.',
};

function fraseDeIa(d: DatosDeContratado): FraseDelResumen {
  return { texto: FRASE_DE_IA[d.nivelIa] };
}

function diaYMes(valor: string): string {
  return formatearFecha(valor).slice(0, 5);
}

function fraseDeCambio(d: DatosDeContratado): FraseDelResumen | null {
  if (!d.ajustesLeidos) return null;
  const c = d.cambioProgramado;
  if (!c) return { texto: 'Sin cambios programados.' };
  const plan = nombreVisibleDePlan(c.planCode, c.planNombre);
  const cuando = c.rigeDesde ? diaYMes(c.rigeDesde) : '';
  return { texto: cuando ? `Pasa a Plan ${plan} el ${cuando}.` : `Pasa a Plan ${plan}.` };
}

/** Arma el bloque "Contratado" de un centro. Sin datos de un frase, la frase no va. */
export function contenidoDeContratado(d: DatosDeContratado): ContenidoDelBloque {
  const frases = [fraseDeServicios(d.servicios), fraseDeIa(d), fraseDeCambio(d)].filter(
    (f): f is FraseDelResumen => f !== null,
  );
  return {
    estado: d.soloLectura ? { texto: 'Solo lectura', tono: 'suspendida' } : null,
    titular: `Plan ${nombreVisibleDePlan(d.planCode, d.planName)}`,
    // Ni la fila ni la contratación traen desde cuándo rige el plan (`periodoDesde` es el del
    // cobro), así que no hay bajada.
    bajada: null,
    frases,
  };
}
