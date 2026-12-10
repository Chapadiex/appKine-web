import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ActividadesDelCasoService } from '../../../api/generated/api/actividades-del-caso.service';
import { EvolucionDelCasoService } from '../../../api/generated/api/evolucion-del-caso.service';
import { EvolucionDelPacienteService } from '../../../api/generated/api/evolucion-del-paciente.service';
import { ActividadDelCasoResponse } from '../../../api/generated/model/actividad-del-caso-response';
import { EvolucionDeEpisodiosResponse } from '../../../api/generated/model/evolucion-de-episodios-response';
import { EvolucionDeLaPersonaResponse } from '../../../api/generated/model/evolucion-de-la-persona-response';
import { EvolucionDelCasoResponse } from '../../../api/generated/model/evolucion-del-caso-response';
import { Justificacion, motivoDeAcceso } from '../services/historia-clinica-api';

/**
 * Único punto de la pestaña «Evolución» del paciente que habla con la API (contrato 0.238.0).
 *
 * <p>Las tres lecturas son contenido clínico: viajan con el motivo de la visita, igual que la
 * historia y el caso. Con la pestaña apagada en el despliegue el servidor responde 404.
 */
@Injectable({ providedIn: 'root' })
export class EvolucionDelPacienteApi {
  private readonly caso = inject(EvolucionDelCasoService);
  private readonly paciente = inject(EvolucionDelPacienteService);
  private readonly actividades = inject(ActividadesDelCasoService);

  /** Los casos de la historia, con su resumen: chips, historial y comparación. */
  deLaPersona(
    consultorioId: number,
    historiaClinicaId: number,
    justificacion: Justificacion,
  ): Observable<EvolucionDeLaPersonaResponse> {
    return this.paciente.verEvolucionDeLaPersona({
      consultorioId,
      historiaClinicaId,
      ...motivoDeAcceso(justificacion),
    });
  }

  /** La evolución de un caso: lo que se dibuja para el problema elegido. */
  delCaso(
    consultorioId: number,
    casoId: number,
    justificacion: Justificacion,
  ): Observable<EvolucionDelCasoResponse> {
    return this.caso.verEvolucionDelCaso({
      consultorioId,
      casoId,
      ...motivoDeAcceso(justificacion),
    });
  }

  /** El caso contra otro de la misma historia, alineados por número de sesión. */
  comparar(
    consultorioId: number,
    casoId: number,
    con: number,
    justificacion: Justificacion,
  ): Observable<EvolucionDeEpisodiosResponse> {
    return this.paciente.compararEpisodios({
      consultorioId,
      casoId,
      con,
      ...motivoDeAcceso(justificacion),
    });
  }

  /**
   * Las actividades vivas del caso. La evolución solo trae las que tienen algún valor en sesiones
   * cerradas: esta lectura distingue «sin actividades» de «actividades sin valores todavía».
   */
  actividadesDelCaso(
    consultorioId: number,
    casoId: number,
    justificacion: Justificacion,
  ): Observable<ActividadDelCasoResponse[]> {
    return this.actividades.listarActividadesDelCaso({
      consultorioId,
      casoId,
      ...motivoDeAcceso(justificacion),
    });
  }
}
