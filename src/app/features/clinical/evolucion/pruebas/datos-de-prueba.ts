/*
 * Datos sintéticos de la maqueta aprobada (10/12/2026) con la forma del contrato 0.238.0, para los
 * specs de la pestaña «Evolución». Marta tiene años de historia (cuatro casos, el abierto con un
 * hueco y dos versiones del plan); Lucas recién empieza (un caso, tres sesiones).
 */
import {
  EvolucionDelCasoHallazgoResponseCodigoEnum,
  EvolucionDelCasoHallazgoResponseSeveridadEnum,
} from '../../../../api/generated/model/evolucion-del-caso-hallazgo-response';
import { EvolucionDeEpisodiosResponse } from '../../../../api/generated/model/evolucion-de-episodios-response';
import { EvolucionDeLaPersonaResponse } from '../../../../api/generated/model/evolucion-de-la-persona-response';
import {
  EvolucionDeLaPersonaCasoLateralidadEnum,
  EvolucionDeLaPersonaCasoZonaEnum,
} from '../../../../api/generated/model/evolucion-de-la-persona-caso';
import { EvolucionDelCasoMedicionResponseGrupoEnum } from '../../../../api/generated/model/evolucion-del-caso-medicion-response';
import {
  EvolucionDelCasoResponse,
  EvolucionDelCasoResponseLateralidadEnum,
  EvolucionDelCasoResponseZonaEnum,
} from '../../../../api/generated/model/evolucion-del-caso-response';
import {
  EvolucionDelCasoSesion,
  EvolucionDelCasoSesionRefiereEnum,
  EvolucionDelCasoSesionToleranciaEnum,
} from '../../../../api/generated/model/evolucion-del-caso-sesion';
import { EvolucionDelCasoCambioDelDolorEstadoEnum } from '../../../../api/generated/model/evolucion-del-caso-cambio-del-dolor';
import { EvolucionDelCasoItemParaHoyClaveEnum } from '../../../../api/generated/model/evolucion-del-caso-item-para-hoy';
import { EvolucionDelCasoLecturaDeMedidaEstadoEnum } from '../../../../api/generated/model/evolucion-del-caso-lectura-de-medida';

const R = EvolucionDelCasoSesionRefiereEnum;

export const HOY = '2026-12-10';

function sesion(
  numero: number,
  fecha: string,
  dolor: number | undefined,
  refiere: EvolucionDelCasoSesionRefiereEnum | undefined,
  practicas: number[],
  extra: Partial<EvolucionDelCasoSesion> = {},
): EvolucionDelCasoSesion {
  return {
    sesionId: 1000 + numero,
    numero,
    fecha,
    presente: true,
    dolor,
    zona: 'Rodilla derecha',
    refiere,
    tolerancia: EvolucionDelCasoSesionToleranciaEnum.BUENA,
    practicas,
    profesionalId: 7,
    profesionalNombre: 'Lic. Gómez',
    reemplazo: false,
    ...extra,
  };
}

// --- Marta: caso 4, rodilla derecha, abierto -----------------------------------------------------
const FECHAS_MARTA = [
  '2026-10-05',
  '2026-10-08',
  '2026-10-12',
  '2026-10-15',
  '2026-10-19',
  '2026-10-22',
  '2026-10-26',
  '2026-10-29',
  '2026-11-24',
  '2026-11-26',
  '2026-11-30',
  '2026-12-03',
  '2026-12-07',
];
const DOLOR_MARTA = [7, 7, 6, 6, 5, 5, 5, 4, 5, 5, 4, 4, 3];
const REFIERE_MARTA: (EvolucionDelCasoSesionRefiereEnum | undefined)[] = [
  undefined,
  R.IGUAL,
  R.MEJOR,
  R.IGUAL,
  R.MEJOR,
  R.IGUAL,
  R.IGUAL,
  R.MEJOR,
  R.PEOR,
  R.IGUAL,
  R.MEJOR,
  R.IGUAL,
  R.MEJOR,
];

export const EVOLUCION_MARTA: EvolucionDelCasoResponse = {
  casoId: 40,
  numeroCaso: 4,
  diagnosticoPresuntivo: 'Gonalgia, recaída',
  objetivoTerapeutico: 'Subir escaleras sin dolor y volver a caminar 30 minutos',
  estadoCaso: 'ACTIVO',
  desde: '2026-10-05',
  hasta: '2026-12-07',
  sesionesAnalizadas: 13,
  sesionesPresentes: 13,
  alertasDisponibles: true,
  problema: 'Rodilla derecha',
  zona: EvolucionDelCasoResponseZonaEnum.RODILLA,
  lateralidad: EvolucionDelCasoResponseLateralidadEnum.DERECHA,
  hallazgos: [
    {
      codigo: EvolucionDelCasoHallazgoResponseCodigoEnum.FRECUENCIA_BAJO_PLAN,
      severidad: EvolucionDelCasoHallazgoResponseSeveridadEnum.ATENCION,
      texto:
        'Frecuencia por debajo del plan: 1,4 sesiones por semana en las últimas 8; el plan pide 2.',
    },
  ],
  plan: {
    planId: 9,
    estado: 'ACTIVO',
    versionVigente: 2,
    frecuenciaSemanal: 2,
    duracionSemanas: 8,
  },
  sesiones: FECHAS_MARTA.map((fecha, i) =>
    sesion(
      i + 1,
      fecha,
      DOLOR_MARTA[i],
      REFIERE_MARTA[i],
      i < 4 ? [1, 2, 3] : i < 6 ? [1, 3, 4] : [1, 4],
      i === 12 ? { profesionalNombre: 'Lic. Pérez', reemplazo: true } : {},
    ),
  ),
  cambioDelDolor: {
    estado: EvolucionDelCasoCambioDelDolorEstadoEnum.MEJORA_IMPORTANTE,
    sesiones: 13,
    promedioInicial: 7,
    promedioFinal: 3.7,
    primero: 7,
    ultimo: 3,
    referencia: 5,
    texto: 'Mejora importante',
  },
  huecos: [
    { desde: '2026-11-03', hasta: '2026-11-23', dias: 21, texto: 'Sin sesiones: 3 semanas' },
  ],
  eventosDelPlan: [
    {
      version: 1,
      fecha: '2026-10-05',
      frecuenciaSemanal: 2,
      duracionSemanas: 8,
      texto: 'Plan v1: 2 por semana, 8 semanas',
    },
    {
      version: 2,
      fecha: '2026-10-26',
      frecuenciaSemanal: 2,
      duracionSemanas: 8,
      texto: 'Plan v2: se suma magnetoterapia',
    },
  ],
  indicadores: {
    tratamientos: [
      { practicaId: 1, practica: 'Ejercicios terapéuticos', sesiones: 13, primera: '2026-10-05' },
      { practicaId: 2, practica: 'Crioterapia', sesiones: 4, primera: '2026-10-05' },
      { practicaId: 3, practica: 'TENS', sesiones: 6, primera: '2026-10-05' },
      { practicaId: 4, practica: 'Magnetoterapia', sesiones: 9, primera: '2026-10-19' },
    ],
    mediciones: [
      {
        codigo: 'LEFS',
        definicionId: 30,
        nombre: 'LEFS (cuestionario de miembro inferior)',
        unidad: 'puntos',
        lateralidad: 'NO_APLICA',
        mejoraCuando: 'SUBE',
        grupo: EvolucionDelCasoMedicionResponseGrupoEnum.FUNCION,
        minimo: 0,
        maximo: 80,
        cambioImportante: 9,
        serie: {
          primero: 38,
          ultimo: 52,
          diferencia: 14,
          puntos: [
            { fecha: '2026-10-05', valor: 38, sesionId: 1001 },
            { fecha: '2026-10-22', valor: 49, sesionId: 1006 },
            { fecha: '2026-11-30', valor: 52, sesionId: 1011 },
          ],
        },
        primeraFecha: '2026-10-05',
        ultimaFecha: '2026-11-30',
        sesionesDesdeUltima: 2,
        lectura: {
          estado: EvolucionDelCasoLecturaDeMedidaEstadoEnum.MEJORA_IMPORTANTE,
          texto: 'Mejora importante (38 → 52 puntos)',
        },
      },
      {
        codigo: 'GONIO_RODILLA_FLEXION',
        definicionId: 11,
        nombre: 'Flexión de rodilla',
        unidad: '°',
        lateralidad: 'DERECHA',
        mejoraCuando: 'SUBE',
        grupo: EvolucionDelCasoMedicionResponseGrupoEnum.MOVILIDAD,
        minimo: 0,
        maximo: 160,
        cambioImportante: 10,
        meta: { valor: 125, fechaObjetivo: '2026-12-30' },
        serie: {
          primero: 95,
          ultimo: 118,
          diferencia: 23,
          puntos: [
            { fecha: '2026-10-05', valor: 95, sesionId: 1001 },
            { fecha: '2026-10-15', valor: 101, sesionId: 1004 },
            { fecha: '2026-10-26', valor: 108, sesionId: 1007 },
            { fecha: '2026-11-26', valor: 112, sesionId: 1010 },
            { fecha: '2026-12-07', valor: 118, sesionId: 1013 },
          ],
        },
        primeraFecha: '2026-10-05',
        ultimaFecha: '2026-12-07',
        sesionesDesdeUltima: 0,
        lectura: {
          estado: EvolucionDelCasoLecturaDeMedidaEstadoEnum.MEJORA_IMPORTANTE,
          texto: 'Mejora importante (95 → 118 grados)',
        },
      },
      {
        codigo: 'FUERZA_DANIELS',
        definicionId: 14,
        nombre: 'Fuerza de cuádriceps',
        unidad: '/5',
        lateralidad: 'DERECHA',
        mejoraCuando: 'SUBE',
        grupo: EvolucionDelCasoMedicionResponseGrupoEnum.FUERZA,
        minimo: 0,
        maximo: 5,
        serie: {
          primero: 3,
          ultimo: 4,
          diferencia: 1,
          puntos: [
            { fecha: '2026-10-05', valor: 3, sesionId: 1001 },
            { fecha: '2026-10-19', valor: 3, sesionId: 1005 },
            { fecha: '2026-12-03', valor: 4, sesionId: 1012 },
          ],
        },
        primeraFecha: '2026-10-05',
        ultimaFecha: '2026-12-03',
        sesionesDesdeUltima: 1,
        lectura: {
          estado: EvolucionDelCasoLecturaDeMedidaEstadoEnum.MEJORA,
          texto: 'Mejora (3 → 4/5)',
        },
      },
      {
        codigo: 'PERIMETRO_RODILLA',
        definicionId: 12,
        nombre: 'Perímetro de rodilla',
        unidad: 'cm',
        lateralidad: 'DERECHA',
        mejoraCuando: 'BAJA',
        grupo: EvolucionDelCasoMedicionResponseGrupoEnum.EDEMA,
        serie: {
          primero: 41.5,
          ultimo: 38.6,
          diferencia: -2.9,
          puntos: [
            { fecha: '2026-10-05', valor: 41.5, sesionId: 1001 },
            { fecha: '2026-10-26', valor: 40.1, sesionId: 1007 },
            { fecha: '2026-11-26', valor: 38.6, sesionId: 1010 },
          ],
        },
        primeraFecha: '2026-10-05',
        ultimaFecha: '2026-11-26',
        sesionesDesdeUltima: 3,
        lectura: {
          estado: EvolucionDelCasoLecturaDeMedidaEstadoEnum.MEJORA,
          texto: 'Mejora (41,5 → 38,6 cm)',
        },
      },
      {
        codigo: 'ACTIVIDAD_11',
        definicionId: 11,
        nombre: 'Subir escaleras',
        unidad: '/10',
        lateralidad: 'NO_APLICA',
        mejoraCuando: 'SUBE',
        grupo: EvolucionDelCasoMedicionResponseGrupoEnum.FUNCION,
        actividad: true,
        minimo: 0,
        maximo: 10,
        serie: {
          primero: 3,
          ultimo: 6,
          diferencia: 3,
          puntos: [
            { fecha: '2026-10-05', valor: 3, sesionId: 1001 },
            { fecha: '2026-10-26', valor: 5, sesionId: 1007 },
            { fecha: '2026-12-07', valor: 6, sesionId: 1013 },
          ],
        },
        primeraFecha: '2026-10-05',
        ultimaFecha: '2026-12-07',
        sesionesDesdeUltima: 0,
        lectura: {
          estado: EvolucionDelCasoLecturaDeMedidaEstadoEnum.MEJORA,
          texto: 'Mejora (3 → 6/10)',
        },
      },
      {
        codigo: 'ACTIVIDAD_12',
        definicionId: 12,
        nombre: 'Caminar 30 minutos',
        unidad: '/10',
        lateralidad: 'NO_APLICA',
        mejoraCuando: 'SUBE',
        grupo: EvolucionDelCasoMedicionResponseGrupoEnum.FUNCION,
        actividad: true,
        minimo: 0,
        maximo: 10,
        serie: {
          primero: 2,
          ultimo: 7,
          diferencia: 5,
          puntos: [
            { fecha: '2026-10-05', valor: 2, sesionId: 1001 },
            { fecha: '2026-10-26', valor: 6, sesionId: 1007 },
            { fecha: '2026-12-07', valor: 7, sesionId: 1013 },
          ],
        },
        primeraFecha: '2026-10-05',
        ultimaFecha: '2026-12-07',
        sesionesDesdeUltima: 0,
        lectura: {
          estado: EvolucionDelCasoLecturaDeMedidaEstadoEnum.MEJORA,
          texto: 'Mejora (2 → 7/10)',
        },
      },
    ],
  },
  paraHoy: {
    items: [
      {
        clave: EvolucionDelCasoItemParaHoyClaveEnum.DOLOR,
        texto: 'Dolor ↓ en 3 sesiones (5 → 3)',
        requiereAccion: false,
      },
      {
        clave: EvolucionDelCasoItemParaHoyClaveEnum.SESION_DEL_PLAN,
        texto: 'Sesión 13 de 16 del plan',
        requiereAccion: false,
      },
      {
        clave: EvolucionDelCasoItemParaHoyClaveEnum.AUTORIZACIONES,
        texto: 'OSDE: quedan 2 autorizadas',
        requiereAccion: true,
      },
      {
        clave: EvolucionDelCasoItemParaHoyClaveEnum.REEVALUAR,
        texto: 'Reevaluar hoy',
        requiereAccion: true,
      },
      {
        clave: EvolucionDelCasoItemParaHoyClaveEnum.TURNO_HOY,
        texto: 'Turno hoy 18:00 con vos',
        requiereAccion: false,
      },
    ],
  },
  desdeLaUltimaSesion: {
    sesionId: 1013,
    fecha: '2026-12-07',
    profesionalNombre: 'Lic. Pérez',
    fueReemplazo: true,
    profesionalHabitual: 'Lic. Gómez',
    quedoDicho: [
      'Próxima conducta: continúa',
      'Indicaciones: hielo 15 minutos después de caminar; escaleras con baranda',
      'Nota: tolera bien la magnetoterapia; refiere dolor al bajar escaleras',
    ],
    cambios: [
      '08/12 · Adjunto nuevo: resonancia de rodilla derecha, declarado por el paciente',
      'Sin inasistencias desde la última sesión',
    ],
    medidasAtrasadas: [
      { nombre: 'Perímetro de rodilla', ultimaFecha: '2026-11-26', sesionesDesde: 3 },
    ],
    medidasAlDia: 1,
  },
};

export const PERSONA_MARTA: EvolucionDeLaPersonaResponse = {
  historiaClinicaId: 90,
  casos: [
    {
      casoId: 40,
      numeroCaso: 4,
      estado: 'ACTIVO',
      problema: 'Rodilla derecha',
      zona: EvolucionDeLaPersonaCasoZonaEnum.RODILLA,
      lateralidad: EvolucionDeLaPersonaCasoLateralidadEnum.DERECHA,
      diagnostico: 'Gonalgia, recaída',
      abiertoEn: '2026-10-05',
      sesiones: 13,
      dolorInicial: 7,
      dolorFinal: 3,
      profesionalPrincipal: 'Lic. Gómez',
      medidas: [],
      comparableCon: 20,
    },
    {
      casoId: 30,
      numeroCaso: 3,
      estado: 'CERRADO',
      problema: 'Hombro izquierdo',
      zona: EvolucionDeLaPersonaCasoZonaEnum.HOMBRO,
      lateralidad: EvolucionDeLaPersonaCasoLateralidadEnum.IZQUIERDA,
      diagnostico: 'Tendinopatía del supraespinoso',
      abiertoEn: '2025-04-07',
      cerradoEn: '2025-05-29',
      motivoCierre: 'Deriva a traumatología',
      sesiones: 16,
      dolorInicial: 6,
      dolorFinal: 5,
      profesionalPrincipal: 'Lic. Gómez',
      medidas: [],
    },
    {
      casoId: 20,
      numeroCaso: 2,
      estado: 'CERRADO',
      problema: 'Rodilla derecha',
      zona: EvolucionDeLaPersonaCasoZonaEnum.RODILLA,
      lateralidad: EvolucionDeLaPersonaCasoLateralidadEnum.DERECHA,
      diagnostico: 'Post artroscopía de menisco',
      abiertoEn: '2024-06-03',
      cerradoEn: '2024-09-19',
      motivoCierre: 'Alta: objetivos cumplidos',
      sesiones: 32,
      dolorInicial: 7,
      dolorFinal: 1,
      profesionalPrincipal: 'Lic. Gómez',
      medidas: [],
    },
    {
      casoId: 10,
      numeroCaso: 1,
      estado: 'CERRADO',
      problema: 'Columna lumbar',
      zona: EvolucionDeLaPersonaCasoZonaEnum.LUMBAR,
      diagnostico: 'Lumbalgia mecánica',
      abiertoEn: '2023-03-06',
      cerradoEn: '2023-05-11',
      motivoCierre: 'Alta: objetivos cumplidos',
      sesiones: 20,
      dolorInicial: 8,
      dolorFinal: 2,
      profesionalPrincipal: 'Lic. Gómez',
      medidas: [],
    },
  ],
};

export const COMPARACION_MARTA: EvolucionDeEpisodiosResponse = {
  actual: {
    casoId: 40,
    numeroCaso: 4,
    problema: 'Rodilla derecha',
    abiertoEn: '2026-10-05',
    dolor: DOLOR_MARTA.map((valor, i) => ({ numero: i + 1, valor })),
  },
  anterior: {
    casoId: 20,
    numeroCaso: 2,
    problema: 'Rodilla derecha',
    abiertoEn: '2024-06-03',
    cerradoEn: '2024-09-19',
    dolor: [7, 7, 6, 6, 5, 5, 4, 4, 3, 3, 3, 2, 2, 2, 1].map((valor, i) => ({
      numero: i + 1,
      valor,
    })),
  },
  medidas: [
    {
      nombre: 'Flexión de rodilla',
      unidad: '°',
      lateralidad: 'DERECHA',
      actual: [
        { numero: 1, valor: 95 },
        { numero: 4, valor: 101 },
        { numero: 7, valor: 108 },
        { numero: 13, valor: 118 },
      ],
      anterior: [
        { numero: 1, valor: 70 },
        { numero: 4, valor: 85 },
        { numero: 7, valor: 100 },
        { numero: 13, valor: 125 },
      ],
    },
  ],
};

// --- Lucas: recién empieza --------------------------------------------------------------------
export const EVOLUCION_LUCAS: EvolucionDelCasoResponse = {
  casoId: 70,
  numeroCaso: 1,
  diagnosticoPresuntivo: 'Esguince de tobillo grado II',
  objetivoTerapeutico: 'Volver a correr sin dolor',
  estadoCaso: 'ACTIVO',
  sesionesAnalizadas: 3,
  sesionesPresentes: 3,
  alertasDisponibles: false,
  problema: 'Tobillo izquierdo',
  hallazgos: [],
  plan: {
    planId: 5,
    estado: 'ACTIVO',
    versionVigente: 1,
    frecuenciaSemanal: 3,
    duracionSemanas: 4,
  },
  sesiones: [
    sesion(1, '2026-12-01', 6, undefined, [5, 6, 7], { zona: 'Tobillo izquierdo' }),
    sesion(2, '2026-12-04', 5, R.MEJOR, [5, 6, 7], { zona: 'Tobillo izquierdo' }),
    sesion(3, '2026-12-09', 5, R.IGUAL, [5, 6], { zona: 'Tobillo izquierdo' }),
  ],
  cambioDelDolor: {
    estado: EvolucionDelCasoCambioDelDolorEstadoEnum.POCOS_DATOS,
    sesiones: 3,
    primero: 6,
    ultimo: 5,
    texto: 'Pocos datos todavía (3 sesiones)',
  },
  huecos: [],
  eventosDelPlan: [
    {
      version: 1,
      fecha: '2026-12-01',
      frecuenciaSemanal: 3,
      duracionSemanas: 4,
      texto: 'Plan v1: 3 por semana, 4 semanas',
    },
  ],
  indicadores: {
    tratamientos: [
      { practicaId: 5, practica: 'Ejercicios propioceptivos', sesiones: 3, primera: '2026-12-01' },
      { practicaId: 6, practica: 'Crioterapia', sesiones: 3, primera: '2026-12-01' },
      { practicaId: 7, practica: 'Vendaje funcional', sesiones: 2, primera: '2026-12-01' },
    ],
    mediciones: [
      {
        codigo: 'DORSIFLEXION_TOBILLO',
        definicionId: 21,
        nombre: 'Dorsiflexión de tobillo',
        unidad: '°',
        lateralidad: 'IZQUIERDA',
        mejoraCuando: 'SUBE',
        grupo: EvolucionDelCasoMedicionResponseGrupoEnum.MOVILIDAD,
        serie: {
          primero: 8,
          ultimo: 14,
          diferencia: 6,
          puntos: [
            { fecha: '2026-12-01', valor: 8, sesionId: 1001 },
            { fecha: '2026-12-09', valor: 14, sesionId: 1003 },
          ],
        },
        primeraFecha: '2026-12-01',
        ultimaFecha: '2026-12-09',
        sesionesDesdeUltima: 0,
        lectura: { estado: EvolucionDelCasoLecturaDeMedidaEstadoEnum.MEJORA, texto: 'Mejora' },
      },
    ],
  },
  paraHoy: {
    items: [
      {
        clave: EvolucionDelCasoItemParaHoyClaveEnum.DOLOR,
        texto: 'Dolor igual en 2 sesiones (5)',
        requiereAccion: false,
      },
      {
        clave: EvolucionDelCasoItemParaHoyClaveEnum.SESION_DEL_PLAN,
        texto: 'Sesión 3 de 12 del plan',
        requiereAccion: false,
      },
      {
        // Sin la cobertura de la autorización, la API cuenta sesiones.
        clave: EvolucionDelCasoItemParaHoyClaveEnum.AUTORIZACIONES,
        texto: 'Quedan 2 sesiones autorizadas',
        requiereAccion: true,
      },
    ],
  },
  desdeLaUltimaSesion: {
    sesionId: 1003,
    fecha: '2026-12-09',
    profesionalNombre: 'Lic. Gómez',
    fueReemplazo: false,
    quedoDicho: [
      'Próxima conducta: continúa',
      'Indicaciones: vendaje funcional hasta el viernes; apoyo progresivo',
    ],
    cambios: [],
    medidasAtrasadas: [],
    medidasAlDia: 1,
  },
};

export const PERSONA_LUCAS: EvolucionDeLaPersonaResponse = {
  historiaClinicaId: 91,
  casos: [
    {
      casoId: 70,
      numeroCaso: 1,
      estado: 'ACTIVO',
      problema: 'Tobillo izquierdo',
      diagnostico: 'Esguince de tobillo grado II',
      abiertoEn: '2026-12-01',
      sesiones: 3,
      dolorInicial: 6,
      dolorFinal: 5,
      profesionalPrincipal: 'Lic. Gómez',
      medidas: [],
    },
  ],
};
