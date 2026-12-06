import { HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { AsistenteService } from '../../../api/generated/api/asistente.service';
import { ConfirmarAccion } from '../../../api/generated/model/confirmar-accion';
import { ProgresoDeConsultaResponse } from '../../../api/generated/model/progreso-de-consulta-response';
import { ResultadoDeAccion } from '../../../api/generated/model/resultado-de-accion';
import { RespuestaAsistenteResponse } from '../../../api/generated/model/respuesta-asistente-response';
import { TurnoPrevioRequest } from '../../../api/generated/model/turno-previo-request';
import { SIN_AVISO_DE_SERVICIO } from '../../../core/interceptors/error.interceptor';

/**
 * El asistente de datos de la sede, un agente con herramientas desde el contrato 0.193.0. El
 * servidor no guarda la charla: el historial (pregunta, texto respondido y personas nombradas)
 * viaja en cada pregunta.
 */
@Injectable({ providedIn: 'root' })
export class AsistenteApi {
  private readonly api = inject(AsistenteService);

  consultar(
    consultorioId: number,
    pregunta: string,
    historial: readonly TurnoPrevioRequest[],
    personaId?: number,
    rutaActual?: string,
    consultaId?: string,
  ): Observable<RespuestaAsistenteResponse> {
    return this.api.consultarAsistente({
      consultorioId,
      consultaAsistenteRequest: {
        pregunta,
        historial: [...historial],
        personaId,
        rutaActual,
        consultaId,
      },
    });
  }

  /**
   * Lo que el asistente va haciendo en una consulta en curso (contrato 0.218.0). Se pide cada
   * menos de un segundo: un 503 no levanta el aviso global, la espera sigue con sus frases.
   */
  progreso(consultorioId: number, consultaId: string): Observable<ProgresoDeConsultaResponse> {
    return this.api.getProgresoDeConsultaAsistente({ consultorioId, consultaId }, 'body', false, {
      context: new HttpContext().set(SIN_AVISO_DE_SERVICIO, true),
    });
  }

  /** Graba una acción propuesta con lo que quedó en la tarjeta. Confirmar dos veces no graba dos. */
  confirmarAccion(
    consultorioId: number,
    accionId: number,
    tarjeta: ConfirmarAccion,
  ): Observable<ResultadoDeAccion> {
    return this.api.confirmarAccionDelAsistente({
      consultorioId,
      accionId,
      confirmarAccion: tarjeta,
    });
  }

  descartarAccion(consultorioId: number, accionId: number): Observable<unknown> {
    return this.api.descartarAccionDelAsistente({ consultorioId, accionId });
  }
}
