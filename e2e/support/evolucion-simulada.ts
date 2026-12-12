import { Page, Route } from '@playwright/test';

import {
  COMPARACION_MARTA,
  EVOLUCION_LUCAS,
  EVOLUCION_MARTA,
  PERSONA_LUCAS,
  PERSONA_MARTA,
} from '../../src/app/features/clinical/evolucion/pruebas/datos-de-prueba';
import { CONSULTORIO_ID, instalarApiDeTurnos } from './agenda-simulada';

/**
 * API simulada de la pestaña «Evolución» del paciente (10/12/2026), para el E2E sin backend.
 *
 * <p>La sesión y los permisos salen del harness de turnos (el mismo camino de producción: refresh,
 * guards y stores reales). Acá se simulan la historia clínica de Marta y las tres lecturas de la
 * evolución con los datos de la maqueta aprobada. Lo que es real: el navegador, el router, la banda
 * de la ficha, el cliente HTTP, los interceptores y la pantalla entera con sus gráficos. No prueba
 * que el backend calcule esos números: eso lo fijan los tests de `appKine-api`.
 */
export const PERSONA_ID = 412;
const HISTORIA_ID = PERSONA_MARTA.historiaClinicaId!;

export class ApiDeLaEvolucion {
  /** De quién es la ficha: Marta (años de historia) o Lucas (recién empieza). */
  paciente: 'marta' | 'lucas' = 'marta';
  /** `false` simula el flag `akine.evolucion.paciente.enabled` apagado: 404 en la lectura nueva. */
  habilitada = true;
  /** Lecturas de la evolución de cada caso, en orden. */
  readonly casosLeidos: number[] = [];
  /** Comparaciones pedidas, como `caso-con`. */
  readonly comparaciones: string[] = [];
}

export async function instalarApiDeLaEvolucion(page: Page): Promise<ApiDeLaEvolucion> {
  const turnos = await instalarApiDeTurnos(page);
  turnos.permisos = ['tenant:read', 'paciente:read', 'hc:read'];
  const api = new ApiDeLaEvolucion();
  const base = `/api/v1/consultorios/${CONSULTORIO_ID}`;

  await page.route('**/api/v1/**', async (ruta: Route) => {
    const url = new URL(ruta.request().url());
    const camino = url.pathname;
    const responder = (status: number, body: unknown) =>
      ruta.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

    if (ruta.request().method() !== 'GET') {
      return ruta.fallback();
    }
    if (camino === `/api/v1/historias-clinicas/por-persona/${PERSONA_ID}`) {
      const lucas = api.paciente === 'lucas';
      return responder(200, {
        id: lucas ? PERSONA_LUCAS.historiaClinicaId : HISTORIA_ID,
        personaId: PERSONA_ID,
        personaNombreCompleto: lucas ? 'Ferreyra, Lucas' : 'Gómez, Marta',
        personaDocumento: 'DNI 20111222',
        abiertaEn: '2023-03-06T12:00:00Z',
        antecedentes: [],
        version: 1,
      });
    }
    // Lo que pide la historia clínica al abrirse: vacío, no es lo que se prueba.
    if (camino === `/api/v1/historias-clinicas/${HISTORIA_ID}/timeline`) {
      return responder(200, { eventos: [] });
    }
    if (camino === `/api/v1/historias-clinicas/${HISTORIA_ID}/casos`) {
      return responder(200, []);
    }
    if (camino.startsWith(`${base}/historias/`) && camino.endsWith('/evolucion')) {
      return api.habilitada
        ? responder(200, api.paciente === 'lucas' ? PERSONA_LUCAS : PERSONA_MARTA)
        : responder(404, {
            type: 'https://akine.app/problems/not-found',
            title: 'No encontrado',
            status: 404,
            detail: 'La evolución del paciente no está habilitada.',
          });
    }
    const comparacion = new RegExp(`^${base}/casos/(\\d+)/evolucion/comparacion$`).exec(camino);
    if (comparacion) {
      api.comparaciones.push(`${comparacion[1]}-${url.searchParams.get('con')}`);
      return responder(200, COMPARACION_MARTA);
    }
    const caso = new RegExp(`^${base}/casos/(\\d+)/evolucion$`).exec(camino);
    if (caso) {
      const casoId = Number(caso[1]);
      api.casosLeidos.push(casoId);
      if (casoId === EVOLUCION_MARTA.casoId) {
        return responder(200, EVOLUCION_MARTA);
      }
      if (casoId === EVOLUCION_LUCAS.casoId) {
        return responder(200, EVOLUCION_LUCAS);
      }
      // Los casos cerrados de Marta: datos cortos, como el de Lucas.
      const cerrado = PERSONA_MARTA.casos!.find((c) => c.casoId === casoId);
      return responder(200, {
        ...EVOLUCION_LUCAS,
        casoId,
        numeroCaso: cerrado?.numeroCaso,
        diagnosticoPresuntivo: cerrado?.diagnostico,
        estadoCaso: 'CERRADO',
        paraHoy: { items: [] },
        desdeLaUltimaSesion: null,
      });
    }
    return ruta.fallback();
  });

  return api;
}
