import { Injectable, Signal, computed, effect, inject, signal, untracked } from '@angular/core';

import { ContratacionService } from '../../api/generated/api/contratacion.service';
import { ContratacionResponse } from '../../api/generated/model/contratacion-response';
import { SessionService } from './session.service';
import { TenantContextStore } from './tenant-context.store';

/** Servicio que un centro contrata (contrato 0.178.0). */
export type ServicioContratable = 'KINESIOLOGIA' | 'ACTIVIDADES';

/** Lo que la franja del shell necesita para avisar del cobro mensual. */
export interface AvisoDeCobro {
  readonly situacion: 'POR_VENCER' | 'EN_GRACIA' | 'SOLO_LECTURA';
  /** Instante hasta el que esta pagado. */
  readonly venceEl: string;
  /** Instante en que se cierra el acceso si no paga. */
  readonly cierreEl: string | null;
  readonly diasParaVencer: number;
}

/** Milisegundos de un dia, para contar los que le quedan a la prueba. */
const UN_DIA = 86_400_000;

/**
 * Lo que el centro activo tiene contratado (18/11/2026): plan, servicios, IA y prueba gratis.
 *
 * <p>Decide que se ve, no que se puede hacer: el servidor responde 409 `feature-not-available` a
 * una operacion de un servicio no contratado. Por eso, si la lectura falla, se muestra todo (como
 * {@link FuncionesIaStore}): esconder pantallas por un error de red dejaria al centro sin su
 * propio sistema.
 *
 * <p>Se relee al cambiar de contexto o de sesion, para que no quede la contratacion de otro centro.
 */
@Injectable({ providedIn: 'root' })
export class ContratacionStore {
  private readonly api = inject(ContratacionService);
  private readonly tenant = inject(TenantContextStore);
  private readonly session = inject(SessionService);

  private readonly actual = signal<ContratacionResponse | null>(null);
  private readonly fallo = signal(false);

  readonly contratacion: Signal<ContratacionResponse | null> = this.actual.asReadonly();

  /** Si la prueba gratis sigue corriendo, los dias que le quedan (redondeado hacia arriba). */
  readonly diasDePrueba = computed<number | null>(() => {
    const c = this.actual();
    if (c?.estado !== 'PRUEBA' || !c.pruebaHasta || c.soloLectura) {
      return null;
    }
    return Math.max(0, Math.ceil((Date.parse(c.pruebaHasta) - Date.now()) / UN_DIA));
  });

  /** El centro tiene el debito automatico autorizado (contrato 0.212.0): paga solo cada mes. */
  readonly debitoAutorizado = computed(() => this.actual()?.debitoAutomatico === 'AUTORIZADO');

  /** La prueba termino y el centro quedo en solo lectura. */
  readonly pruebaVencida = computed(
    () => this.actual()?.estado === 'PRUEBA' && this.actual()?.soloLectura === true,
  );

  /**
   * El aviso del cobro mensual que el centro tiene que ver (contrato 0.191.0): por vencer (15 dias
   * o menos), vencida en gracia o en solo lectura por falta de pago. `null` si esta al dia, sin
   * control de cobro o todavia no se leyo. `SIN_ACCESO` no llega aca: ese centro no entra.
   */
  readonly avisoDeCobro = computed<AvisoDeCobro | null>(() => {
    const c = this.actual();
    const situacion = c?.situacionDeCobro;
    if (
      (situacion !== 'POR_VENCER' && situacion !== 'EN_GRACIA' && situacion !== 'SOLO_LECTURA') ||
      !c?.pagadoHasta
    ) {
      return null;
    }
    // Con el debito autorizado el cobro cae solo al vencer: no se avisa "por vencer" (decision del 01/12).
    if (situacion === 'POR_VENCER' && this.debitoAutorizado()) {
      return null;
    }
    return {
      situacion,
      venceEl: c.pagadoHasta,
      cierreEl: c.cierreEl ?? null,
      diasParaVencer: Math.max(0, Math.ceil((Date.parse(c.pagadoHasta) - Date.now()) / UN_DIA)),
    };
  });

  constructor() {
    effect(() => {
      this.tenant.contextEpoch();
      this.session.estado();
      // En la recarga de la pagina el contexto es provisorio hasta rehidratar los nombres (y con
      // ellos si el centro esta sin acceso): se espera a que termine para leer una sola vez.
      if (this.session.restaurando()) {
        return;
      }
      untracked(() => this.recargar());
    });
  }

  /** `true` si el servicio esta contratado, o si todavia no se sabe o no se pudo leer. */
  tiene(servicio: ServicioContratable): boolean {
    const c = this.actual();
    if (this.fallo() || c === null) {
      return true;
    }
    return (c.servicios as readonly string[]).includes(servicio);
  }

  /**
   * `true` si el centro dejó el servicio y sus pantallas quedan en solo lectura (26/11/2026): se
   * ven en el menú y el servidor rechaza las escrituras.
   */
  enLectura(servicio: ServicioContratable): boolean {
    const c = this.actual();
    return ((c?.serviciosEnLectura ?? []) as readonly string[]).includes(servicio);
  }

  recargar(): void {
    const orgId = this.tenant.organizationId();
    this.actual.set(null);
    this.fallo.set(false);
    if (orgId === null || this.tenant.soloPago() || this.session.estado() !== 'activa') {
      return;
    }
    this.api.getContratacionDeOrganizacion({ orgId }).subscribe({
      next: (contratacion) => {
        if (this.tenant.organizationId() === orgId) {
          this.actual.set(contratacion);
        }
      },
      error: () => {
        if (this.tenant.organizationId() === orgId) {
          this.fallo.set(true);
        }
      },
    });
  }
}
