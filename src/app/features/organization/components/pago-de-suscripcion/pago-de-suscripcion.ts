import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Subscription, timer } from 'rxjs';

import { ContratacionService } from '../../../../api/generated/api/contratacion.service';
import { CotizacionResponse } from '../../../../api/generated/model/cotizacion-response';
import { LineaResponseConceptoEnum } from '../../../../api/generated/model/linea-response';
import {
  IntentoDePagoResponse,
  IntentoDePagoResponseEstadoEnum,
} from '../../../../api/generated/model/intento-de-pago-response';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import { ContratacionStore } from '../../../../core/services/contratacion.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';

/** Query param con el que Mercado Pago devuelve al usuario: el intento (`referencia`). */
export const PARAM_PAGO = 'pago';

export const MESES_RAPIDOS: readonly number[] = [1, 3, 6, 12];
export const TEXTO_SIN_PAGO_EN_LINEA = 'El pago en línea no está disponible; comunicate con AKINE';

const INTERVALO_MS = 3000;
const LIMITE_MS = 60_000;

const PESOS = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' });

const CONCEPTO: Readonly<Record<string, string>> = {
  [LineaResponseConceptoEnum.PLAN]: 'Plan',
  [LineaResponseConceptoEnum.SEGUNDO_SERVICIO]: 'Segundo servicio',
  [LineaResponseConceptoEnum.ADICIONAL]: 'Adicional',
};

/** Estados desde los que el intento ya no cambia solo: se deja de consultar. */
const TERMINALES: ReadonlySet<string> = new Set([
  IntentoDePagoResponseEstadoEnum.APROBADO,
  IntentoDePagoResponseEstadoEnum.RECHAZADO,
  IntentoDePagoResponseEstadoEnum.VENCIDO,
  IntentoDePagoResponseEstadoEnum.DEVUELTO,
]);

/**
 * Pago de la suscripcion con Mercado Pago Checkout Pro (27/11/2026, contrato 0.200.0): elegir los
 * meses, ver el desglose que cotiza el servidor (el cliente nunca manda montos) y pasar a pagar.
 * Al volver con `?pago=<referencia>` consulta el estado real del intento y nunca el `status` de la
 * URL, que cualquiera puede editar. Si el servidor responde 404 (interruptor apagado) el bloque no
 * se muestra. Lo ve quien tiene `tenant:update` (lo decide la pantalla).
 */
@Component({
  selector: 'app-pago-de-suscripcion',
  imports: [DatePipe, Alerta],
  templateUrl: './pago-de-suscripcion.html',
  styleUrl: './pago-de-suscripcion.css',
})
export class PagoDeSuscripcion {
  readonly orgId = input.required<number>();

  private readonly api = inject(ContratacionService);
  private readonly ruta = inject(ActivatedRoute);
  private readonly contratacion = inject(ContratacionStore);

  protected readonly mesesRapidos = MESES_RAPIDOS;
  protected readonly textoSinPago = TEXTO_SIN_PAGO_EN_LINEA;

  /** `false` cuando el pago en linea esta apagado en el despliegue (404): no se muestra nada. */
  protected readonly disponible = signal(true);
  /** Sin precios cargados o pago no admitido para el centro. */
  protected readonly sinPrecios = signal(false);
  protected readonly meses = signal(1);
  protected readonly cotizacion = signal<CotizacionResponse | null>(null);
  protected readonly cotizando = signal(false);
  protected readonly pagando = signal(false);
  protected readonly error = signal<string | null>(null);

  /** Intento al que volvio el usuario, o `null`. */
  protected readonly intento = signal<IntentoDePagoResponse | null>(null);
  /** Se agoto el minuto de consulta sin un estado definitivo. */
  protected readonly confirmando = signal(false);
  protected readonly historial = signal<readonly IntentoDePagoResponse[]>([]);

  protected readonly lineas = computed(() =>
    (this.cotizacion()?.desglose ?? []).map((l) => ({
      etiqueta: `${CONCEPTO[l.concepto ?? ''] ?? 'Concepto'}${l.codigo ? ' · ' + l.codigo : ''}`,
      importe: this.pesos(l.mensual),
    })),
  );

  protected readonly pagadoHasta = computed(() => this.contratacion.contratacion()?.pagadoHasta);

  /** Clave de la operacion en curso: se reutiliza en el reintento del mismo clic. */
  private clave: string | null = null;
  private sondeo: Subscription | null = null;

  constructor() {
    effect(() => {
      this.orgId();
      this.cotizar();
      this.cargarHistorial();
    });

    const referencia = this.ruta.snapshot.queryParamMap.get(PARAM_PAGO);
    if (referencia) {
      this.seguir(referencia);
    }
    inject(DestroyRef).onDestroy(() => this.sondeo?.unsubscribe());
  }

  protected pesos(valor: number | undefined): string {
    return PESOS.format(valor ?? 0);
  }

  protected elegir(meses: number): void {
    const valor = Math.min(12, Math.max(1, Math.trunc(Number(meses)) || 1));
    if (valor === this.meses()) return;
    this.meses.set(valor);
    // Otra cantidad es otra operacion: no puede reutilizar la clave de la anterior.
    this.clave = null;
    this.cotizar();
  }

  protected pagar(): void {
    if (this.pagando()) return;
    this.pagando.set(true);
    this.error.set(null);
    this.clave ??= crypto.randomUUID();
    this.api
      .crearPagoDeSuscripcion({
        orgId: this.orgId(),
        idempotencyKey: this.clave,
        crearPagoRequest: { meses: this.meses() },
      })
      .subscribe({
        next: (r) => {
          this.clave = null;
          if (r.initPoint) {
            window.location.assign(r.initPoint);
          } else {
            this.pagando.set(false);
            this.error.set('No pudimos iniciar el pago. Probá de nuevo.');
          }
        },
        error: (e: unknown) => {
          this.pagando.set(false);
          this.error.set(this.mensajeDeError(e));
        },
      });
  }

  /** Vuelve a pagar tras un rechazo: otro clic, otra clave. */
  protected reintentar(): void {
    this.intento.set(null);
    this.confirmando.set(false);
    this.clave = null;
  }

  private cotizar(): void {
    this.cotizando.set(true);
    this.api.cotizarSuscripcion({ orgId: this.orgId(), meses: this.meses() }).subscribe({
      next: (c) => {
        this.cotizando.set(false);
        this.sinPrecios.set(false);
        this.cotizacion.set(c);
      },
      error: (e: unknown) => {
        this.cotizando.set(false);
        this.cotizacion.set(null);
        if (e instanceof AkineHttpError && e.status === 404) {
          this.disponible.set(false);
        } else if (
          e instanceof AkineHttpError &&
          (e.problemType === 'precio-no-definido' || e.problemType === 'pago-no-admitido')
        ) {
          this.sinPrecios.set(true);
        } else {
          this.error.set(this.mensajeDeError(e));
        }
      },
    });
  }

  private cargarHistorial(): void {
    this.api.listarPagosDeSuscripcion({ orgId: this.orgId() }).subscribe({
      next: (lista) => this.historial.set(lista),
      error: () => this.historial.set([]),
    });
  }

  /** Consulta cada 3 s hasta un estado definitivo o hasta un minuto. */
  private seguir(referencia: string): void {
    const inicio = Date.now();
    const vencido = () => Date.now() - inicio >= LIMITE_MS;
    this.sondeo = timer(0, INTERVALO_MS).subscribe(() => {
      this.api.verPagoDeSuscripcion({ orgId: this.orgId(), intentoId: referencia }).subscribe({
        next: (i) => {
          this.intento.set(i);
          if (TERMINALES.has(i.estado ?? '')) {
            this.sondeo?.unsubscribe();
            this.confirmando.set(false);
            this.contratacion.recargar();
            this.cargarHistorial();
          } else if (vencido()) {
            this.sondeo?.unsubscribe();
            this.confirmando.set(true);
          }
        },
        error: () => {
          if (vencido()) {
            this.sondeo?.unsubscribe();
            this.confirmando.set(true);
          }
        },
      });
    });
  }

  private mensajeDeError(e: unknown): string {
    if (e instanceof AkineHttpError) {
      if (e.problemType === 'precio-no-definido' || e.problemType === 'pago-no-admitido') {
        return TEXTO_SIN_PAGO_EN_LINEA;
      }
      if (e.problemType === 'pago-no-disponible') {
        return 'Mercado Pago no respondió. Probá de nuevo en unos minutos.';
      }
      if (e.status === 404) {
        return 'Solo el administrador del centro puede pagar la suscripción.';
      }
      return e.message;
    }
    return 'No pudimos completar la operación.';
  }
}
