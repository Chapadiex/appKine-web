import { Injectable, Signal, computed, inject, signal } from '@angular/core';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';

import { ColaboradoresService } from '../../api/generated/api/colaboradores.service';
import { OrganizacionesService } from '../../api/generated/api/organizaciones.service';
import { MembershipResponseEstadoEnum } from '../../api/generated/model/membership-response';
import { PERMISO_COLABORADOR_READ } from '../models/permisos';
import { PermissionsStore } from './permissions.store';
import { SessionService } from './session.service';
import { TenantContextStore } from './tenant-context.store';

/** Los numeros del centro que la barra lateral muestra en insignias (04/12/2026). */
export type ContadorDelCentro = 'sedes' | 'colaboradores';

interface Contadores {
  readonly clave: string;
  readonly sedes: number | null;
  readonly colaboradores: number | null;
}

/**
 * Sedes activas y colaboradores activos de la organizacion del contexto, para las insignias de
 * Configuracion. Se sella con la identidad y la organizacion: cambiar de centro o cerrar sesion
 * los invalida en el mismo tick. Un fallo deja el contador en `null` y no se dibuja.
 */
@Injectable({ providedIn: 'root' })
export class ContadoresDelCentroStore {
  private readonly organizaciones = inject(OrganizacionesService);
  private readonly colaboradoresApi = inject(ColaboradoresService);
  private readonly permisos = inject(PermissionsStore);
  private readonly session = inject(SessionService);
  private readonly tenant = inject(TenantContextStore);

  private readonly cache = signal<Contadores | null>(null);
  private enVuelo: string | null = null;

  private readonly claveActual = computed(() => {
    const org = this.tenant.organizationId();
    // Los permisos entran en la clave: si llegan despues del primer pedido, el contador de
    // colaboradores quedaba en null hasta entrar a Configuracion (04/12/2026).
    const permisos = this.permisos.cargados() ? 'p' : 'sin-p';
    return org === null ? null : `${this.session.epocaDeIdentidad()}:${org}:${permisos}`;
  });

  private readonly vigente = computed(() => {
    const cache = this.cache();
    return cache !== null && cache.clave === this.claveActual() ? cache : null;
  });

  readonly sedes: Signal<number | null> = computed(() => this.vigente()?.sedes ?? null);
  readonly colaboradores: Signal<number | null> = computed(
    () => this.vigente()?.colaboradores ?? null,
  );

  /** `true` si ya hay numeros (o fallos) para este centro y esta sesion. */
  readonly cargados: Signal<boolean> = computed(() => this.vigente() !== null);

  valor(contador: ContadorDelCentro): number | null {
    return contador === 'sedes' ? this.sedes() : this.colaboradores();
  }

  /** Vuelve a pedir los dos numeros de la organizacion del contexto. */
  refrescar(): void {
    const org = this.tenant.organizationId();
    const clave = this.claveActual();
    if (org === null || clave === null || this.enVuelo === clave) {
      return;
    }
    this.enVuelo = clave;
    forkJoin([this.pedirSedes(org), this.pedirColaboradores(org)]).subscribe(
      ([sedes, colaboradores]) => {
        if (this.enVuelo === clave) {
          this.enVuelo = null;
        }
        if (this.claveActual() === clave) {
          this.cache.set({ clave, sedes, colaboradores });
        }
      },
    );
  }

  private pedirSedes(orgId: number): Observable<number | null> {
    return this.organizaciones
      .listOrganizationConsultorios({ orgId, estado: 'ACTIVO', size: 1 })
      .pipe(
        map((pagina) => pagina.totalElements ?? null),
        catchError(() => of(null)),
      );
  }

  private pedirColaboradores(orgId: number): Observable<number | null> {
    if (!this.permisos.tiene(PERMISO_COLABORADOR_READ)) {
      return of(null);
    }
    return this.colaboradoresApi.listMemberships({ orgId, size: 200 }).pipe(
      map(
        (pagina) =>
          (pagina.content ?? []).filter((m) => m.estado === MembershipResponseEstadoEnum.ACTIVA)
            .length,
      ),
      catchError(() => of(null)),
    );
  }
}
