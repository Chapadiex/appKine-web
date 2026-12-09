import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Observable, Subscription } from 'rxjs';

import { ServicioDeIADelCentroService } from '../../../../api/generated/api/servicio-de-ia-del-centro.service';
import { PruebaDeClave } from '../../../../api/generated/model/prueba-de-clave';
import { ServicioDeIa } from '../../../../api/generated/model/servicio-de-ia';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import {
  BarraDeUso,
  porcentajeEntero,
} from '../../../../shared/components/barra-de-uso/barra-de-uso';
import { Icono } from '../../../../shared/components/icono/icono';
import { formatearCupo, formatearDolares } from '../../../../shared/utils/dolares';
import { formatearInstante } from '../../../../shared/utils/instantes';
import { diaYMes, mesSiguiente, nombreDelMes } from '../../../../shared/utils/meses';
import { mensajeDeError } from '../../../../core/models/mensaje-de-error';

type Resultado = PruebaDeClave['resultado'];

/** Que falló y que hay que hacer, por cada resultado de la prueba (el detalle del servidor va aparte). */
const FALLAS: Readonly<Record<string, { titulo: string; paso: string }>> = {
  RECHAZADA: {
    titulo: 'Anthropic no acepta la clave',
    paso: 'Puede haber sido borrada o desactivada en Claude Console. Creá una clave nueva y tocá «Cambiar clave».',
  },
  SIN_MODELO: {
    titulo: 'La clave no tiene acceso al modelo del asistente',
    paso: 'Revisá en Claude Console que la cuenta tenga acceso al modelo y crédito, o creá una clave nueva con «Cambiar clave».',
  },
  SIN_RESPUESTA: {
    titulo: 'No pudimos hablar con Anthropic',
    paso: 'Puede ser un corte momentáneo o falta de crédito en la cuenta. Revisá Claude Console → Billing y volvé a tocar «Probar».',
  },
};

/**
 * Organizacion → Inteligencia artificial → Servicio de IA (contrato 0.220.0): quien presta la IA del
 * centro. La define el plan: INTEGRADA (la plataforma), PROPIA (el centro carga su clave de
 * Anthropic) o NINGUNA.
 *
 * <p><b>La clave nunca vuelve del servidor</b>: despues de guardarla se ven sus ultimos cuatro
 * caracteres, y solo el ORG_ADMIN (el backend no manda esos datos a otros roles). El campo es de
 * tipo contraseña, sin autocompletar ni corrector, y se vacia al enviar (salga bien o mal).
 *
 * <p>Cupo y consumo del mes (contrato 0.224.0): con IA integrada los ve cualquier miembro (% usado,
 * dólares, consultas que quedan, hasta cuándo alcanza y los avisos al 80 % y al 100 %); con cuenta
 * propia, solo el ORG_ADMIN y solo el estimado. El centro no pide más cupo: lo amplía AKINE. Sin
 * permiso (403) no se muestra nada.
 */
@Component({
  selector: 'app-servicio-de-ia',
  imports: [ReactiveFormsModule, RouterLink, Alerta, BarraDeUso, Icono],
  templateUrl: './servicio-de-ia.html',
  styleUrl: './servicio-de-ia.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ServicioDeIaDelCentro {
  private readonly api = inject(ServicioDeIADelCentroService);
  private readonly tenant = inject(TenantContextStore);
  private readonly avisos = inject(AvisosStore);
  private readonly destroyRef = inject(DestroyRef);
  private lectura?: Subscription;

  protected readonly estado = signal<'cargando' | 'listo' | 'oculto' | 'error'>('cargando');
  protected readonly servicio = signal<ServicioDeIa | null>(null);
  protected readonly ocupado = signal<'guardando' | 'probando' | 'borrando' | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly prueba = signal<PruebaDeClave | null>(null);
  /** Con una clave cargada, el campo se abre solo para cambiarla. */
  protected readonly reemplazando = signal(false);
  /** Desconectar pide una segunda confirmacion: el asistente deja de funcionar. */
  protected readonly confirmandoBorrado = signal(false);

  protected readonly nivel = computed(() => this.servicio()?.nivelIa ?? null);
  protected readonly clave = computed(() => this.servicio()?.clave ?? null);
  protected readonly consumo = computed(() => this.servicio()?.consumo ?? null);
  protected readonly mesDelConsumo = computed(() => nombreDelMes(this.consumo()?.mes ?? ''));
  protected readonly mesDeRenovacion = computed(() => mesSiguiente(this.consumo()?.mes ?? ''));
  protected readonly porcentajeTexto = computed(() =>
    porcentajeEntero(this.consumo()?.porcentajeDelCupo).toLocaleString('es-AR'),
  );
  protected readonly alcanzaHasta = computed(() =>
    diaYMes(this.consumo()?.fechaEstimadaDeAgotamiento),
  );
  protected readonly dolares = formatearDolares;
  protected readonly cupo = formatearCupo;
  protected readonly mostrarFormulario = computed(
    () => this.clave() === null || this.reemplazando(),
  );
  protected readonly falla = computed(() => {
    const p = this.prueba();
    return p !== null && p.resultado !== 'VALIDA'
      ? (FALLAS[p.resultado as Resultado] ?? FALLAS['SIN_RESPUESTA'])
      : null;
  });
  /** El estado en una palabra; solo afirma lo que se sabe (la ultima prueba de esta sesion). */
  protected readonly marca = computed<{ texto: string; tono: 'activa' | 'suspendida' }>(() => {
    const c = this.clave();
    if (c === null) {
      return { texto: 'Sin conectar', tono: 'suspendida' };
    }
    if (!c.utilizable || this.falla() !== null) {
      return { texto: 'No funciona', tono: 'suspendida' };
    }
    return this.prueba()?.resultado === 'VALIDA'
      ? { texto: 'Funcionando', tono: 'activa' }
      : { texto: 'Conectada', tono: 'activa' };
  });

  protected readonly campoClave = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.pattern(/\S/), Validators.maxLength(300)],
  });

  constructor() {
    effect(() => {
      this.tenant.contextEpoch();
      untracked(() => {
        this.reemplazando.set(false);
        this.confirmandoBorrado.set(false);
        this.prueba.set(null);
        this.error.set(null);
        this.servicio.set(null);
        this.ocupado.set(null);
        this.campoClave.reset();
        this.cargar();
      });
    });
  }

  protected cargar(): void {
    const orgId = this.tenant.organizationId();
    // La lectura se corta si llega otra más nueva o al destruir; las escrituras, nunca.
    this.lectura?.unsubscribe();
    this.error.set(null);
    if (orgId === null) {
      this.estado.set('oculto');
      return;
    }
    this.estado.set('cargando');
    this.lectura = this.delContextoActual(this.api.getServicioDeIa({ orgId }))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (servicio) => {
          this.servicio.set(servicio);
          this.estado.set('listo');
        },
        error: (error: unknown) => {
          if (error instanceof AkineHttpError && error.status === 403) {
            this.estado.set('oculto');
          } else {
            this.error.set(mensajeDeError(error));
            this.estado.set('error');
          }
        },
      });
  }

  protected guardarClave(evento?: Event): void {
    evento?.preventDefault();
    const orgId = this.tenant.organizationId();
    if (orgId === null || this.ocupado() !== null) {
      return;
    }
    if (this.campoClave.invalid) {
      this.campoClave.markAsTouched();
      return;
    }
    const clave = this.campoClave.value.trim();
    // Se vacia antes de que vuelva la respuesta: la clave no queda en el formulario.
    this.campoClave.reset();
    this.ocupado.set('guardando');
    this.error.set(null);
    this.prueba.set(null);
    this.delContextoActual(
      this.api.cargarClaveDeAnthropic({ orgId, cargarClaveDeAnthropic: { clave } }),
    ).subscribe({
      next: (servicio) => {
        this.servicio.set(servicio);
        this.ocupado.set(null);
        this.reemplazando.set(false);
        this.avisos.exito('Clave verificada y guardada');
      },
      error: (error: unknown) => {
        this.ocupado.set(null);
        this.error.set(mensajeDeError(error));
      },
    });
  }

  protected probar(): void {
    const orgId = this.tenant.organizationId();
    if (orgId === null || this.ocupado() !== null) {
      return;
    }
    this.ocupado.set('probando');
    this.error.set(null);
    this.prueba.set(null);
    this.delContextoActual(this.api.probarClaveDeAnthropic({ orgId })).subscribe({
      next: (prueba) => {
        this.prueba.set(prueba);
        this.ocupado.set(null);
      },
      error: (error: unknown) => {
        this.ocupado.set(null);
        this.error.set(mensajeDeError(error));
      },
    });
  }

  protected desconectar(): void {
    const orgId = this.tenant.organizationId();
    if (orgId === null || this.ocupado() !== null) {
      return;
    }
    this.ocupado.set('borrando');
    this.error.set(null);
    this.prueba.set(null);
    this.delContextoActual(this.api.borrarClaveDeAnthropic({ orgId })).subscribe({
      next: (servicio) => {
        this.servicio.set(servicio);
        this.ocupado.set(null);
        this.confirmandoBorrado.set(false);
        this.avisos.exito('Cuenta desconectada: el asistente no funciona hasta cargar otra clave');
      },
      error: (error: unknown) => {
        this.ocupado.set(null);
        this.error.set(mensajeDeError(error));
      },
    });
  }

  protected cancelarReemplazo(): void {
    this.reemplazando.set(false);
    this.campoClave.reset();
  }

  protected fechaYHora(instante: string | undefined): string {
    return formatearInstante(instante) ?? '';
  }

  /** Descarta la respuesta de un pedido que salio con otro centro elegido. */
  private delContextoActual<T>(pedido: Observable<T>): Observable<T> {
    const epoca = this.tenant.contextEpoch();
    const vigente = (): boolean => this.tenant.contextEpoch() === epoca;
    return new Observable<T>((destino) =>
      pedido.subscribe({
        next: (valor) => vigente() && destino.next(valor),
        error: (error: unknown) => vigente() && destino.error(error),
        complete: () => destino.complete(),
      }),
    );
  }
}
