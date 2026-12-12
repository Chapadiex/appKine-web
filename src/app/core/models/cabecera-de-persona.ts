import { PersonaResponse } from '../../api/generated/model/persona-response';
import type { Miga } from '../services/migas.store';
import type { ServicioContratable } from '../services/contratacion.store';
import type { ModeloDeCabeceraDeFicha } from '../../shared/components/cabecera-de-ficha/cabecera-de-ficha-vista';
import type { Pestana } from '../../shared/components/pestanas/pestanas';
import {
  PERMISO_COBRO_REGISTER,
  PERMISO_HC_DECLARAR,
  PERMISO_HC_READ,
  PERMISO_PACIENTE_READ,
  PERMISO_PASE_READ,
} from './permisos';

/**
 * La banda de la persona y las pestanas del "hub" de la ficha (UX-01), en un solo lugar.
 *
 * <p>La usan cuatro features -person, billing, activity y clinical- que no pueden importarse
 * entre si (ADR-0004). Antes cada una tenia su copia del componente, y las copias ya diferian en
 * que pestana ofrecian siempre. La regla sube a `core/models` como pide la ADR para lo comun con
 * dominio; el dibujo es `shared/components/cabecera-de-ficha`, que no sabe que es una persona.
 *
 * <p><b>No muestra nada clinico.</b> "Historia clínica" es un enlace a la pantalla del modulo
 * clinico, que pide el motivo y audita; se ofrece a un paciente y a quien tiene `hc:read`.
 * Los permisos son UX: el backend decide igual.
 */

/** La pantalla del hub en la que esta el usuario. Esa pestana se ofrece siempre. */
export type PantallaDePersona =
  | 'ficha'
  | 'datos'
  | 'historia'
  | 'evolucion'
  | 'declarados'
  | 'documentos'
  | 'coberturas'
  | 'autorizaciones'
  | 'cuenta-corriente'
  | 'pases';

export interface DatosDeCabeceraDePersona {
  readonly personaId: string;

  /** La ficha, si la pantalla ya la cargo. La banda no pide nada propio. */
  readonly persona: PersonaResponse | null;

  readonly actual: PantallaDePersona;

  /** Nombre y documento cuando la pantalla no tiene la ficha (la historia clinica los trae). */
  readonly nombreAlternativo?: string | null;

  readonly documentoAlternativo?: string | null;

  /** Si la pantalla sabe que es paciente sin tener la ficha. */
  readonly esPaciente?: boolean | null;

  /**
   * Pasos de la ruta de navegacion entre la persona y la pantalla, cuando la pantalla cuelga de
   * una pestana: "Cuenta corriente" en Cobros registrados.
   */
  readonly masMigas?: readonly Miga[];
}

/** Las pantallas del padron: se llega con `paciente:read`, asi que en ellas se ofrece siempre. */
const PANTALLAS_DEL_PADRON: readonly PantallaDePersona[] = [
  'ficha',
  'datos',
  'documentos',
  'coberturas',
  'autorizaciones',
];

const ETIQUETAS_DE_DOCUMENTO: Readonly<Record<string, string>> = {
  DNI: 'DNI',
  LC: 'Libreta cívica',
  LE: 'Libreta de enrolamiento',
  CI: 'Cédula de identidad',
  PASAPORTE: 'Pasaporte',
  OTRO: 'Otro documento',
};

/**
 * El documento en una linea. "Sin documento" no es un dato faltante: una persona sin DNI es un
 * caso previsto, y un hueco invita a inventar un numero.
 */
export function documentoDePersona(persona: PersonaResponse): string {
  if (persona.tipoDocumento === undefined || persona.numeroDocumento === undefined) {
    return 'Sin documento';
  }
  const tipo = ETIQUETAS_DE_DOCUMENTO[persona.tipoDocumento] ?? persona.tipoDocumento;
  return `${tipo} ${persona.numeroDocumento}`;
}

/** "34 años", o `null` sin fecha de nacimiento. Cuenta con el dia de hoy del navegador. */
export function edadDePersona(persona: PersonaResponse, hoy = new Date()): string | null {
  const [anio, mes, dia] = (persona.fechaNacimiento ?? '').split('-').map(Number);
  if (!anio || !mes || !dia) {
    return null;
  }
  let edad = hoy.getFullYear() - anio;
  if (hoy.getMonth() + 1 < mes || (hoy.getMonth() + 1 === mes && hoy.getDate() < dia)) {
    edad--;
  }
  return edad === 1 ? '1 año' : `${edad} años`;
}

/** Apellido y nombre, en el orden en que se busca a alguien en un mostrador. */
export function nombreDePersona(persona: PersonaResponse): string {
  return `${persona.apellido}, ${persona.nombre}`;
}

/**
 * Arma lo que dibuja la banda. `tiene` es la consulta de permisos de la sesion; `conServicio`, si
 * el centro tiene el servicio contratado o en solo lectura (sin dato, se asume que si).
 */
export function modeloDeCabeceraDePersona(
  datos: DatosDeCabeceraDePersona,
  tiene: (permiso: string) => boolean,
  conServicio: (servicio: ServicioContratable) => boolean = () => true,
): ModeloDeCabeceraDeFicha {
  const { personaId, persona, actual } = datos;
  const rutaFicha = `/pacientes/${personaId}`;
  // Sin `paciente:read` las pantallas del padron responden "sin permiso": no se ofrecen.
  const padron = PANTALLAS_DEL_PADRON.includes(actual) || tiene(PERMISO_PACIENTE_READ);
  const paciente = datos.esPaciente ?? persona?.esPaciente === true;

  const pestanas: Pestana[] = [];
  if (padron) {
    // Resumen y Datos (05/12/2026): una pestaña por tema; el resumen sólo dice lo que hay que mirar.
    pestanas.push(
      { etiqueta: 'Resumen', ruta: rutaFicha, exacta: true },
      { etiqueta: 'Datos', ruta: `${rutaFicha}/datos` },
    );
  }
  if (paciente && (actual === 'historia' || tiene(PERMISO_HC_READ))) {
    pestanas.push({
      etiqueta: 'Historia clínica',
      ruta: `/historia-clinica/personas/${personaId}`,
      // Exacta para no quedar marcada en «Evolución»; los casos y sus planes siguen siendo suyos.
      exacta: true,
      tambien: [`/historia-clinica/personas/${personaId}/casos`],
    });
  }
  // Evolución (10/12/2026): la misma lectura clínica que la historia, con su motivo de acceso.
  if (paciente && (actual === 'evolucion' || tiene(PERMISO_HC_READ))) {
    pestanas.push({
      etiqueta: 'Evolución',
      ruta: `/historia-clinica/personas/${personaId}/evolucion`,
    });
  }
  // DP-47: quien declara (la secretaria) no lee la historia, pero carga lo que trae el paciente.
  if (paciente && (actual === 'declarados' || tiene(PERMISO_HC_DECLARAR))) {
    pestanas.push({ etiqueta: 'Datos declarados', ruta: `${rutaFicha}/datos-declarados` });
  }
  // Pestañas que agrupan pantallas hermanas (05/12/2026): Coberturas con sus órdenes y
  // autorizaciones, y Pagos con los pases. Adentro, cada pantalla es una sub-pestaña.
  // Coberturas, órdenes y autorizaciones son de KINESIOLOGIA: en un centro de solo actividades la
  // API responde 409 `feature-not-available`, así que no se ofrecen.
  const coberturas: Pestana[] =
    padron && conServicio('KINESIOLOGIA')
      ? [
          { etiqueta: 'Coberturas', ruta: `${rutaFicha}/coberturas` },
          { etiqueta: 'Órdenes y autorizaciones', ruta: `${rutaFicha}/autorizaciones` },
        ]
      : [];
  const pagos: Pestana[] = [];
  if (actual === 'cuenta-corriente' || tiene(PERMISO_COBRO_REGISTER)) {
    pagos.push(
      { etiqueta: 'Pagos y saldos', ruta: `${rutaFicha}/cuenta-corriente`, exacta: true },
      { etiqueta: 'Cobros', ruta: `${rutaFicha}/cuenta-corriente/cobros` },
    );
  }
  if (actual === 'pases' || tiene(PERMISO_PASE_READ)) {
    pagos.push({ etiqueta: 'Pases', ruta: `${rutaFicha}/pases` });
  }
  pestanas.push(...agrupar('Coberturas', coberturas), ...agrupar('Pagos', pagos));
  // Documentos va última (08/12/2026): es el archivo de todo lo que se sube en las otras.
  if (padron) {
    pestanas.push({ etiqueta: 'Documentos', ruta: `${rutaFicha}/documentos` });
  }
  const subpestanas = [coberturas, pagos].find((grupo) =>
    grupo.some((p) => p.ruta.endsWith(`/${actual}`)),
  );

  const documento = persona ? documentoDePersona(persona) : (datos.documentoAlternativo ?? null);
  const inactiva = persona?.estado === 'INACTIVO';
  return {
    titulo: persona ? nombreDePersona(persona) : datos.nombreAlternativo || 'Ficha de la persona',
    rutaTitulo: padron ? rutaFicha : null,
    // Documento y edad: el teléfono vive en la pestaña "Datos" (05/12/2026).
    datos: [documento, persona ? edadDePersona(persona) : null].filter(
      (dato): dato is string => !!dato,
    ),
    // Una sola marca (05/12/2026): "Activa" es lo normal y no se dice; la baja si.
    marcas: persona
      ? [
          inactiva
            ? { texto: 'Dada de baja', tono: 'revocada' }
            : {
                texto: persona.esPaciente ? 'Paciente' : 'Persona',
                tono: persona.esPaciente ? 'activa' : 'neutra',
              },
        ]
      : [],
    pestanas,
    subpestanas: subpestanas ?? [],
    etiquetaPestanas: 'Secciones de la persona',
  };
}

/**
 * Un grupo de pantallas como una sola pestaña: va a la primera y queda marcada en todas. Con una
 * sola pantalla, la pestaña lleva su propio nombre.
 */
function agrupar(etiqueta: string, grupo: readonly Pestana[]): Pestana[] {
  if (grupo.length <= 1) {
    return [...grupo];
  }
  return [{ etiqueta, ruta: grupo[0].ruta, tambien: grupo.slice(1).map((p) => p.ruta) }];
}

/**
 * La ruta de navegacion de la barra superior: "Padrón / Pérez, Ana / <pantalla>". En la ficha, el
 * nombre es la pantalla actual. Sin `paciente:read` fuera del padron no hay ni "Padrón" ni enlace
 * a la ficha: se ofreceria una pantalla que responde "sin permiso".
 */
export function migasDePersona(
  datos: DatosDeCabeceraDePersona,
  tiene: (permiso: string) => boolean,
): Miga[] {
  const padron = PANTALLAS_DEL_PADRON.includes(datos.actual) || tiene(PERMISO_PACIENTE_READ);
  if (!padron) {
    return [...(datos.masMigas ?? [])];
  }
  const nombre = datos.persona ? nombreDePersona(datos.persona) : datos.nombreAlternativo || null;
  const migas: Miga[] = [{ etiqueta: 'Pacientes', ruta: '/pacientes' }];
  if (nombre !== null) {
    migas.push(
      datos.actual === 'ficha'
        ? { etiqueta: nombre }
        : { etiqueta: nombre, ruta: `/pacientes/${datos.personaId}` },
    );
  }
  return [...migas, ...(datos.masMigas ?? [])];
}
