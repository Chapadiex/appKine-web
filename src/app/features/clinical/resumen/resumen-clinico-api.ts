import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of, switchMap } from 'rxjs';

import { AkineHttpError } from '../../../core/interceptors/error.interceptor';
import { EvolucionDelPacienteApi } from '../evolucion/evolucion-del-paciente-api';
import { ErrorHistoria, traducirErrorHistoria } from '../models/historia-errors';
import { HistoriaClinicaApi } from '../services/historia-clinica-api';
import {
  DatosDelResumen,
  antecedentesDelResumen,
  casoActivoDelResumen,
  casoEnTratamiento,
  casosAnteriores,
  itemsParaHoy,
} from './armado-del-resumen';

/** Lo que el resumen clínico puede estar mostrando. */
export type EstadoDelResumen =
  | { readonly tipo: 'cargando' }
  /** El servidor pide el motivo de acceso o lo niega: la tarjeta es una línea con enlace a la historia. */
  | { readonly tipo: 'acceso-con-motivo' }
  | { readonly tipo: 'error'; readonly error: ErrorHistoria }
  | { readonly tipo: 'lista'; readonly datos: DatosDelResumen };

const VACIO: DatosDelResumen = {
  caso: null,
  itemsParaHoy: [],
  antecedentes: [],
  casosAnteriores: [],
};

/**
 * Las lecturas del Resumen del paciente (vista profesional). Todas son clínicas y van SIN motivo
 * de acceso: si el servidor lo exige o niega el acceso, el resumen se reemplaza por una línea con
 * enlace a la historia, que es donde se pide el motivo (nunca se abre el diálogo desde acá).
 *
 * <p>Orden: la historia de la persona (trae los antecedentes), sus casos con el resumen de cada
 * uno y, del caso en tratamiento, su evolución y sus actividades.
 */
@Injectable({ providedIn: 'root' })
export class ResumenClinicoApi {
  private readonly historias = inject(HistoriaClinicaApi);
  private readonly evolucion = inject(EvolucionDelPacienteApi);

  cargar(personaId: number, consultorioId: number): Observable<EstadoDelResumen> {
    return this.historias.ver(personaId, null).pipe(
      switchMap((historia) => {
        if (historia.id === undefined) {
          return of<EstadoDelResumen>({ tipo: 'lista', datos: VACIO });
        }
        return this.evolucion.deLaPersona(consultorioId, historia.id, null).pipe(
          switchMap((persona) => {
            const casos = persona.casos ?? [];
            const activo = casoEnTratamiento(casos);
            const armar = (
              caso: DatosDelResumen['caso'],
              evolucion: Parameters<typeof itemsParaHoy>[0],
            ): EstadoDelResumen => ({
              tipo: 'lista',
              datos: {
                caso,
                itemsParaHoy: itemsParaHoy(evolucion, personaId),
                antecedentes: antecedentesDelResumen(historia.antecedentes),
                casosAnteriores: casosAnteriores(casos, personaId),
              },
            });
            if (activo?.casoId === undefined) {
              return of(armar(null, null));
            }
            const casoId = activo.casoId;
            return forkJoin({
              evolucion: this.evolucion.delCaso(consultorioId, casoId, null),
              // Las actividades solo dicen «Meta · nombre» cuando aún no tienen valores: si la
              // lectura falla, la cifra queda en «Sin metas cargadas» y el resumen sigue.
              actividades: this.evolucion
                .actividadesDelCaso(consultorioId, casoId, null)
                .pipe(catchError(() => of([]))),
            }).pipe(
              map(({ evolucion, actividades }) =>
                armar(casoActivoDelResumen(activo, evolucion, actividades, personaId), evolucion),
              ),
            );
          }),
          catchError((error: unknown) => of(estadoDeError(error, 'evolucion'))),
        );
      }),
      catchError((error: unknown) => of(estadoDeError(error, 'historia'))),
    );
  }
}

function estadoDeError(error: unknown, que: 'historia' | 'evolucion'): EstadoDelResumen {
  // La persona todavía no tiene historia: no hay nada clínico que mostrar, pero tampoco es un error.
  if (que === 'historia' && traducirErrorHistoria(error, 'historia').causa === 'sin-historia') {
    return { tipo: 'lista', datos: VACIO };
  }
  // La historia ya se leyó: un 404 de la evolución es la pestaña apagada en el despliegue.
  if (que === 'evolucion' && error instanceof AkineHttpError && error.status === 404) {
    return {
      tipo: 'error',
      error: {
        causa: 'otro',
        mensaje: 'La evolución no está habilitada en este centro.',
      },
    };
  }
  const traducido = traducirErrorHistoria(error, que === 'historia' ? 'historia' : 'otro');
  if (traducido.causa === 'requiere-justificacion' || traducido.causa === 'sin-permiso') {
    return { tipo: 'acceso-con-motivo' };
  }
  return { tipo: 'error', error: traducido };
}
