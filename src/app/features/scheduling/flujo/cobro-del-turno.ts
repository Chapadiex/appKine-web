import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';

import { MedioDeCobroMedioEnum } from '../../../api/generated/model/medio-de-cobro';
import { PrepagoDeRecepcionEstadoEnum } from '../../../api/generated/model/prepago-de-recepcion';
import { TurnoDelDia } from '../../../api/generated/model/turno-del-dia';
import { AkineHttpError } from '../../../core/interceptors/error.interceptor';
import { TenantContextStore } from '../../../core/services/tenant-context.store';
import { Alerta } from '../../../shared/components/alerta/alerta';
import {
  formatearImporte,
  leerImporte,
  reformatearImporte,
} from '../../../shared/utils/importe-en-texto';
import { importeCorto } from '../models/etiquetas-de-recepcion';
import { SchedulingApi } from '../services/scheduling-api';

/** Los medios en el orden del mostrador, del enum generado: si el backend suma uno, aparece. */
const MEDIOS: readonly { readonly valor: MedioDeCobroMedioEnum; readonly rotulo: string }[] = [
  { valor: MedioDeCobroMedioEnum.EFECTIVO, rotulo: 'Efectivo' },
  { valor: MedioDeCobroMedioEnum.TRANSFERENCIA, rotulo: 'Transferencia' },
  { valor: MedioDeCobroMedioEnum.TARJETA_DEBITO, rotulo: 'Tarjeta de débito' },
  { valor: MedioDeCobroMedioEnum.TARJETA_CREDITO, rotulo: 'Tarjeta de crédito' },
  { valor: MedioDeCobroMedioEnum.OTRO, rotulo: 'Otro' },
];

/** Lo que salió mal al cobrar, con la salida que corresponde. */
interface FalloDeCobro {
  readonly mensaje: string;
  readonly salida: 'abrir-caja' | 'cobro-completo' | 'ninguna';
}

/**
 * El cobro del turno, dentro del panel del turno (07/12/2026): lo que le toca pagar al paciente
 * por esta atención, calculado por el servidor al leer el turno (`prepago`).
 *
 * <ul>
 *   <li><b>Particular:</b> el precio del centro.</li>
 *   <li><b>Con obra social o prepaga:</b> el coseguro (precio menos lo que paga la cobertura). Se
 *       calcula al validar la cobertura en la recepción, así que si falta validarla la pantalla
 *       lo pide primero: cobrar el precio entero a quien tiene cobertura sería cobrarle de más.</li>
 *   <li><b>La cobertura paga todo:</b> no hay nada que cobrar y se dice.</li>
 * </ul>
 *
 * <p>El cobro es un anticipo atado al turno, igual que el de la recepción: al cerrar la sesión se
 * imputa solo a la deuda del paciente. Con la sesión ya cerrada la deuda existe y el cobro se hace
 * desde Pagos y saldos, que sabe imputarla.
 */
@Component({
  selector: 'app-cobro-del-turno',
  imports: [Alerta, NgTemplateOutlet, RouterLink],
  templateUrl: './cobro-del-turno.html',
  styleUrl: './flujo.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CobroDelTurno {
  private readonly api = inject(SchedulingApi);
  private readonly tenant = inject(TenantContextStore);

  /**
   * Abrir el cobro con la cobertura sin validar la valida una vez, sola: sin eso el servidor cotiza
   * como particular, y validarla es el primer paso de cobrar. Si falla, queda el botón para reintentar.
   */
  private readonly validacionAutomatica = signal(false);
  private readonly validarAlAbrir = effect(() => {
    if (this.faltaValidar() && this.puedeValidar() && !this.validacionAutomatica()) {
      this.validacionAutomatica.set(true);
      untracked(() => this.validar());
    }
  });

  readonly turno = input.required<TurnoDelDia>();
  /** Nombre de la cobertura elegida en el turno, para decir de qué es el coseguro. */
  readonly cobertura = input('');
  /** El turno no eligió cobertura y el paciente tiene obra social: se valida con esa. */
  readonly coberturaDelPaciente = input<number | null>(null);
  /** La sesión ya se cerró: la deuda existe y se cobra desde Pagos y saldos. */
  readonly atendido = input(false);
  /** Puede validar la cobertura en la recepción (gestión de turnos en la sede). */
  readonly puedeValidar = input(false);

  /** Se cobró o se validó: el panel relee el turno. */
  readonly cambio = output<string | null>();
  readonly volver = output<void>();

  protected readonly MEDIOS = MEDIOS;
  protected readonly medio = signal<MedioDeCobroMedioEnum>(MedioDeCobroMedioEnum.EFECTIVO);
  protected readonly referencia = signal('');
  protected readonly enviando = signal(false);
  /** Registrar pide confirmar: el cobro mueve la caja y no se deshace desde acá. */
  protected readonly confirmando = signal(false);
  protected readonly fallo = signal<FalloDeCobro | null>(null);

  protected readonly prepago = computed(() => this.turno().prepago);
  protected readonly cobrado = computed(
    () => this.prepago()?.estado === PrepagoDeRecepcionEstadoEnum.REGISTRADO,
  );
  protected readonly textoCobrado = computed(() =>
    importeCorto(this.prepago()?.importe, this.prepago()?.moneda),
  );

  /**
   * Tiene cobertura y la recepción todavía no la validó, o la dejó observada: el servidor cotiza
   * como particular hasta entonces. Una observada se vuelve a validar porque lo que faltaba (una
   * regla de cobertura, una autorización) puede haberse cargado después.
   */
  protected readonly faltaValidar = computed(() => {
    const estado: string | undefined = this.turno().recepcion?.estado;
    if (this.coberturaAValidar() === null) {
      return false;
    }
    if (estado === 'LLEGO') {
      return true;
    }
    // Una observada se revalida una vez, sola, si quien mira puede; si sigue observada se cobra
    // como particular, sin insistir.
    return (
      estado === 'OBSERVADA' &&
      this.puedeValidar() &&
      (!this.validacionAutomatica() || this.enviando())
    );
  });

  /** La del turno, o la del paciente si el turno se reservó sin elegirla. */
  private readonly coberturaAValidar = computed(
    () => this.turno().coberturaId ?? this.coberturaDelPaciente(),
  );

  protected readonly sugerido = computed(() => this.prepago()?.importeSugerido);
  protected readonly esCoseguro = computed(() => this.prepago()?.concepto === 'COSEGURO');

  /** La práctica de la cuenta: el servicio del turno. */
  protected readonly practica = computed(
    () => this.turno().practicaNombre || this.turno().ofertaNombre || 'Práctica',
  );
  protected readonly textoTotal = computed(() =>
    importeCorto(this.prepago()?.importeTotal, this.prepago()?.moneda),
  );
  protected readonly textoCobertura = computed(() =>
    importeCorto(this.prepago()?.importeCobertura, this.prepago()?.moneda),
  );
  /** "$ 0", para cuando la cobertura paga todo. */
  protected readonly textoCero = computed(() => importeCorto(0, this.prepago()?.moneda));

  /** El financiador y el plan, sin la marca de cobertura principal: en la cuenta no aporta. */
  protected readonly nombreCobertura = computed(() =>
    this.cobertura().replace(/\s*\(principal\)\s*$/, ''),
  );
  protected readonly textoImporte = computed(() =>
    importeCorto(this.importeValido() ?? undefined, this.prepago()?.moneda),
  );
  protected readonly rotuloMedio = computed(
    () => MEDIOS.find((m) => m.valor === this.medio())?.rotulo ?? '',
  );

  protected readonly textoSugerido = computed(() =>
    importeCorto(this.sugerido(), this.prepago()?.moneda),
  );

  /** Arranca con lo sugerido y vuelve a él si el servidor cambia el cálculo (al validar, por ejemplo). */
  protected readonly importe = linkedSignal(() => {
    const sugerido = this.sugerido();
    return sugerido === undefined ? '' : formatearImporte(sugerido);
  });
  /** Una clave por intento: otro importe es otro cobro, y un doble click el mismo. */
  private readonly clave = linkedSignal({
    source: this.sugerido,
    computation: () => crypto.randomUUID(),
  });

  protected readonly importeValido = computed(() => {
    const valor = leerImporte(this.importe());
    return valor !== null && valor > 0 ? valor : null;
  });

  protected cambiarImporte(valor: string): void {
    if (leerImporte(valor) !== leerImporte(this.importe())) {
      this.clave.set(crypto.randomUUID());
    }
    this.importe.set(valor);
    this.confirmando.set(false);
  }

  protected cambiarMedio(valor: MedioDeCobroMedioEnum): void {
    this.medio.set(valor);
    this.confirmando.set(false);
  }

  protected pedirConfirmacion(): void {
    if (this.importeValido() !== null) {
      this.fallo.set(null);
      this.confirmando.set(true);
    }
  }

  protected salirDelImporte(): void {
    this.importe.set(reformatearImporte(this.importe()));
  }

  protected rutaDeCobroCompleto(): (string | number)[] {
    return ['/pacientes', this.turno().personaId ?? 0, 'cuenta-corriente', 'cobrar'];
  }

  protected validar(): void {
    const consultorioId = this.tenant.consultorioId();
    const turno = this.turno();
    if (consultorioId === null || turno.id === undefined) {
      return;
    }
    this.enviando.set(true);
    this.fallo.set(null);
    this.api
      .validarRecepcion(consultorioId, turno.id, {
        expectedVersion: turno.recepcion?.version ?? 0,
        coberturaId: this.coberturaAValidar() ?? undefined,
      })
      .subscribe({
        next: (recepcion) => {
          this.enviando.set(false);
          this.cambio.emit(
            recepcion.estado === 'OBSERVADA'
              ? 'Cobertura observada: revisala en la recepción antes de cobrar.'
              : null,
          );
        },
        error: (error: unknown) => {
          this.enviando.set(false);
          this.fallo.set({ mensaje: mensajeDe(error), salida: 'ninguna' });
        },
      });
  }

  protected cobrar(): void {
    const consultorioId = this.tenant.consultorioId();
    const turno = this.turno();
    const importe = this.importeValido();
    if (
      consultorioId === null ||
      turno.id === undefined ||
      turno.personaId === undefined ||
      importe === null ||
      this.enviando()
    ) {
      return;
    }
    this.enviando.set(true);
    this.fallo.set(null);
    this.api
      .cobrarTurno(consultorioId, {
        personaId: turno.personaId,
        turnoId: turno.id,
        importe,
        moneda: this.prepago()?.moneda,
        medio: this.medio(),
        referencia: this.referencia().trim() || undefined,
        idempotencyKey: this.clave(),
      })
      .subscribe({
        next: () => {
          this.enviando.set(false);
          this.confirmando.set(false);
          this.clave.set(crypto.randomUUID());
          this.cambio.emit(`Cobro registrado: ${importeCorto(importe, this.prepago()?.moneda)}.`);
        },
        error: (error: unknown) => {
          this.enviando.set(false);
          this.confirmando.set(false);
          this.fallo.set(this.falloDeCobro(error));
        },
      });
  }

  private falloDeCobro(error: unknown): FalloDeCobro {
    const tipo = error instanceof AkineHttpError ? error.problemType : null;
    switch (tipo) {
      case 'caja-no-abierta':
        return {
          mensaje: 'La caja de la sede está cerrada: abrila para registrar el cobro.',
          salida: 'abrir-caja',
        };
      case 'prepago-ya-registrado':
        this.cambio.emit('Este turno ya tenía el cobro registrado.');
        return { mensaje: 'Este turno ya tenía el cobro registrado.', salida: 'ninguna' };
      case 'prepago-no-admitido':
        return {
          mensaje: 'Este cobro no se puede atar al turno. Cobralo desde Pagos y saldos.',
          salida: 'cobro-completo',
        };
      case 'idempotency-key-conflict':
        this.clave.set(crypto.randomUUID());
        return {
          mensaje: 'El cobro cambió mientras se enviaba. Confirmalo de nuevo.',
          salida: 'ninguna',
        };
      default:
        return { mensaje: mensajeDe(error), salida: 'ninguna' };
    }
  }
}

function mensajeDe(error: unknown): string {
  if (error instanceof AkineHttpError) {
    if (error.status === 403) {
      return 'No tenés permiso para hacer esto en esta sede.';
    }
    return error.detalle ?? 'No pudimos registrarlo. Probá de nuevo en un momento.';
  }
  return 'No pudimos registrarlo. Probá de nuevo en un momento.';
}
