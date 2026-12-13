import { Page, Route } from '@playwright/test';

import {
  CONSULTORIO_ID,
  NOMBRE_OFERTA,
  OFERTA_ID,
  PERSONA_CON_PERFIL,
  instalarApiDeTurnos,
} from './agenda-simulada';

/**
 * API simulada de la carga de los datos de la evolución del paciente (contrato 0.239.0): zona y lado
 * del caso, metas, actividades del paciente y su valor de 0 a 10 en la sesión.
 *
 * <p>Corre sin backend: la sesión y los permisos salen del harness de turnos (el mismo camino de
 * producción, sin tocar stores) y acá se simula lo clínico con estado en memoria, para que lo que se
 * guarda se vuelva a leer. Lo que es real: el navegador, el router, los guards, el cliente generado,
 * los interceptores y las pantallas enteras. No prueba las reglas del backend (tope de 3, metas
 * duplicadas): eso lo fijan los tests de `appKine-api`.
 */

export const PERSONA_ID = PERSONA_CON_PERFIL.id;
export const HISTORIA_ID = 70;
export const SESION_ID = 4001;

interface Caso {
  id: number;
  numeroCaso: number;
  historiaClinicaId: number;
  estado: 'ACTIVO';
  ofertaId: number;
  ofertaConsultorioId: number;
  ofertaNombre: string;
  diagnosticoPresuntivo: string;
  objetivoTerapeutico?: string;
  zona?: string;
  lateralidad?: string;
  abiertoEn: string;
  equipo: unknown[];
  version: number;
}

const MEDIDAS = [
  {
    id: 20,
    codigo: 'GONIO_RODILLA_FLEXION',
    name: 'Flexión de rodilla',
    tipo: 'NUMERICO',
    unidad: 'grados',
    minimo: 0,
    maximo: 160,
    mejoraCuando: 'SUBE',
    grupo: 'MOVILIDAD',
    alcance: 'GLOBAL',
    estado: 'ACTIVO',
    version: 0,
  },
  {
    id: 21,
    codigo: 'LEFS',
    name: 'LEFS (cuestionario de miembro inferior)',
    tipo: 'ESCALA',
    unidad: 'puntos',
    minimo: 0,
    maximo: 80,
    mejoraCuando: 'SUBE',
    grupo: 'FUNCION',
    cambioImportante: 9,
    alcance: 'GLOBAL',
    estado: 'ACTIVO',
    version: 0,
  },
  {
    id: 22,
    codigo: 'PERIMETRO_RODILLA_CENTRO',
    name: 'Perímetro de rodilla',
    tipo: 'NUMERICO',
    unidad: 'cm',
    minimo: 20,
    maximo: 80,
    mejoraCuando: 'BAJA',
    grupo: 'EDEMA',
    cambioImportante: 1,
    alcance: 'ORGANIZACION',
    estado: 'ACTIVO',
    version: 2,
  },
];

export class ApiDeLaEvolucion {
  /** `true`: la sesión ya se cerró y se corrige por enmienda. */
  sesionCerrada = false;
  readonly casos: Caso[] = [];
  readonly metas: Record<string, unknown>[] = [];
  readonly actividades: Record<string, unknown>[] = [];
  /** Lo que llego en cada `PUT /sesiones/{id}/actividades`, en orden. */
  readonly valoresRecibidos: unknown[] = [];
  /** Cuerpos de `POST .../casos`, para mirar la zona. */
  readonly altasDeCaso: Record<string, unknown>[] = [];
  private valoresDeLaSesion: { actividadId: number; valor: number }[] = [];
  private proximoId = 900;

  abrirCaso(cuerpo: Record<string, unknown>): Caso {
    this.altasDeCaso.push(cuerpo);
    const caso: Caso = {
      id: 9,
      numeroCaso: this.casos.length + 1,
      historiaClinicaId: HISTORIA_ID,
      estado: 'ACTIVO',
      ofertaId: OFERTA_ID,
      ofertaConsultorioId: CONSULTORIO_ID,
      ofertaNombre: NOMBRE_OFERTA,
      diagnosticoPresuntivo: String(cuerpo['diagnosticoPresuntivo']),
      zona: cuerpo['zona'] as string | undefined,
      lateralidad: cuerpo['lateralidad'] as string | undefined,
      abiertoEn: '2026-12-01T12:00:00Z',
      equipo: [],
      version: 0,
    };
    this.casos.push(caso);
    return caso;
  }

  registrarMeta(cuerpo: Record<string, unknown>): unknown {
    const medida = MEDIDAS.find((m) => m.id === cuerpo['definicionId']);
    const meta = {
      id: this.proximoId++,
      casoId: 9,
      definicionId: medida?.id,
      definicionCodigo: medida?.codigo,
      definicionNombre: medida?.name,
      unidad: medida?.unidad,
      lateralidad: cuerpo['lateralidad'] ?? 'NO_APLICA',
      valor: cuerpo['valor'],
      ...(cuerpo['fechaObjetivo'] ? { fechaObjetivo: cuerpo['fechaObjetivo'] } : {}),
      creadaEn: '2026-12-10T12:00:00Z',
      version: 0,
    };
    this.metas.push(meta);
    return meta;
  }

  registrarActividad(nombre: string): unknown {
    const actividad = {
      id: this.proximoId++,
      casoId: 9,
      nombre,
      orden: this.actividades.length + 1,
      creadaEn: '2026-12-10T12:00:00Z',
      version: 0,
    };
    this.actividades.push(actividad);
    return actividad;
  }

  valoresDeSesion(): unknown[] {
    return this.valoresDeLaSesion.map((v) => {
      const actividad = this.actividades.find((a) => a['id'] === v.actividadId);
      return {
        ...v,
        nombre: actividad?.['nombre'],
        orden: actividad?.['orden'],
        registradaEn: '2026-12-10T12:30:00Z',
      };
    });
  }

  guardarValores(cuerpo: { valores: { actividadId: number; valor: number }[] }): unknown[] {
    this.valoresRecibidos.push(cuerpo);
    this.valoresDeLaSesion = [...cuerpo.valores];
    return this.valoresDeSesion();
  }
}

/** Una sesión en BORRADOR del caso 9, de un participante, como la abre `/atencion/sesiones/:id`. */
function sesionEnBorrador(): unknown {
  return {
    id: SESION_ID,
    consultorioId: CONSULTORIO_ID,
    historiaClinicaId: HISTORIA_ID,
    casoId: 9,
    ofertaId: OFERTA_ID,
    estado: 'BORRADOR',
    iniciadaEn: '2026-12-10T12:00:00Z',
    profesionalId: 501,
    version: 1,
  };
}

/** Deja la sesión activa con `hc:read`, `hc:write` y `sesion:register`, y simula lo clínico. */
export async function instalarApiDeLaEvolucion(
  page: Page,
  noSimulados: string[] = [],
): Promise<ApiDeLaEvolucion> {
  const turnos = await instalarApiDeTurnos(page);
  turnos.permisos = [
    'tenant:read',
    'paciente:read',
    'turno:read',
    'hc:read',
    'hc:write',
    'sesion:register',
    'catalogo:read',
    'consultorio:manage',
  ];
  const api = new ApiDeLaEvolucion();

  await page.route('**/api/v1/**', async (ruta: Route) => {
    const peticion = ruta.request();
    const camino = new URL(peticion.url()).pathname;
    const metodo = peticion.method();
    const cuerpo = () => JSON.parse(peticion.postData() ?? '{}') as Record<string, unknown>;
    const responder = (status: number, body: unknown) =>
      ruta.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const caso = api.casos[0];

    // --- Persona e historia ------------------------------------------------------------
    if (camino === `/api/v1/personas/${PERSONA_ID}` && metodo === 'GET') {
      return responder(200, PERSONA_CON_PERFIL);
    }
    if (camino === `/api/v1/historias-clinicas/por-persona/${PERSONA_ID}` && metodo === 'GET') {
      return responder(200, {
        id: HISTORIA_ID,
        personaId: PERSONA_ID,
        abiertaEn: '2026-11-01T12:00:00Z',
        version: 0,
      });
    }
    if (camino === `/api/v1/historias-clinicas/${HISTORIA_ID}/casos`) {
      if (metodo === 'POST') {
        return responder(201, api.abrirCaso(cuerpo()));
      }
      return responder(200, api.casos);
    }

    // --- Caso --------------------------------------------------------------------------
    if (camino === '/api/v1/casos-clinicos/9' && metodo === 'GET' && caso) {
      return responder(200, caso);
    }
    if (camino === '/api/v1/casos-clinicos/9/eventos' && metodo === 'GET') {
      return responder(200, [{ id: 1, tipo: 'APERTURA', ocurrioEn: '2026-12-01T12:00:00Z' }]);
    }
    const base = `/api/v1/consultorios/${CONSULTORIO_ID}/casos/9`;
    if (camino === `${base}/evolucion`) {
      return responder(404, { type: 'https://akine.app/problems/not-found', status: 404 });
    }
    if (camino === `${base}/metas`) {
      if (metodo === 'POST') {
        return responder(201, api.registrarMeta(cuerpo()));
      }
      return responder(200, api.metas);
    }
    if (camino === `${base}/actividades`) {
      if (metodo === 'POST') {
        return responder(201, api.registrarActividad(String(cuerpo()['nombre'])));
      }
      return responder(200, api.actividades);
    }
    if (camino === '/api/v1/mediciones/definiciones' && metodo === 'GET') {
      return responder(200, { content: MEDIDAS, totalPages: 1, totalElements: MEDIDAS.length });
    }

    // --- Sesión ------------------------------------------------------------------------
    const sesion = `/api/v1/consultorios/${CONSULTORIO_ID}/sesiones/${SESION_ID}`;
    if (camino === sesion && metodo === 'GET') {
      return responder(
        200,
        api.sesionCerrada
          ? {
              ...(sesionEnBorrador() as object),
              estado: 'CERRADA',
              numeroSesion: 3,
              numeroEnCaso: 3,
              cerradaEn: '2026-12-10T13:00:00Z',
              enmendableHasta: '2026-12-17T13:00:00Z',
              cierre: { asistencia: 'PRESENTE' },
            }
          : sesionEnBorrador(),
      );
    }
    if (camino === `${sesion}/versiones` && metodo === 'GET') {
      return responder(200, [
        {
          numeroVersion: 1,
          registradaEn: '2026-12-10T13:00:00Z',
          notaDeCierre: 'Movilidad activa asistida y fortalecimiento de cuádriceps.',
          dolorEva: 4,
          actividades: api.valoresDeSesion(),
        },
      ]);
    }
    if (camino === `${sesion}/actividades`) {
      if (metodo === 'PUT') {
        return responder(
          200,
          api.guardarValores(cuerpo() as { valores: { actividadId: number; valor: number }[] }),
        );
      }
      return responder(200, api.valoresDeSesion());
    }
    if (camino === `${sesion}/mediciones/comparacion`) {
      return responder(200, { medidas: [] });
    }
    if (camino === `${sesion}/mediciones`) {
      return responder(200, {
        mediciones: [],
        definicionesCubiertas: 0,
        definicionesDisponibles: 2,
      });
    }
    if (camino === `${sesion}/tratamientos`) {
      return responder(200, []);
    }

    if (camino === '/api/v1/catalogos/practicas') {
      return responder(200, { practicas: [] });
    }
    if (camino.endsWith('/espacios') && metodo === 'GET') {
      return responder(200, []);
    }

    noSimulados.push(`${metodo} ${camino}`);
    return ruta.fallback();
  });

  return api;
}
