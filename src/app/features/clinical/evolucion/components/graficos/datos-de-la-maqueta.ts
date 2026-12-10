import {
  EventoDelPlan,
  Hueco,
  MedidaDeLaTabla,
  PuntoDeSerie,
  RefiereElPaciente,
  SesionDelGrafico,
  TratamientoDelGrafico,
} from './modelos-de-graficos';

/**
 * Los dos pacientes de la maqueta aprobada (10/12/2026), con los mismos números que dibuja ella:
 * Marta (caso 4, 13 sesiones, un hueco de 3 semanas y dos versiones del plan) y Lucas (3 sesiones,
 * recién empieza). Los usan los tests y las capturas de los gráficos; no los usa la aplicación.
 */
export interface CasoDeLaMaqueta {
  readonly sesiones: readonly SesionDelGrafico[];
  readonly tratamientos: readonly TratamientoDelGrafico[];
  readonly huecos: readonly Hueco[];
  readonly eventosDelPlan: readonly EventoDelPlan[];
  readonly medidas: readonly MedidaDeLaTabla[];
  readonly primeraSesion: string;
  readonly ultimaSesion: string;
}

const DETALLE_DOLOR = '0 a 10 · mejora cuando baja';

function refiere(dolor: readonly number[], i: number): RefiereElPaciente | null {
  if (i === 0) {
    return null;
  }
  return dolor[i] < dolor[i - 1] ? 'MEJOR' : dolor[i] > dolor[i - 1] ? 'PEOR' : 'IGUAL';
}

function armarSesiones(
  fechas: readonly string[],
  dolor: readonly number[],
  practicas: (fecha: string) => string[],
): SesionDelGrafico[] {
  return fechas.map((fecha, i) => ({
    sesionId: `s${i + 1}`,
    fecha,
    numero: i + 1,
    dolor: dolor[i],
    refiere: refiere(dolor, i),
    practicas: practicas(fecha),
  }));
}

function entre(fecha: string, desde: string, hasta: string): boolean {
  return fecha >= desde && fecha <= hasta;
}

interface Medida {
  readonly clave: string;
  readonly nombre: string;
  readonly detalle: string;
  readonly grupo: string;
  readonly unidad: string;
  readonly mejoraCuando: 'SUBE' | 'BAJA';
  readonly tomas: readonly (readonly [string, number])[];
  readonly lectura: MedidaDeLaTabla['lectura'];
  readonly referencia?: string;
  readonly cambioImportante?: number;
  readonly meta?: { valor: number; fecha: string };
  readonly esDolor?: boolean;
  readonly esActividad?: boolean;
}

function medida(m: Medida, fechasDelCaso: readonly string[]): MedidaDeLaTabla {
  const puntos: PuntoDeSerie[] = m.tomas.map(([x, y]) => ({ x, y }));
  const primero = { valor: m.tomas[0][1], fecha: m.tomas[0][0] };
  const ultimo = { valor: m.tomas[m.tomas.length - 1][1], fecha: m.tomas[m.tomas.length - 1][0] };
  return {
    clave: m.clave,
    nombre: m.nombre,
    detalle: m.detalle,
    grupo: m.grupo,
    unidad: m.unidad,
    primero,
    ultimo,
    sesionesDesdeUltima: fechasDelCaso.filter((f) => f > ultimo.fecha).length,
    cambio: Math.round((ultimo.valor - primero.valor) * 10) / 10,
    lectura: m.lectura,
    referencia: m.referencia ?? null,
    cambioImportante: m.cambioImportante ?? null,
    mejoraCuando: m.mejoraCuando,
    meta: m.meta
      ? {
          valor: m.meta.valor,
          fecha: m.meta.fecha,
          faltan: Math.round((m.meta.valor - ultimo.valor) * 10) / 10,
        }
      : null,
    puntos,
    esDolor: m.esDolor ?? false,
    esActividad: m.esActividad ?? false,
  };
}

const FECHAS_MARTA = [
  '2026-10-05',
  '2026-10-08',
  '2026-10-12',
  '2026-10-15',
  '2026-10-19',
  '2026-10-22',
  '2026-10-26',
  '2026-10-29',
  '2026-11-02',
  '2026-11-26',
  '2026-11-30',
  '2026-12-03',
  '2026-12-07',
];
const DOLOR_MARTA = [7, 6, 6, 6, 6, 5, 5, 4, 4, 5, 5, 3, 3];

/** Marta Gómez, caso 4 (rodilla derecha, recaída). */
export function marta(): CasoDeLaMaqueta {
  const f = FECHAS_MARTA;
  const sesiones = armarSesiones(f, DOLOR_MARTA, (fecha) =>
    [
      'ejercicios',
      entre(fecha, '2026-10-05', '2026-10-15') ? 'crioterapia' : null,
      entre(fecha, '2026-10-05', '2026-10-22') ? 'tens' : null,
      fecha >= '2026-10-26' ? 'magneto' : null,
    ].filter((p): p is string => p !== null),
  );
  const total = (id: string) => sesiones.filter((s) => s.practicas.includes(id)).length;
  return {
    sesiones,
    tratamientos: [
      { id: 'ejercicios', nombre: 'Ejercicios terapéuticos', total: total('ejercicios') },
      { id: 'crioterapia', nombre: 'Crioterapia', total: total('crioterapia') },
      { id: 'tens', nombre: 'TENS', total: total('tens') },
      { id: 'magneto', nombre: 'Magnetoterapia', total: total('magneto') },
    ],
    huecos: [{ desde: '2026-11-03', hasta: '2026-11-23', texto: 'Sin sesiones: 3 semanas' }],
    eventosDelPlan: [
      { fecha: '2026-10-05', texto: 'Plan v1: 2 por semana, 8 semanas' },
      { fecha: '2026-10-26', texto: 'Plan v2: se suma magnetoterapia' },
    ],
    medidas: [
      medida(
        {
          clave: 'lefs',
          nombre: 'LEFS',
          detalle: 'Cuestionario · puntos · mejora cuando sube',
          grupo: 'Función',
          unidad: 'puntos',
          mejoraCuando: 'SUBE',
          tomas: [
            ['2026-10-05', 38],
            ['2026-10-22', 49],
            ['2026-11-30', 52],
          ],
          lectura: { estado: 'MEJORA_IMPORTANTE', texto: 'Mejora importante' },
          referencia: 'Referencia: 9 puntos',
          cambioImportante: 9,
        },
        f,
      ),
      medida(
        {
          clave: 'escaleras',
          nombre: 'Subir escaleras',
          detalle: '0 a 10 · mejora cuando sube',
          grupo: 'Función',
          unidad: '/10',
          mejoraCuando: 'SUBE',
          tomas: [
            ['2026-10-05', 3],
            ['2026-10-26', 5],
            ['2026-12-07', 6],
          ],
          lectura: { estado: 'MEJORA', texto: 'Mejora' },
          esActividad: true,
        },
        f,
      ),
      medida(
        {
          clave: 'caminar',
          nombre: 'Caminar 30 minutos',
          detalle: '0 a 10 · mejora cuando sube',
          grupo: 'Función',
          unidad: '/10',
          mejoraCuando: 'SUBE',
          tomas: [
            ['2026-10-05', 2],
            ['2026-10-26', 6],
            ['2026-12-07', 7],
          ],
          lectura: { estado: 'MEJORA', texto: 'Mejora' },
          esActividad: true,
        },
        f,
      ),
      medida(
        {
          clave: 'dolor',
          nombre: 'Dolor (EVA)',
          detalle: DETALLE_DOLOR,
          grupo: 'Dolor',
          unidad: 'puntos',
          mejoraCuando: 'BAJA',
          tomas: f.map((x, i) => [x, DOLOR_MARTA[i]] as const),
          lectura: { estado: 'MEJORA_IMPORTANTE', texto: 'Mejora importante' },
          referencia: 'Referencia: 2 puntos y 30 %, con promedios',
          esDolor: true,
        },
        f,
      ),
      medida(
        {
          clave: 'flexion',
          nombre: 'Flexión de rodilla',
          detalle: '° · mejora cuando sube',
          grupo: 'Movilidad, fuerza y edema',
          unidad: '°',
          mejoraCuando: 'SUBE',
          tomas: [
            ['2026-10-05', 95],
            ['2026-10-15', 102],
            ['2026-10-26', 109],
            ['2026-11-26', 116],
            ['2026-12-07', 118],
          ],
          lectura: { estado: 'MEJORA', texto: 'Mejora' },
          meta: { valor: 125, fecha: '2026-12-30' },
        },
        f,
      ),
      medida(
        {
          clave: 'perimetro',
          nombre: 'Perímetro de rodilla',
          detalle: 'cm · mejora cuando baja',
          grupo: 'Movilidad, fuerza y edema',
          unidad: 'cm',
          mejoraCuando: 'BAJA',
          tomas: [
            ['2026-10-05', 41.5],
            ['2026-10-15', 40.7],
            ['2026-10-26', 39.7],
            ['2026-11-26', 38.8],
            ['2026-12-07', 38.6],
          ],
          lectura: { estado: 'MEJORA', texto: 'Mejora' },
        },
        f,
      ),
      medida(
        {
          clave: 'cuadriceps',
          nombre: 'Fuerza de cuádriceps',
          detalle: 'Escala de 0 a 5 · mejora cuando sube',
          grupo: 'Movilidad, fuerza y edema',
          unidad: '/5',
          mejoraCuando: 'SUBE',
          tomas: [
            ['2026-10-05', 3],
            ['2026-10-19', 3],
            ['2026-11-02', 4],
            ['2026-12-03', 4],
          ],
          lectura: { estado: 'MEJORA', texto: 'Mejora' },
        },
        f,
      ),
    ],
    primeraSesion: f[0],
    ultimaSesion: f[f.length - 1],
  };
}

const FECHAS_LUCAS = ['2026-12-01', '2026-12-04', '2026-12-09'];
const DOLOR_LUCAS = [6, 5, 5];

/** Lucas Ferreyra, caso 1 (esguince de tobillo izquierdo), recién empieza. */
export function lucas(): CasoDeLaMaqueta {
  const f = FECHAS_LUCAS;
  const sesiones = armarSesiones(f, DOLOR_LUCAS, (fecha) =>
    ['propioceptivos', 'crioterapia', fecha <= '2026-12-04' ? 'vendaje' : null].filter(
      (p): p is string => p !== null,
    ),
  );
  return {
    sesiones,
    tratamientos: [
      { id: 'propioceptivos', nombre: 'Ejercicios propioceptivos', total: 3 },
      { id: 'crioterapia', nombre: 'Crioterapia', total: 3 },
      { id: 'vendaje', nombre: 'Vendaje funcional', total: 2 },
    ],
    huecos: [],
    eventosDelPlan: [{ fecha: '2026-12-01', texto: 'Plan v1: 3 por semana, 4 semanas' }],
    medidas: [
      medida(
        {
          clave: 'correr',
          nombre: 'Correr',
          detalle: '0 a 10 · mejora cuando sube',
          grupo: 'Función',
          unidad: '/10',
          mejoraCuando: 'SUBE',
          tomas: [
            ['2026-12-01', 0],
            ['2026-12-09', 2],
          ],
          lectura: { estado: 'MEJORA', texto: 'Mejora' },
          esActividad: true,
        },
        f,
      ),
      medida(
        {
          clave: 'dolor',
          nombre: 'Dolor (EVA)',
          detalle: DETALLE_DOLOR,
          grupo: 'Dolor',
          unidad: 'puntos',
          mejoraCuando: 'BAJA',
          tomas: f.map((x, i) => [x, DOLOR_LUCAS[i]] as const),
          lectura: { estado: 'POCOS_DATOS', texto: 'Pocos datos todavía (3 sesiones)' },
          referencia: 'Referencia: 2 puntos y 30 %, con promedios',
          esDolor: true,
        },
        f,
      ),
      medida(
        {
          clave: 'dorsiflexion',
          nombre: 'Dorsiflexión de tobillo',
          detalle: '° · mejora cuando sube',
          grupo: 'Movilidad, fuerza y edema',
          unidad: '°',
          mejoraCuando: 'SUBE',
          tomas: [
            ['2026-12-01', 8],
            ['2026-12-09', 14],
          ],
          lectura: { estado: 'MEJORA', texto: 'Mejora' },
          meta: { valor: 20, fecha: '2026-12-29' },
        },
        f,
      ),
      medida(
        {
          clave: 'perimetro',
          nombre: 'Perímetro de tobillo',
          detalle: 'cm · mejora cuando baja',
          grupo: 'Movilidad, fuerza y edema',
          unidad: 'cm',
          mejoraCuando: 'BAJA',
          tomas: [
            ['2026-12-01', 54],
            ['2026-12-09', 52.5],
          ],
          lectura: { estado: 'MEJORA', texto: 'Mejora' },
        },
        f,
      ),
    ],
    primeraSesion: f[0],
    ultimaSesion: f[f.length - 1],
  };
}
