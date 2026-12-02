import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

import { PagosService } from '../../../../api/generated/api/pagos.service';
import { DebitoAutomaticoResponse } from '../../../../api/generated/model/debito-automatico-response';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import { ContratacionStore } from '../../../../core/services/contratacion.store';
import { PerfilPropioStore } from '../../../../core/services/perfil-propio.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { nuevaClaveDeIntento } from '../../../../shared/utils/clave-de-intento';
import { esInitPointDeMercadoPago } from '../../../../shared/utils/init-point-de-mercado-pago';

/** Query param con el que Mercado Pago devuelve al usuario despues de autorizar el debito. */
export const PARAM_DEBITO = 'debito';

export const TEXTO_DEBITO = {
  activar: 'Activar pago automático',
  ajuste: 'Se ajusta con el tipo de cambio y los precios vigentes.',
  correo: 'Usá el correo de tu cuenta de Mercado Pago.',
  esperando: 'Esperando la autorización en Mercado Pago',
  cancelar: 'Cancelar pago automático',
} as const;

const PESOS = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' });

/**
 * Tarjeta del debito automatico de la suscripcion (01/12/2026, contrato 0.211.0): activarlo con el
 * correo de la cuenta de Mercado Pago, esperar la autorizacion, ver el monto y cancelarlo. El monto
 * estimado lo pasa la pantalla desde su cotizacion; el cliente nunca manda montos. Si el debito
 * automatico esta apagado en el despliegue (404 al activar) la tarjeta no se ofrece.
 *
 * <p>Emite `estado` con lo que quedo (`NINGUNO`, `PENDIENTE`, `AUTORIZADO`, `PAUSADO`) para que la
 * pantalla esconda el pago por periodo con el debito autorizado.
 */
@Component({
  selector: 'app-pago-automatico',
  imports: [DatePipe, Alerta],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pago-automatico.html',
  styleUrl: './pago-automatico.css',
})
export class PagoAutomatico {
  readonly orgId = input.required<number>();
  /** Monto mensual estimado en pesos, de la cotizacion que ya pidio la pantalla; `null` si no hay. */
  readonly montoEstimado = input<number | null>(null);
  /** Si se puede ofrecer activarlo: sin precios vigentes el servidor respondería 409. */
  readonly ofrecerAlta = input(true);
  readonly estado = output<string>();

  private readonly api = inject(PagosService);
  private readonly ruta = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly perfil = inject(PerfilPropioStore);
  private readonly contratacion = inject(ContratacionStore);

  protected readonly texto = TEXTO_DEBITO;

  /** `false` si el debito automatico no esta disponible en este despliegue. */
  protected readonly disponible = signal(true);
  protected readonly cargando = signal(true);
  protected readonly debito = signal<DebitoAutomaticoResponse | null>(null);
  protected readonly email = signal('');
  protected readonly activando = signal(false);
  protected readonly confirmandoCancelacion = signal(false);
  protected readonly cancelando = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Volvio de Mercado Pago y el debito sigue pendiente: se le dice que puede tardar. */
  protected readonly volvioSinAutorizar = signal(false);

  /** URL para retomar la autorizacion, solo si es de Mercado Pago (viene de la red). */
  protected readonly initPointSeguro = computed(() => {
    const url = this.debito()?.initPoint;
    return esInitPointDeMercadoPago(url) ? url : null;
  });

  protected readonly emailValido = computed(() =>
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.email().trim()),
  );

  private clave: string | null = null;

  constructor() {
    effect(() => {
      this.orgId();
      untracked(() => this.cargar());
    });
    // Precarga el correo del administrador cuando llega el perfil, sin pisar lo que ya escribio.
    this.perfil.asegurarCargado();
    effect(() => {
      const correo = this.perfil.perfil()?.email;
      if (correo && untracked(() => this.email()) === '') {
        this.email.set(correo);
      }
    });
  }

  protected pesos(valor: number | null | undefined): string {
    return PESOS.format(valor ?? 0);
  }

  protected alEscribirEmail(evento: Event): void {
    this.email.set((evento.target as HTMLInputElement).value);
  }

  protected activar(): void {
    if (this.activando() || !this.emailValido()) return;
    this.activando.set(true);
    this.error.set(null);
    this.clave ??= nuevaClaveDeIntento();
    this.api
      .activarDebitoAutomatico({
        orgId: this.orgId(),
        idempotencyKey: this.clave,
        activarDebitoRequest: { emailPagador: this.email().trim() },
      })
      .subscribe({
        next: (r) => {
          this.clave = null;
          if (esInitPointDeMercadoPago(r.initPoint)) {
            window.location.assign(r.initPoint!);
          } else {
            this.activando.set(false);
            this.error.set('El pago automático no está disponible; comunicate con AKINE.');
          }
        },
        error: (e: unknown) => {
          this.activando.set(false);
          // Otro clic es otra operacion: con la misma clave el servidor repetiria el fallo.
          this.clave = null;
          if (e instanceof AkineHttpError && e.status === 404) {
            this.disponible.set(false);
            return;
          }
          this.error.set(this.mensajeDeError(e));
        },
      });
  }

  protected pedirCancelacion(): void {
    this.confirmandoCancelacion.set(true);
  }

  protected volver(): void {
    this.confirmandoCancelacion.set(false);
  }

  protected cancelar(): void {
    if (this.cancelando()) return;
    this.cancelando.set(true);
    this.error.set(null);
    this.api.cancelarDebitoAutomatico({ orgId: this.orgId() }).subscribe({
      next: () => {
        this.cancelando.set(false);
        this.confirmandoCancelacion.set(false);
        this.fijar(null);
        this.contratacion.recargar();
      },
      error: (e: unknown) => {
        this.cancelando.set(false);
        this.error.set(this.mensajeDeError(e));
      },
    });
  }

  private cargar(): void {
    this.cargando.set(true);
    const volvio = this.ruta.snapshot.queryParamMap.has(PARAM_DEBITO);
    this.api.verDebitoAutomatico({ orgId: this.orgId() }).subscribe({
      next: (d) => {
        this.cargando.set(false);
        this.fijar(d);
        if (volvio) {
          this.volvioSinAutorizar.set(d.estado === 'PENDIENTE');
          if (d.estado === 'AUTORIZADO') this.contratacion.recargar();
          this.quitarReferenciaDeLaUrl();
        }
      },
      error: () => {
        // 404: sin debito vivo (o el pago en linea apagado). Se ofrece activarlo con el monto estimado.
        this.cargando.set(false);
        this.fijar(null);
        if (volvio) this.quitarReferenciaDeLaUrl();
      },
    });
  }

  private fijar(d: DebitoAutomaticoResponse | null): void {
    this.debito.set(d);
    this.estado.emit(d?.estado ?? 'NINGUNO');
  }

  private quitarReferenciaDeLaUrl(): void {
    this.router
      .navigate([], {
        queryParams: { [PARAM_DEBITO]: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      })
      .catch(() => undefined);
  }

  private mensajeDeError(e: unknown): string {
    if (e instanceof AkineHttpError) {
      switch (e.problemType) {
        case 'pago-en-curso':
        case 'debito-automatico-ya-activo':
          return e.message;
        case 'precio-no-definido':
        case 'pago-no-admitido':
          return 'El pago automático no está disponible; comunicate con AKINE.';
        case 'pago-no-disponible':
          return 'Mercado Pago no respondió. Probá de nuevo en unos minutos.';
      }
      return e.message;
    }
    return 'No pudimos completar la operación.';
  }
}
