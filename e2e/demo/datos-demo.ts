/**
 * Datos sintéticos del Centro Demo. Ninguno es de una persona real: nombres y apellidos comunes
 * combinados al azar, documentos y teléfonos generados.
 */

/** Generador determinístico (mulberry32): la misma semilla da el mismo centro. */
export function azar(semilla: number): () => number {
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const NOMBRES = [
  'Lucía',
  'Martín',
  'Sofía',
  'Joaquín',
  'Valentina',
  'Mateo',
  'Camila',
  'Santiago',
  'Julieta',
  'Benjamín',
  'Agustina',
  'Tomás',
  'Florencia',
  'Facundo',
  'Micaela',
  'Nicolás',
  'Carolina',
  'Gonzalo',
  'Paula',
  'Diego',
  'Rocío',
  'Marcelo',
  'Graciela',
  'Héctor',
  'Silvia',
  'Ricardo',
  'Mónica',
  'Jorge',
  'Patricia',
  'Alberto',
  'Natalia',
  'Emiliano',
  'Lorena',
  'Federico',
  'Ana',
  'Hugo',
  'Verónica',
  'Ramiro',
  'Elena',
  'Pablo',
];

export const APELLIDOS = [
  'González',
  'Rodríguez',
  'Fernández',
  'López',
  'Martínez',
  'Pérez',
  'Gómez',
  'Sánchez',
  'Romero',
  'Díaz',
  'Álvarez',
  'Torres',
  'Ruiz',
  'Ramírez',
  'Flores',
  'Acosta',
  'Benítez',
  'Medina',
  'Herrera',
  'Suárez',
  'Aguirre',
  'Giménez',
  'Molina',
  'Castro',
  'Ortiz',
  'Silva',
  'Rojas',
  'Paz',
  'Vera',
  'Ríos',
  'Ledesma',
  'Quiroga',
  'Peralta',
  'Godoy',
  'Bustos',
  'Funes',
  'Cabrera',
  'Ferreyra',
  'Moyano',
  'Luna',
];

/** Diagnóstico de un episodio: práctica, zona del dolor, objetivo y cómo arranca el dolor. */
export interface Diagnostico {
  readonly texto: string;
  readonly zona: string;
  readonly lado: 'IZQUIERDA' | 'DERECHA' | 'BILATERAL' | 'NO_APLICA';
  readonly objetivo: string;
  /** Índice en {@link PRACTICAS}: la práctica que motiva el caso y que se reserva. */
  readonly practica: number;
}

export const DIAGNOSTICOS: readonly Diagnostico[] = [
  {
    texto: 'Lumbalgia mecánica',
    zona: 'Columna lumbar',
    lado: 'NO_APLICA',
    objetivo: 'Disminuir el dolor y recuperar la flexión del tronco',
    practica: 0,
  },
  {
    texto: 'Cervicalgia con contractura del trapecio',
    zona: 'Columna cervical',
    lado: 'BILATERAL',
    objetivo: 'Recuperar la rotación cervical sin dolor',
    practica: 0,
  },
  {
    texto: 'Esguince de tobillo grado II',
    zona: 'Tobillo',
    lado: 'DERECHA',
    objetivo: 'Volver a la marcha sin dolor y a la carrera en seis semanas',
    practica: 0,
  },
  {
    texto: 'Postoperatorio de ligamento cruzado anterior',
    zona: 'Rodilla',
    lado: 'IZQUIERDA',
    objetivo: 'Extensión completa y fuerza del cuádriceps para volver al deporte',
    practica: 0,
  },
  {
    texto: 'Tendinopatía del manguito rotador',
    zona: 'Hombro',
    lado: 'DERECHA',
    objetivo: 'Elevar el brazo por encima de la cabeza sin dolor',
    practica: 0,
  },
  {
    texto: 'Epicondilitis lateral',
    zona: 'Codo',
    lado: 'DERECHA',
    objetivo: 'Agarre sin dolor para el trabajo de oficina',
    practica: 0,
  },
  {
    texto: 'Fascitis plantar',
    zona: 'Pie',
    lado: 'IZQUIERDA',
    objetivo: 'Caminar más de una hora sin dolor al apoyar',
    practica: 0,
  },
  {
    texto: 'Gonartrosis',
    zona: 'Rodilla',
    lado: 'BILATERAL',
    objetivo: 'Subir escaleras con menos dolor y más estabilidad',
    practica: 0,
  },
  {
    texto: 'EPOC con disnea de esfuerzo',
    zona: 'Tórax',
    lado: 'NO_APLICA',
    objetivo: 'Caminar seis cuadras sin detenerse por falta de aire',
    practica: 2,
  },
  {
    texto: 'Fractura de radio distal consolidada',
    zona: 'Muñeca',
    lado: 'DERECHA',
    objetivo: 'Recuperar la movilidad de la muñeca y la fuerza de prensión',
    practica: 0,
  },
  {
    texto: 'Postoperatorio de cirugía abdominal',
    zona: 'Tórax',
    lado: 'NO_APLICA',
    objetivo: 'Recuperar la capacidad ventilatoria y la tos eficaz',
    practica: 2,
  },
  {
    texto: 'Desgarro de isquiotibiales',
    zona: 'Muslo',
    lado: 'IZQUIERDA',
    objetivo: 'Volver al fútbol sin recaída',
    practica: 0,
  },
];

/**
 * Prácticas de la sede: prácticas generales del catálogo global (V83), con la duración en la sede
 * y el arancel del centro. La evaluación no la reserva nadie: recepción cambia a ella el primer
 * turno de cada tratamiento ("Cambiar la práctica").
 */
export const PRACTICAS = [
  { codigo: 'KIN_SESION', duracion: 45, arancel: 18000 },
  { codigo: 'KIN_EVAL', duracion: 45, arancel: 22000 },
  { codigo: 'KIN_RESPIRAT', duracion: 45, arancel: 20000 },
] as const;

/** Índice en {@link PRACTICAS} de la evaluación, la del primer turno de cada tratamiento. */
export const EVALUACION = 1;

/**
 * Técnicas del catálogo global (tipo TECNICA) que se registran en la atención según la práctica.
 * No se cobran: lo que se cobra es la práctica del turno.
 */
export const TECNICAS: Record<string, readonly string[]> = {
  KIN_SESION: ['FIS_TENS', 'FIS_LASER', 'FIS_ULTRASONIDO', 'FIS_MAGNETO', 'KIN_MASOTERAPIA'],
  KIN_EVAL: [],
  KIN_RESPIRAT: ['KIN_MASOTERAPIA', 'FIS_ELECTRO'],
};

/**
 * Obras sociales sintéticas y sus reglas de cobertura, sin servicio ni convenio: el coseguro es el
 * arancel de la práctica menos lo que paga la obra social. `practica` (código) acota la regla;
 * sin ella vale para todas las prácticas del plan.
 */
export const FINANCIADORES = [
  {
    codigo: 'OSDEMO',
    nombre: 'Obra Social Demo Salud',
    plan: 'Plan 210',
    reglas: [{ tipo: 'PORCENTAJE', valor: 70 }],
  },
  {
    codigo: 'PREPDEMO',
    nombre: 'Prepaga Demo Plus',
    plan: 'Plan Oro',
    reglas: [
      { tipo: 'MONTO', valor: 15000 },
      { tipo: 'TOTAL', practica: 'KIN_EVAL' },
    ],
  },
] as const satisfies readonly {
  codigo: string;
  nombre: string;
  plan: string;
  reglas: readonly { tipo: string; valor?: number; practica?: string }[];
}[];

export const RESPUESTAS = [
  'Buena respuesta a la terapia manual y al ejercicio activo.',
  'Tolera bien la progresión de la carga.',
  'Refiere alivio después de la sesión anterior.',
  'Menos rigidez matinal; completa la serie de ejercicios.',
  'Sesión con más dolor al inicio que cede con la movilidad.',
];

export const INDICACIONES = [
  'Ejercicios domiciliarios dos veces por día; hielo si hay dolor.',
  'Caminata diaria de 20 minutos y estiramientos indicados.',
  'Continuar con la rutina de fortalecimiento en casa.',
  'Evitar cargar peso con el miembro afectado.',
  'Mantener la prenda de compresión durante el día.',
];

export const NOTAS = [
  'Se trabajó movilidad, fuerza y control motor. Sin eventos adversos.',
  'Terapia manual, ejercicio terapéutico y educación al paciente.',
  'Progresión de ejercicios en carga; buena técnica.',
  'Se reevaluó el rango de movimiento: mejora respecto del inicio.',
  'Sesión completa según el plan.',
];
