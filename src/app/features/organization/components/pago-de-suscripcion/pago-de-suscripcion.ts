import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  HostListener,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import {
  EMPTY,
  Subject,
  catchError,
  exhaustMap,
  finalize,
  switchMap,
  takeUntil,
  takeWhile,
  timer,
} from 'rxjs';

import { PagosService } from '../../../../api/generated/api/pagos.service';
import { CotizacionResponse } from '../../../../api/generated/model/cotizacion-response';
import {
  IntentoDePagoResponse,
  IntentoDePagoResponseEstadoEnum,
} from '../../../../api/generated/model/intento-de-pago-response';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import { ContratacionStore } from '../../../../core/services/contratacion.store';
import { SessionService } from '../../../../core/services/session.service';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { PagoAutomatico } from '../pago-automatico/pago-automatico';
import { nuevaClaveDeIntento } from '../../../../shared/utils/clave-de-intento';
import { esInitPointDeMercadoPago } from '../../../../shared/utils/init-point-de-mercado-pago';

/** Query param con el que Mercado Pago devuelve al usuario: el intento (`referencia`). */
export const PARAM_PAGO = 'pago';

export const MESES_RAPIDOS: readonly number[] = [1, 3, 6, 12];
export const TEXTO_SIN_PAGO_EN_LINEA = 'El pago en línea no está disponible; comunicate con AKINE';

const INTERVALO_MS = 3000;
const LIMITE_MS = 60_000;

const PESOS = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' });
const DOLARES_ENTEROS = new Intl.NumberFormat('es-AR', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});
const DOLARES_CON_CENTAVOS = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'USD' });

/** Mismos nombres que Plataforma → Precios y la landing (28/11/2026). */
const NOMBRE_DE_PLAN: Readonly<Record<string, string>> = {
  BASE: 'Inicial',
  CRECIMIENTO: 'Consultorio',
  RED: 'Centro',
};

const NOMBRE_DE_COMBINACION: Readonly<Record<string, string>> = {
  ACTIVIDADES: 'Actividades y clases',
  KINESIOLOGIA: 'Kinesiología',
  AMBOS: 'Ambos servicios',
};

/**
 * El renglón del desglose con nombres para la persona, nunca el código del servidor: "Plan
 * Consultorio · Ambos servicios" para el plan, "Inteligencia artificial" para el adicional.
 */
export function etiquetaDeLinea(
  concepto: string | undefined,
  codigo: string | undefined,
  servicios?: string,
): string {
  if (concepto === 'PLAN') {
    const nombre = NOMBRE_DE_PLAN[codigo ?? ''] ?? codigo;
    const plan = nombre ? `Plan ${nombre}` : 'Plan';
    const combinacion = servicios ? NOMBRE_DE_COMBINACION[servicios] : undefined;
    return combinacion ? `${plan} · ${combinacion}` : plan;
  }
  if (concepto === 'ADICIONAL') {
    if (codigo === 'IA') return 'Inteligencia artificial';
    if (codigo === 'IA_PROPIA') return 'Inteligencia artificial con su key';
    return `Adicional${codigo ? ' · ' + codigo : ''}`;
  }
  return 'Concepto';
}

const ESTADO: Readonly<Record<string, string>> = {
  [IntentoDePagoResponseEstadoEnum.CREADO]: 'Creado',
  [IntentoDePagoResponseEstadoEnum.PENDIENTE]: 'Pendiente',
  [IntentoDePagoResponseEstadoEnum.APROBADO]: 'Aprobado',
  [IntentoDePagoResponseEstadoEnum.RECHAZADO]: 'Rechazado',
  [IntentoDePagoResponseEstadoEnum.VENCIDO]: 'Vencido',
  [IntentoDePagoResponseEstadoEnum.A_REVISAR]: 'En revisión',
  [IntentoDePagoResponseEstadoEnum.DEVUELTO]: 'Devuelto',
};

/**
 * Estados desde los que el intento ya no cambia solo: se deja de consultar. `RECHAZADO` no está: un
 * reintento con otra tarjeta sobre la misma preferencia todavía puede aprobarse (diseño §15.1), así
 * que se sigue consultando hasta el minuto.
 */
const TERMINALES: ReadonlySet<string> = new Set([
  IntentoDePagoResponseEstadoEnum.APROBADO,
  IntentoDePagoResponseEstadoEnum.A_REVISAR,
  IntentoDePagoResponseEstadoEnum.VENCIDO,
  IntentoDePagoResponseEstadoEnum.DEVUELTO,
]);

/** Intentos que no llegaron a pagarse: no van al historial del centro. */
const SIN_COMPLETAR: ReadonlySet<string> = new Set([
  IntentoDePagoResponseEstadoEnum.CREADO,
  IntentoDePagoResponseEstadoEnum.VENCIDO,
]);

const TEXTO_ACREDITANDO = 'Todavía estamos acreditando el acceso. Probá de nuevo en unos segundos.';

/**
 * Pago de la suscripcion con Mercado Pago Checkout Pro (27/11/2026, contrato 0.200.0): elegir los
 * meses, ver el desglose que cotiza el servidor (el cliente nunca manda montos) y pasar a pagar.
 * Al volver con `?pago=<referencia>` consulta el estado real del intento y nunca el `status` de la
 * URL, que cualquiera puede editar. Si el servidor responde 404 (interruptor apagado) el bloque no
 * se muestra. Lo ve quien tiene `tenant:update` (lo decide la pantalla).
 *
 * <p>En modo solo pago (centro sin acceso por falta de pago) no lee nada fuera de las rutas de
 * pago, y tras la aprobacion ofrece volver a entrar al centro.
 */
@Component({
  selector: 'app-pago-de-suscripcion',
  imports: [DatePipe, Alerta, PagoAutomatico],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pago-de-suscripcion.html',
  styleUrl: './pago-de-suscripcion.css',
})
export class PagoDeSuscripcion {
  readonly orgId = input.required<number>();

  private readonly api = inject(PagosService);
  private readonly ruta = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly session = inject(SessionService);
  private readonly tenant = inject(TenantContextStore);
  private readonly contratacion = inject(ContratacionStore);
  private readonly destruccion = inject(DestroyRef);

  protected readonly mesesRapidos = MESES_RAPIDOS;
  protected readonly textoSinPago = TEXTO_SIN_PAGO_EN_LINEA;
  protected readonly soloPago = this.tenant.soloPago;

  /** `false` cuando el pago en linea esta apagado en el despliegue (404): no se muestra nada. */
  protected readonly disponible = signal(true);
  /** Sin precios cargados o pago no admitido para el centro. */
  protected readonly sinPrecios = signal(false);
  protected readonly meses = signal(1);
  protected readonly cotizacion = signal<CotizacionResponse | null>(null);
  protected readonly cotizando = signal(false);
  protected readonly pagando = signal(false);
  protected readonly entrando = signal(false);
  protected readonly error = signal<string | null>(null);
  /** La ultima cotizacion fallo por una causa que se puede reintentar. */
  protected readonly cotizacionFallida = signal(false);

  /** Intento al que volvio el usuario, o `null`. */
  protected readonly intento = signal<IntentoDePagoResponse | null>(null);
  /** Se esta consultando el intento al que volvio el usuario. */
  protected readonly siguiendo = signal(false);
  /** Se agoto el minuto de consulta sin un estado definitivo. */
  protected readonly confirmando = signal(false);
  /** La referencia de la URL no corresponde a ningun pago de este centro. */
  protected readonly referenciaInvalida = signal(false);
  protected readonly historial = signal<readonly IntentoDePagoResponse[]>([]);

  protected readonly lineas = computed(() =>
    (this.cotizacion()?.desglose ?? []).map((l) => ({
      etiqueta: etiquetaDeLinea(l.concepto, l.codigo, l.servicios ?? undefined),
      importe: this.dolares(l.mensualUsd),
    })),
  );

  /** Pesos por dólar con que se cobra, y desde cuándo rige (para mostrarlo junto al total). */
  protected readonly tipoDeCambio = computed(() => {
    const c = this.cotizacion();
    return c?.arsPorUsd == null
      ? null
      : { arsPorUsd: this.pesos(Number(c.arsPorUsd)), desde: c.tipoDeCambioDesde };
  });

  /** Estado del debito automatico que informa la tarjeta (contrato 0.211.0). */
  protected readonly estadoDebito = signal('NINGUNO');
  /** Con el debito autorizado no se ofrece el pago por periodo (el servidor responde 409). */
  protected readonly debitoAutorizado = computed(() => this.estadoDebito() === 'AUTORIZADO');
  /** Un mes en pesos al tipo de cambio de la cotizacion vigente, para la tarjeta del debito. */
  protected readonly montoMensualEstimado = computed(() => {
    const c = this.cotizacion();
    return c?.mensualUsd == null || c.arsPorUsd == null
      ? null
      : Math.round(Number(c.mensualUsd) * Number(c.arsPorUsd) * 100) / 100;
  });

  protected readonly pagadoHasta = computed(() => this.contratacion.contratacion()?.pagadoHasta);

  /** Clave de la operacion en curso: se reutiliza en el reintento del mismo clic. */
  private clave: string | null = null;
  /** Numero de la ultima cotizacion pedida: una respuesta de otra se descarta. */
  private ultimaCotizacion = 0;
  private destruido = false;
  /** Corta el seguimiento del intento al que volvio el usuario (al reintentar). */
  private readonly pararSeguimiento = new Subject<void>();

  constructor() {
    effect(() => {
      this.orgId();
      // Sin `untracked`, leer `meses()` dentro de `cotizar` volveria a disparar este efecto.
      untracked(() => {
        this.cotizar();
        this.cargarHistorial();
      });
    });

    this.destruccion.onDestroy(() => (this.destruido = true));
    const referencia = this.ruta.snapshot.queryParamMap.get(PARAM_PAGO);
    if (referencia) {
      this.seguir(referencia);
    }
  }

  /** Volver con "atras" desde Mercado Pago restaura la pagina con `pagando` colgado. */
  @HostListener('window:pageshow', ['$event'])
  protected alMostrarPagina(evento: PageTransitionEvent): void {
    if (evento.persisted) {
      this.pagando.set(false);
    }
  }

  protected pesos(valor: number | undefined): string {
    return PESOS.format(valor ?? 0);
  }

  protected dolares(valor: number | undefined): string {
    const v = valor ?? 0;
    return (Number.isInteger(v) ? DOLARES_ENTEROS : DOLARES_CON_CENTAVOS).format(v);
  }

  protected etiquetaDeEstado(estado: string | undefined): string {
    return ESTADO[estado ?? ''] ?? '';
  }

  /** Campo libre de meses: siempre escribe de vuelta el valor acotado a 1..12. */
  protected alCambiarLibre(evento: Event): void {
    const campo = evento.target as HTMLInputElement;
    const valor = this.elegir(campo.valueAsNumber);
    campo.value = String(valor);
  }

  protected elegir(meses: number): number {
    const valor = Math.min(12, Math.max(1, Math.trunc(Number(meses)) || 1));
    if (valor !== this.meses()) {
      this.meses.set(valor);
      // Otra cantidad es otra operacion: no reutiliza la clave ni se paga con el total anterior.
      this.clave = null;
      this.cotizacion.set(null);
      this.cotizar();
    }
    return valor;
  }

  protected pagar(): void {
    const cotizada = this.cotizacion();
    if (this.pagando() || cotizada === null || cotizada.meses !== this.meses()) return;
    this.pagando.set(true);
    this.error.set(null);
    this.clave ??= nuevaClaveDeIntento();
    this.api
      .crearPagoDeSuscripcion({
        orgId: this.orgId(),
        idempotencyKey: this.clave,
        crearPagoRequest: { meses: this.meses() },
      })
      .subscribe({
        next: (r) => {
          this.clave = null;
          if (esInitPointDeMercadoPago(r.initPoint)) {
            window.location.assign(r.initPoint);
          } else {
            this.pagando.set(false);
            this.error.set(TEXTO_SIN_PAGO_EN_LINEA);
          }
        },
        error: (e: unknown) => {
          this.pagando.set(false);
          this.error.set(this.mensajeDeError(e));
        },
      });
  }

  /** Vuelve a pagar tras un rechazo: otro clic, otra clave, y deja de seguir el intento viejo. */
  protected reintentar(): void {
    this.pararSeguimiento.next();
    this.intento.set(null);
    this.confirmando.set(false);
    this.clave = null;
  }

  /** La cotizacion fallo por otra causa (red, servidor): se puede volver a pedir. */
  protected reintentarCotizacion(): void {
    this.error.set(null);
    this.cotizar();
  }

  /**
   * Tras aprobarse el pago de un centro sin acceso: relee los contextos y vuelve a elegir el
   * centro, que ya no viene `sinAcceso` si el acceso se acredito.
   */
  protected entrarAlCentro(): void {
    const contexto = this.tenant.context();
    const consultorioId = contexto?.consultorioId;
    if (contexto === null || consultorioId === undefined || this.entrando()) {
      return;
    }
    this.entrando.set(true);
    this.error.set(null);
    this.session
      .cargarContextos()
      .pipe(
        switchMap(() => this.session.seleccionarContexto(contexto.organizationId, consultorioId)),
      )
      .subscribe({
        next: () => {
          this.entrando.set(false);
          if (this.tenant.soloPago()) {
            this.error.set(TEXTO_ACREDITANDO);
          } else {
            this.router.navigateByUrl('/organizacion').catch(() => undefined);
          }
        },
        error: () => {
          this.entrando.set(false);
          this.error.set(TEXTO_ACREDITANDO);
        },
      });
  }

  private cotizar(): void {
    const numero = ++this.ultimaCotizacion;
    this.cotizando.set(true);
    this.cotizacionFallida.set(false);
    this.api.cotizarSuscripcion({ orgId: this.orgId(), meses: this.meses() }).subscribe({
      next: (c) => {
        if (numero !== this.ultimaCotizacion) return;
        this.cotizando.set(false);
        this.sinPrecios.set(false);
        this.cotizacion.set(c);
      },
      error: (e: unknown) => {
        if (numero !== this.ultimaCotizacion) return;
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
          this.cotizacionFallida.set(true);
          this.error.set(this.mensajeDeError(e));
        }
      },
    });
  }

  private cargarHistorial(): void {
    this.api.listarPagosDeSuscripcion({ orgId: this.orgId() }).subscribe({
      next: (lista) => this.historial.set(lista.filter((i) => !SIN_COMPLETAR.has(i.estado ?? ''))),
      error: () => this.historial.set([]),
    });
  }

  /**
   * Consulta el intento cada 3 s, de a una por vez, hasta un estado definitivo, un 404 (referencia
   * que no es de este centro) o un minuto. Un `RECHAZADO` se muestra pero se sigue consultando: un
   * reintento con otra tarjeta puede aprobarse. Sin estado definitivo queda "estamos confirmando".
   * Con un desenlace a la vista se quita `?pago=` de la URL, para que recargar no vuelva a empezar.
   */
  private seguir(referencia: string): void {
    const parar = new Subject<void>();
    let terminal = false;
    this.siguiendo.set(true);
    timer(0, INTERVALO_MS)
      .pipe(
        exhaustMap(() =>
          this.api.verPagoDeSuscripcion({ orgId: this.orgId(), intentoId: referencia }).pipe(
            catchError((e: unknown) => {
              if (e instanceof AkineHttpError && e.status === 404) {
                this.referenciaInvalida.set(true);
                parar.next();
              }
              return EMPTY;
            }),
          ),
        ),
        takeWhile((i) => {
          this.intento.set(i);
          terminal = TERMINALES.has(i.estado ?? '');
          return !terminal;
        }, true),
        takeUntil(timer(LIMITE_MS)),
        takeUntil(parar),
        takeUntil(this.pararSeguimiento),
        takeUntilDestroyed(this.destruccion),
        finalize(() => {
          if (this.destruido) return;
          this.siguiendo.set(false);
          const rechazado = this.intento()?.estado === IntentoDePagoResponseEstadoEnum.RECHAZADO;
          if (terminal) {
            if (!this.soloPago()) this.contratacion.recargar();
            this.cargarHistorial();
          } else if (rechazado) {
            this.cargarHistorial();
          } else if (!this.referenciaInvalida()) {
            this.confirmando.set(true);
          }
          if (terminal || rechazado || this.referenciaInvalida()) {
            this.quitarReferenciaDeLaUrl();
          }
        }),
      )
      .subscribe();
  }

  private quitarReferenciaDeLaUrl(): void {
    this.router
      .navigate([], {
        queryParams: { [PARAM_PAGO]: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      })
      .catch(() => undefined);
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
