import { Page, Route } from '@playwright/test';

import { PERSONA_CON_PERFIL, instalarApiDeTurnos } from './agenda-simulada';

/**
 * API simulada de «Datos declarados» con dictado de la ficha, para el E2E del estado «por confirmar»
 * (09/12/2026). Corre sin backend: la sesión y los permisos salen del harness de turnos (el mismo
 * camino de producción, sin tocar stores) y acá se simula lo de la ficha.
 *
 * <p>Lo que es real: el navegador, el router, los guards, el cliente generado, los interceptores, la
 * barra de dictado, la unión de las dos vías y la pantalla entera. Lo sintético es la HTTP, y el
 * micrófono, que es el falso de Chromium (`--use-fake-device-for-media-stream`). No prueba que el
 * backend devuelva de verdad esos ítems: eso lo fijan los tests de `appKine-api`.
 */

export const PERSONA_ID = PERSONA_CON_PERFIL.id;

/** Un ítem de la respuesta de `POST .../dictado/fichas`. */
export interface ItemSimulado {
  readonly campo: string;
  readonly valor: string;
  readonly origen?: 'MODELO' | 'SIN_UBICAR' | 'NEGADO';
  readonly cita?: string;
  readonly tipo?: string;
  /** Solo en `DETALLE_ACTIVIDAD` (contrato 0.237.0). */
  readonly vecesPorSemana?: number;
}

interface AntecedenteSimulado {
  readonly id: number;
  readonly tipo: string;
  readonly descripcion: string;
  readonly codigo?: string;
  readonly vigente: true;
  readonly origen: 'DECLARADO';
}

export class ApiDeLaFicha {
  /** Lo que «transcribe» el servidor la próxima vez que se dicta. */
  texto = '';
  /** Lo que contesta el modelo; `null` simula que no responde (503). */
  items: readonly ItemSimulado[] | null = [];

  readonly textosRecibidos: string[] = [];
  readonly pedidosDeFicha: string[] = [];
  readonly fichasGuardadas: Record<string, unknown>[] = [];
  readonly antecedentes: AntecedenteSimulado[] = [];
  private ficha: Record<string, unknown> | null = null;
  private proximoId = 700;

  datos(): unknown {
    return {
      antecedentes: [...this.antecedentes],
      adjuntos: [],
      historiaClinicaId: 9,
      ...(this.ficha ? { ficha: this.ficha } : {}),
    };
  }

  guardarFicha(pedido: Record<string, unknown>): unknown {
    this.fichasGuardadas.push(pedido);
    this.ficha = {
      origen: 'DECLARADO',
      ...pedido,
      ocupacionNombre: pedido['ocupacionId'] === 1 ? 'Docente' : undefined,
      version: ((this.ficha?.['version'] as number | undefined) ?? 0) + 1,
    };
    return this.ficha;
  }

  agregarAntecedente(pedido: Record<string, unknown>): unknown {
    const nuevo: AntecedenteSimulado = {
      id: this.proximoId++,
      tipo: String(pedido['tipo']),
      descripcion: String(pedido['descripcion']),
      ...(pedido['codigo'] ? { codigo: String(pedido['codigo']) } : {}),
      vigente: true,
      origen: 'DECLARADO',
    };
    this.antecedentes.push(nuevo);
    return nuevo;
  }
}

/** Deja la sesión activa con el permiso de declarar y de dictar, y simula lo de la ficha. */
export async function instalarApiDeLaFicha(page: Page): Promise<ApiDeLaFicha> {
  const turnos = await instalarApiDeTurnos(page);
  turnos.permisos = ['tenant:read', 'paciente:read', 'hc:declarar', 'dictado:use'];
  const api = new ApiDeLaFicha();

  await page.route('**/api/v1/**', async (ruta: Route) => {
    const peticion = ruta.request();
    const camino = new URL(peticion.url()).pathname;
    const metodo = peticion.method();
    const cuerpo = () => JSON.parse(peticion.postData() ?? '{}') as Record<string, unknown>;
    const responder = (status: number, body: unknown) =>
      ruta.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

    if (camino === `/api/v1/personas/${PERSONA_ID}` && metodo === 'GET') {
      return responder(200, PERSONA_CON_PERFIL);
    }
    if (camino === `/api/v1/personas/${PERSONA_ID}/datos-declarados` && metodo === 'GET') {
      return responder(200, api.datos());
    }
    if (camino === `/api/v1/personas/${PERSONA_ID}/datos-declarados/ficha` && metodo === 'PUT') {
      return responder(200, api.guardarFicha(cuerpo()));
    }
    if (camino.endsWith('/datos-declarados/antecedentes') && metodo === 'POST') {
      return responder(201, api.agregarAntecedente(cuerpo()));
    }
    const baja = /\/datos-declarados\/antecedentes\/(\d+)\/baja$/.exec(camino);
    if (baja && metodo === 'POST') {
      const i = api.antecedentes.findIndex((a) => a.id === Number(baja[1]));
      if (i >= 0) {
        api.antecedentes.splice(i, 1);
      }
      return ruta.fulfill({ status: 204 });
    }
    if (camino === '/api/v1/ocupaciones' && metodo === 'GET') {
      return responder(200, [{ id: 1, nombre: 'Docente' }]);
    }
    if (camino.endsWith('/dictado/transcripciones') && metodo === 'POST') {
      return responder(200, { texto: api.texto });
    }
    if (camino.endsWith('/dictado/fichas') && metodo === 'POST') {
      api.pedidosDeFicha.push(String(cuerpo()['texto']));
      if (api.items === null) {
        return responder(503, {
          type: 'https://akine.app/problems/dictado-no-disponible',
          title: 'Dictado no disponible',
          status: 503,
          detail: 'El servicio de IA no responde.',
        });
      }
      return responder(200, {
        items: api.items.map((i) => ({ origen: 'MODELO', ...i })),
      });
    }
    return ruta.fallback();
  });

  return api;
}
