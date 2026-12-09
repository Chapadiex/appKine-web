import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { LiquidacionConSaldo } from '../../../../api/generated/model/liquidacion-con-saldo';
import { RegistrarIngresoDeFinanciadorMedioEnum } from '../../../../api/generated/model/registrar-ingreso-de-financiador';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { nuevaClaveDeIntento } from '../../../../shared/utils/clave-de-intento';
import { medioEnPalabras } from '../../models/etiquetas-de-cobro';
import { importeEnPalabras } from '../../models/etiquetas-de-obligacion';
import {
  MEDIOS_DE_PAGO_DE_FINANCIADOR,
  destinoDelPago,
  estadoDePresentacionEnPalabras,
  fechaIsoEnPalabras,
} from '../../models/etiquetas-de-presentacion';
import { traducirErrorPresentacion } from '../../models/presentacion-errors';
import { PresentacionesApi } from '../../services/presentaciones-api';

function enCentavos(valor: number): number {
  return Math.round(valor * 100);
}

/**
 * El ingreso de una obra social repartido entre sus liquidaciones con saldo (RQ-LIQ-01): se marca
 * qué liquidaciones paga, cuánto a cada una, el medio y la fecha. Lo usan el estado de cuenta del
 * financiador y la pantalla de Movimientos; quien lo usa recarga lo suyo al recibir `registrado`.
 */
@Component({
  selector: 'app-reparto-de-ingreso',
  imports: [Alerta, RouterLink],
  templateUrl: './reparto-de-ingreso.html',
  styleUrls: ['../../billing.css', '../../economia.css', './reparto-de-ingreso.css'],
})
export class RepartoDeIngreso {
  private readonly api = inject(PresentacionesApi);
  private readonly tenant = inject(TenantContextStore);
  private readonly dia = inject(DiaDeLaSede);
  private readonly avisos = inject(AvisosStore);

  readonly financiadorId = input.required<number | null>();
  readonly liquidaciones = input.required<readonly LiquidacionConSaldo[]>();
  readonly registrado = output<void>();

  protected readonly fecha = fechaIsoEnPalabras;
  protected readonly medioEnPalabras = medioEnPalabras;
  protected readonly estadoEnPalabras = estadoDePresentacionEnPalabras;
  protected readonly destinoDelPago = destinoDelPago;
  protected readonly medios = MEDIOS_DE_PAGO_DE_FINANCIADOR;

  protected readonly imputaciones = signal<ReadonlyMap<number, number>>(new Map());
  protected readonly medio = signal<string>(RegistrarIngresoDeFinanciadorMedioEnum.TRANSFERENCIA);
  protected readonly fechaPago = signal(this.dia.hoy());
  protected readonly comprobante = signal('');
  protected readonly registrando = signal(false);
  /** Segundo paso: resumen del ingreso y recién «Confirmar» lo registra (09/12/2026). */
  protected readonly confirmando = signal(false);
  protected readonly errorDelIngreso = signal('');
  private claveDelIngreso = nuevaClaveDeIntento();

  private readonly sedeId = computed(() => this.tenant.consultorioId());
  protected readonly hayDeOtraSede = computed(() =>
    this.liquidaciones().some((l) => !this.esDeEstaSede(l)),
  );

  protected readonly totalDelIngreso = computed(() => {
    let centavos = 0;
    for (const importe of this.imputaciones().values()) {
      centavos += enCentavos(importe);
    }
    return centavos / 100;
  });

  protected readonly faltante = computed(() => {
    const imputaciones = this.imputaciones();
    if (imputaciones.size === 0) {
      return 'Marcá a qué liquidaciones corresponde el ingreso.';
    }
    for (const liquidacion of this.liquidaciones()) {
      const importe = imputaciones.get(liquidacion.presentacionId ?? 0);
      if (importe === undefined) {
        continue;
      }
      if (!Number.isFinite(importe) || importe <= 0) {
        return `Falta el importe de la liquidación N.º ${liquidacion.numero}.`;
      }
      if (enCentavos(importe) > enCentavos(liquidacion.saldo ?? 0)) {
        return `A la liquidación N.º ${liquidacion.numero} no se le puede imputar más que su saldo.`;
      }
    }
    if (this.fechaPago() === '') {
      return 'Falta la fecha del pago.';
    }
    return '';
  });

  constructor() {
    // Lista nueva (otra obra social o la misma recargada): lo marcado ya no corresponde.
    effect(() => {
      this.liquidaciones();
      this.imputaciones.set(new Map());
    });
  }

  protected esDeEstaSede(liquidacion: LiquidacionConSaldo): boolean {
    return liquidacion.consultorioId === this.sedeId();
  }

  protected marcada(liquidacion: LiquidacionConSaldo): boolean {
    return this.imputaciones().has(liquidacion.presentacionId ?? 0);
  }

  protected imputado(liquidacion: LiquidacionConSaldo): number | '' {
    const importe = this.imputaciones().get(liquidacion.presentacionId ?? 0);
    return importe === undefined || !Number.isFinite(importe) ? '' : importe;
  }

  protected alternar(liquidacion: LiquidacionConSaldo, marcar: boolean): void {
    const nuevas = new Map(this.imputaciones());
    const id = liquidacion.presentacionId ?? 0;
    if (marcar) {
      nuevas.set(id, liquidacion.saldo ?? 0);
    } else {
      nuevas.delete(id);
    }
    this.imputaciones.set(nuevas);
    this.errorDelIngreso.set('');
  }

  protected cambiarImputado(liquidacion: LiquidacionConSaldo, valor: string): void {
    const nuevas = new Map(this.imputaciones());
    nuevas.set(liquidacion.presentacionId ?? 0, valor.trim() === '' ? Number.NaN : Number(valor));
    this.imputaciones.set(nuevas);
    this.errorDelIngreso.set('');
  }

  protected registrarIngreso(evento: Event): void {
    evento.preventDefault();
    const consultorioId = this.sedeId();
    const financiadorId = this.financiadorId();
    if (
      consultorioId === null ||
      financiadorId === null ||
      this.registrando() ||
      this.faltante() !== ''
    ) {
      return;
    }
    if (!this.confirmando()) {
      this.confirmando.set(true);
      return;
    }
    const comprobante = this.comprobante().trim();
    const total = this.totalDelIngreso();
    this.registrando.set(true);
    this.errorDelIngreso.set('');
    this.api
      .registrarIngreso(consultorioId, financiadorId, {
        importe: total,
        medio: this.medio() as RegistrarIngresoDeFinanciadorMedioEnum,
        fechaPago: this.fechaPago(),
        referencia: comprobante === '' ? undefined : comprobante,
        idempotencyKey: this.claveDelIngreso,
        imputaciones: [...this.imputaciones()].map(([presentacionId, importe]) => ({
          presentacionId,
          importe,
        })),
      })
      .subscribe({
        next: (ingreso) => {
          this.registrando.set(false);
          this.confirmando.set(false);
          this.claveDelIngreso = nuevaClaveDeIntento();
          this.comprobante.set('');
          const partes = ingreso.pagos?.length ?? 0;
          this.avisos.exito('Ingreso registrado', {
            descripcion:
              `${this.importe(total)} en ` +
              (partes === 1 ? '1 liquidación' : `${partes} liquidaciones`) +
              '. Cada sesión queda paga al cerrar su liquidación.',
          });
          this.registrado.emit();
        },
        error: (error: unknown) => {
          this.registrando.set(false);
          this.confirmando.set(false);
          this.errorDelIngreso.set(traducirErrorPresentacion(error).mensaje);
        },
      });
  }

  protected importe(valor: number | undefined): string {
    return importeEnPalabras(valor, 'ARS');
  }

  protected antiguedad(dias: number | undefined): string {
    const n = dias ?? 0;
    return n === 0 ? 'hoy' : n === 1 ? 'hace 1 día' : `hace ${n} días`;
  }
}
