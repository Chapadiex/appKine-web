import { EvolucionDeLaPersonaCaso } from '../../../../api/generated/model/evolucion-de-la-persona-caso';

/**
 * Lo que la pestaña «Evolución» arma con lo que manda el servidor: agrupar los casos por problema y
 * escribir fechas y números. Ningún cálculo clínico vive acá: el servidor juzga el dolor, las
 * medidas y lo que pide hacer algo; la pantalla solo lo ordena y lo dibuja.
 */

/** Un problema del paciente (zona y lado): uno o más casos, el más reciente primero. */
export interface ProblemaDelPaciente {
  readonly clave: string;
  readonly nombre: string;
  readonly casos: readonly EvolucionDeLaPersonaCaso[];
  /** Algún caso del problema está en tratamiento. */
  readonly abierto: boolean;
  /** «en tratamiento» o el año del último cierre. */
  readonly detalle: string;
  /** El último cierre, o hoy si está en tratamiento (`YYYY-MM-DD`): ordena los problemas. */
  readonly ultimo: string;
}

/** La clave del chip «Historial completo». */
export const HISTORIAL = 'historial';

/** «Rodilla derecha» y «rodilla derecha» son el mismo problema. */
function claveDeProblema(caso: EvolucionDeLaPersonaCaso): string {
  const problema = caso.problema?.trim();
  return problema ? `p:${problema.toLocaleLowerCase('es')}` : `c:${caso.casoId}`;
}

/** Sin problema conocido (sesiones sin zona), cada caso se nombra por su diagnóstico. */
function nombreDeProblema(caso: EvolucionDeLaPersonaCaso): string {
  return (
    caso.problema?.trim() || caso.diagnostico?.trim() || `Caso ${caso.numeroCaso ?? ''}`.trim()
  );
}

const activo = (caso: EvolucionDeLaPersonaCaso) => caso.estado === 'ACTIVO';

/** La fecha en que el caso se cerró, o hoy si sigue abierto: para ordenar y para el período. */
export function finDelCaso(caso: EvolucionDeLaPersonaCaso, hoy: string): string {
  return caso.cerradoEn ?? hoy;
}

/**
 * Los problemas, primero los que están en tratamiento y después por el cierre más reciente
 * (maqueta 10/12/2026, punto 2).
 */
export function problemasDelPaciente(
  casos: readonly EvolucionDeLaPersonaCaso[],
  hoy: string,
): ProblemaDelPaciente[] {
  const grupos = new Map<string, EvolucionDeLaPersonaCaso[]>();
  for (const caso of casos) {
    const clave = claveDeProblema(caso);
    grupos.set(clave, [...(grupos.get(clave) ?? []), caso]);
  }
  const problemas = [...grupos.entries()].map(([clave, lista]): ProblemaDelPaciente => {
    const ordenados = [...lista].sort((a, b) =>
      (b.abiertoEn ?? '').localeCompare(a.abiertoEn ?? ''),
    );
    const abierto = ordenados.some(activo);
    const ultimo =
      ordenados
        .map((c) => finDelCaso(c, hoy))
        .sort()
        .at(-1) ?? '';
    return {
      clave,
      nombre: nombreDeProblema(ordenados[0]),
      casos: ordenados,
      abierto,
      detalle: abierto ? 'en tratamiento' : anio(ultimo),
      ultimo,
    };
  });
  problemas.sort(
    (a, b) => Number(b.abierto) - Number(a.abierto) || b.ultimo.localeCompare(a.ultimo),
  );
  return problemas;
}

/** El caso que se muestra de un problema: el que está en tratamiento, o el más reciente. */
export function casoDelProblema(problema: ProblemaDelPaciente): EvolucionDeLaPersonaCaso | null {
  return problema.casos.find(activo) ?? problema.casos[0] ?? null;
}

/** «Caso 4 · Gonalgia, recaída». */
export function tituloDelCaso(caso: {
  numeroCaso?: number;
  diagnostico?: string;
  diagnosticoPresuntivo?: string;
}): string {
  const diagnostico = caso.diagnostico ?? caso.diagnosticoPresuntivo;
  return [`Caso ${caso.numeroCaso ?? ''}`.trim(), diagnostico].filter(Boolean).join(' · ');
}

function partes(fecha: string | null | undefined): [string, string, string] | null {
  const coincide = /^(\d{4})-(\d{2})-(\d{2})/.exec(fecha ?? '');
  return coincide ? [coincide[1], coincide[2], coincide[3]] : null;
}

/** «07/12». */
export function fechaCorta(fecha: string | null | undefined): string {
  const p = partes(fecha);
  return p ? `${p[2]}/${p[1]}` : '—';
}

/** «07/12/2026». */
export function fechaLarga(fecha: string | null | undefined): string {
  const p = partes(fecha);
  return p ? `${p[2]}/${p[1]}/${p[0]}` : '—';
}

/** «2026». */
export function anio(fecha: string | null | undefined): string {
  return partes(fecha)?.[0] ?? '';
}

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

/** «Lunes 07/12». El día de la semana sale de la fecha calendario, sin zona horaria. */
export function diaYFecha(fecha: string | null | undefined): string {
  const p = partes(fecha);
  if (!p) {
    return '—';
  }
  const dia = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]))).getUTCDay();
  return `${DIAS[dia]} ${p[2]}/${p[1]}`;
}

/** Días entre dos fechas calendario (`hasta − desde`). */
export function diasEntre(desde: string, hasta: string): number {
  const a = partes(desde);
  const b = partes(hasta);
  if (!a || !b) {
    return 0;
  }
  const t = (p: [string, string, string]) => Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  return Math.round((t(b) - t(a)) / 864e5);
}

/** La fecha calendario de hoy en el navegador, `YYYY-MM-DD`. */
export function hoyIso(ahora = new Date()): string {
  const dos = (n: number) => String(n).padStart(2, '0');
  return `${ahora.getFullYear()}-${dos(ahora.getMonth() + 1)}-${dos(ahora.getDate())}`;
}

const NUMERO = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });

/** «118°», «38,6 cm», «4/5». */
export function conUnidad(valor: number | null | undefined, unidad?: string | null): string {
  if (valor === null || valor === undefined) {
    return '—';
  }
  const texto = NUMERO.format(valor);
  if (!unidad) {
    return texto;
  }
  return unidad === '°' || unidad.startsWith('/') ? `${texto}${unidad}` : `${texto} ${unidad}`;
}

/** «1 sesión», «3 sesiones». */
export function sesiones(cantidad: number | null | undefined): string {
  const n = cantidad ?? 0;
  return `${n} ${n === 1 ? 'sesión' : 'sesiones'}`;
}

/** «1 caso», «4 casos». */
export function casos(cantidad: number): string {
  return `${cantidad} ${cantidad === 1 ? 'caso' : 'casos'}`;
}
