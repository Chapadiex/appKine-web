import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of } from 'rxjs';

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

/** Una práctica habilitada en el centro (del catálogo de AKINE o propia). */
export interface PracticaDelCatalogo {
  readonly id: number;
  readonly codigo: string;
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
  private readonly ofertas = inject(ServiciosYOfertasService);

  /**
   * Las prácticas que el centro habilitó (Prácticas y clases → Prácticas), incluidas las propias
   * que no están en el catálogo de AKINE. Son las que se cobran, así que son las que llevan
   * arancel. Se leen de la sede activa: desde V86 una práctica vale en todas las sedes. Si no se
   * pueden leer, vacío: la pantalla sigue con las que ya tienen arancel.
   */
  practicasDelCentro(consultorioId: number): Observable<readonly PracticaDelCatalogo[]> {
    return this.ofertas.listOfertas({ consultorioId, estado: 'ACTIVO' }).pipe(
      map((ofertas) =>
        ofertas
          .filter((o) => o.practicaId !== undefined && o.practicaId !== null)
          .map((o) => ({
            id: o.practicaId as number,
            codigo: '',
            nombre: o.nombreComercial ?? '',
          })),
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
