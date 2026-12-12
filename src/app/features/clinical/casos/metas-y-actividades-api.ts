import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ActividadesDelCasoService } from '../../../api/generated/api/actividades-del-caso.service';
import { MetasDelCasoService } from '../../../api/generated/api/metas-del-caso.service';
import { ActividadDelCasoResponse } from '../../../api/generated/model/actividad-del-caso-response';
import { EditarMetaDelCasoRequest } from '../../../api/generated/model/editar-meta-del-caso-request';
import { MetaDelCasoResponse } from '../../../api/generated/model/meta-del-caso-response';
import { RegistrarMetaDelCasoRequest } from '../../../api/generated/model/registrar-meta-del-caso-request';
import { Justificacion, motivoDeAcceso } from '../services/historia-clinica-api';

/**
 * Unico punto de las metas y las actividades del caso que toca el cliente generado (0.239.0, D4).
 *
 * <p>Son contenido clinico del caso: viajan con el motivo de la visita, igual que el caso.
 */
@Injectable({ providedIn: 'root' })
export class MetasYActividadesApi {
  private readonly metas = inject(MetasDelCasoService);
  private readonly actividades = inject(ActividadesDelCasoService);

  listarMetas(
    consultorioId: number,
    casoId: number,
    justificacion: Justificacion,
  ): Observable<MetaDelCasoResponse[]> {
    return this.metas.listarMetasDelCaso({
      consultorioId,
      casoId,
      ...motivoDeAcceso(justificacion),
    });
  }

  registrarMeta(
    consultorioId: number,
    casoId: number,
    registrarMetaDelCasoRequest: RegistrarMetaDelCasoRequest,
    justificacion: Justificacion,
  ): Observable<MetaDelCasoResponse> {
    return this.metas.registrarMetaDelCaso({
      consultorioId,
      casoId,
      registrarMetaDelCasoRequest,
      ...motivoDeAcceso(justificacion),
    });
  }

  editarMeta(
    consultorioId: number,
    casoId: number,
    metaId: number,
    editarMetaDelCasoRequest: EditarMetaDelCasoRequest,
    justificacion: Justificacion,
  ): Observable<MetaDelCasoResponse> {
    return this.metas.editarMetaDelCaso({
      consultorioId,
      casoId,
      metaId,
      editarMetaDelCasoRequest,
      ...motivoDeAcceso(justificacion),
    });
  }

  sacarMeta(
    consultorioId: number,
    casoId: number,
    metaId: number,
    justificacion: Justificacion,
  ): Observable<unknown> {
    return this.metas.sacarMetaDelCaso({
      consultorioId,
      casoId,
      metaId,
      ...motivoDeAcceso(justificacion),
    });
  }

  /** Las vivas, ordenadas por `orden`. */
  listarActividades(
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

  registrarActividad(
    consultorioId: number,
    casoId: number,
    nombre: string,
    justificacion: Justificacion,
  ): Observable<ActividadDelCasoResponse> {
    return this.actividades.registrarActividadDelCaso({
      consultorioId,
      casoId,
      registrarActividadDelCasoRequest: { nombre },
      ...motivoDeAcceso(justificacion),
    });
  }

  editarActividad(
    consultorioId: number,
    casoId: number,
    actividadId: number,
    nombre: string,
    expectedVersion: number,
    justificacion: Justificacion,
  ): Observable<ActividadDelCasoResponse> {
    return this.actividades.editarActividadDelCaso({
      consultorioId,
      casoId,
      actividadId,
      editarActividadDelCasoRequest: { nombre, expectedVersion },
      ...motivoDeAcceso(justificacion),
    });
  }

  sacarActividad(
    consultorioId: number,
    casoId: number,
    actividadId: number,
    justificacion: Justificacion,
  ): Observable<unknown> {
    return this.actividades.sacarActividadDelCaso({
      consultorioId,
      casoId,
      actividadId,
      ...motivoDeAcceso(justificacion),
    });
  }
}
