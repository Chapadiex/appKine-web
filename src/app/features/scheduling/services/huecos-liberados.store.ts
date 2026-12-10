import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';

import { HuecoLiberado } from '../../../api/generated/model/hueco-liberado';
import { PERMISO_TURNO_READ } from '../../../core/models/permisos';
import { FlujoDeTurnosStore } from '../../../core/services/flujo-de-turnos.store';
import { PermissionsStore } from '../../../core/services/permissions.store';
import { TenantContextStore } from '../../../core/services/tenant-context.store';
import { SchedulingApi } from './scheduling-api';

/**
 * Los horarios que se liberaron por una cancelación y le sirven a alguien de la lista de espera
 * (09/12/2026). Los calcula el backend al leer: cualquier cancelación —del panel, del portal, de una
 * serie o del lote de Bloquear agenda— aparece acá sin que nadie la avise.
 *
 * <p>Una sola lectura para toda la sección: las pestañas de la agenda muestran el contador y la
 * lista de espera la tabla. Se lee la primera vez que una pantalla de la agenda la inyecta, y se relee al cambiar de sede y cada vez que el flujo toca un turno. Si la
 * lectura falla queda vacío: el contador es un aviso, no un dato que pueda bloquear la agenda.
 */
@Injectable({ providedIn: 'root' })
export class HuecosLiberadosStore {
  private readonly api = inject(SchedulingApi);
  private readonly tenant = inject(TenantContextStore);
  private readonly permisos = inject(PermissionsStore);
  private readonly flujo = inject(FlujoDeTurnosStore);

  private readonly leidos = signal<readonly HuecoLiberado[]>([]);
  private ultimoPedido = 0;

  readonly huecos = this.leidos.asReadonly();
  readonly cantidad = computed(() => this.leidos().length);

  constructor() {
    effect(() => {
      this.tenant.contextEpoch();
      this.flujo.cambios();
      const puede = this.permisos.tiene(PERMISO_TURNO_READ);
      untracked(() => this.leer(puede));
    });
  }

  releer(): void {
    this.leer(this.permisos.tiene(PERMISO_TURNO_READ));
  }

  private leer(puede: boolean): void {
    const consultorioId = this.tenant.consultorioId();
    const pedido = ++this.ultimoPedido;
    if (consultorioId === null || !puede) {
      this.leidos.set([]);
      return;
    }
    this.api.huecosLiberados(consultorioId).subscribe({
      next: (huecos) => {
        if (pedido === this.ultimoPedido) {
          this.leidos.set(huecos);
        }
      },
      error: () => {
        if (pedido === this.ultimoPedido) {
          this.leidos.set([]);
        }
      },
    });
  }
}
