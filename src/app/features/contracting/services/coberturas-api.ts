import { Injectable, inject } from '@angular/core';
import { EMPTY, Observable, catchError, expand, map, of, reduce } from 'rxjs';

import { CatalogoClinicoService } from '../../../api/generated/api/catalogo-clinico.service';
import { ServiciosYOfertasService } from '../../../api/generated/api/servicios-y-ofertas.service';

import { CoberturaFinanciadorResponse } from '../../../api/generated/model/cobertura-financiador-response';
import { CoberturaPracticaResponse } from '../../../api/generated/model/cobertura-practica-response';
import { CoberturasService } from '../../../api/generated/api/coberturas.service';
import { DefinirArancelDePracticaRequest } from '../../../api/generated/model/definir-arancel-de-practica-request';
import { OrganizacionesService } from '../../../api/generated/api/organizaciones.service';
import { ReglaCoberturaRequest } from '../../../api/generated/model/regla-cobertura-request';
import { ReglaCoberturaResponse } from '../../../api/generated/model/regla-cobertura-response';
import { SimulacionDeReglaResponse } from '../../../api/generated/model/simulacion-de-regla-response';

/** Una sede de la organización, para elegir dónde se atiende. */
export interface SedeDeCoberturas {
  readonly id: number;
  readonly nombre: string;
}

/** Lo que pide la pantalla para resolver las prácticas. Sin financiador es particular. */
export interface ConsultaDeCoberturas {
  readonly financiadorId: number | null;
  readonly planId: number | null;
  readonly consultorioId: number | null;
}

const SEDES_POR_PAGINA = 50;
const PRACTICAS_POR_PAGINA = 100;

/** Una práctica del catálogo clínico (las precargadas más las propias del centro). */
export interface PracticaDelCatalogo {
  readonly id: number;
  readonly codigo: string;
  readonly nombre: string;
}

/** Un servicio al que puede pertenecer una práctica. */
export interface ServicioDeCoberturas {
  readonly id: number;
  readonly nombre: string;
}

/**
 * La pantalla Coberturas (REQ aranceles, coberturas y coseguro). <b>Ningún importe se calcula
 * acá</b>: arancel, lo que paga la obra social y coseguro llegan del backend, que usa la misma
 * regla que el registro de la prestación.
 */
@Injectable({ providedIn: 'root' })
export class CoberturasApi {
  private readonly api = inject(CoberturasService);
  private readonly organizaciones = inject(OrganizacionesService);
  private readonly catalogo = inject(CatalogoClinicoService);
  private readonly serviciosYOfertas = inject(ServiciosYOfertasService);

  /**
   * Todas las prácticas activas del catálogo, página por página (el backend acota a 100). Si no
   * se pueden leer, vacío: la pantalla sigue con las que ya tienen arancel (02/12/2026).
   */
  practicasDelCatalogo(): Observable<readonly PracticaDelCatalogo[]> {
    const pagina = (page: number) =>
      this.catalogo.searchCatalogo({
        tipo: 'practicas',
        estado: 'ACTIVO',
        page,
        size: PRACTICAS_POR_PAGINA,
      });
    return pagina(0).pipe(
      expand((r) => ((r.page ?? 0) + 1 < (r.totalPages ?? 0) ? pagina((r.page ?? 0) + 1) : EMPTY)),
      reduce(
        (todas, r) => [
          ...todas,
          ...(r.content ?? [])
            .filter((c) => c.id !== undefined)
            .map((c) => ({ id: c.id as number, codigo: c.codigo ?? '', nombre: c.name ?? '' })),
        ],
        [] as PracticaDelCatalogo[],
      ),
      catchError(() => of([])),
    );
  }

  /** Servicios activos, para elegir a cuál pertenece una práctica la primera vez. */
  servicios(): Observable<readonly ServicioDeCoberturas[]> {
    return this.serviciosYOfertas.listServicios({ estado: 'ACTIVO' }).pipe(
      map((lista) =>
        lista
          .filter((s) => s.id !== undefined)
          .map((s) => ({ id: s.id as number, nombre: s.nombre ?? `Servicio ${s.id}` })),
      ),
      catchError(() => of([])),
    );
  }

  financiadores(): Observable<CoberturaFinanciadorResponse[]> {
    return this.api.listFinanciadoresDeCoberturas();
  }

  practicas(consulta: ConsultaDeCoberturas): Observable<CoberturaPracticaResponse[]> {
    return this.api.resolverCoberturaDePracticas({
      financiadorId: consulta.financiadorId ?? undefined,
      planId: consulta.planId ?? undefined,
      consultorioId: consulta.consultorioId ?? undefined,
    });
  }

  reglas(financiadorId: number): Observable<ReglaCoberturaResponse[]> {
    return this.api.listReglasDeCobertura({ financiadorId });
  }

  crearRegla(
    financiadorId: number,
    reglaCoberturaRequest: ReglaCoberturaRequest,
  ): Observable<ReglaCoberturaResponse> {
    return this.api.createReglaDeCobertura({ financiadorId, reglaCoberturaRequest });
  }

  editarRegla(
    financiadorId: number,
    reglaId: number,
    reglaCoberturaRequest: ReglaCoberturaRequest,
  ): Observable<ReglaCoberturaResponse> {
    return this.api.updateReglaDeCobertura({ financiadorId, reglaId, reglaCoberturaRequest });
  }

  simular(
    financiadorId: number,
    reglaCoberturaRequest: ReglaCoberturaRequest,
  ): Observable<SimulacionDeReglaResponse> {
    return this.api.simularReglaDeCobertura({ financiadorId, reglaCoberturaRequest });
  }

  definirArancel(
    practicaId: number,
    definirArancelDePracticaRequest: DefinirArancelDePracticaRequest,
  ): Observable<CoberturaPracticaResponse> {
    return this.api.definirArancelDePractica({ practicaId, definirArancelDePracticaRequest });
  }

  /**
   * Las sedes activas de la organización. Si no se pueden leer (permisos), devuelve vacío y la
   * pantalla trabaja con la sede del contexto: el selector es una comodidad, no un requisito.
   */
  sedes(orgId: number): Observable<readonly SedeDeCoberturas[]> {
    return this.organizaciones
      .listOrganizationConsultorios({ orgId, estado: 'ACTIVO', page: 0, size: SEDES_POR_PAGINA })
      .pipe(
        map((pagina) =>
          (pagina.content ?? [])
            .filter((sede) => sede.id !== undefined)
            .map((sede) => ({ id: sede.id as number, nombre: sede.name ?? `Sede ${sede.id}` })),
        ),
        catchError(() => of([])),
      );
  }
}
