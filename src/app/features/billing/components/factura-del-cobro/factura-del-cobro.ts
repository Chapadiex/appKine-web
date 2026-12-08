import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Observable } from 'rxjs';

import { FacturasService } from '../../../../api/generated/api/facturas.service';
import {
  ComprobanteFiscal,
  ComprobanteFiscalClaseEnum as Clase,
  ComprobanteFiscalEstadoEnum as Estado,
} from '../../../../api/generated/model/comprobante-fiscal';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import {
  PERMISO_CAJA_OPERATE,
  PERMISO_COBRO_REGISTER,
  PERMISO_TENANT_UPDATE,
} from '../../../../core/models/permisos';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { PanelLateral } from '../../../../shared/components/panel-lateral/panel-lateral';
import { PersonasService } from '../../../../api/generated/api/personas.service';
import { importeEnPalabras } from '../../models/etiquetas-de-obligacion';

/** Lo mismo que pide el backend (`@Email`): algo@algo, sin espacios. */
const CORREO = /^[^\s@]+@[^\s@]+$/;

type Operacion = 'facturar' | 'nota-de-credito' | 'pdf' | 'correo';

/**
 * La factura electrónica de un cobro y su nota de crédito (ARCA, fase 2), dentro del detalle del
 * comprobante en Pagos y saldos.
 *
 * <p>Se lee al abrir el detalle: el listado de cobros no trae la factura, y pedirla por cada fila
 * serían N llamadas para algo que se mira de a un cobro. Facturar pide `cobro:register`; la nota de
 * crédito, además, `caja:operate`, como la anulación del cobro. Un rechazo de ARCA no es un error
 * HTTP: vuelve la factura en `RECHAZADO` con su motivo, y el botón la reintenta.
 */
@Component({
  selector: 'app-factura-del-cobro',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Alerta, PanelLateral, RouterLink],
  templateUrl: './factura-del-cobro.html',
  styleUrl: './factura-del-cobro.css',
})
export class FacturaDelCobro {
  private readonly facturas = inject(FacturasService);
  private readonly permisos = inject(PermissionsStore);
  private readonly personas = inject(PersonasService);

  readonly consultorioId = input.required<number>();
  readonly cobroId = input.required<number>();
  readonly anulado = input(false);
  /** La persona del cobro, para mostrar el correo de su ficha al reenviar. */
  readonly personaId = input<number | null>(null);
  /** Datos del cobro para el panel de confirmación (08/12/2026). */
  readonly comprobanteNumero = input<number | undefined>(undefined);
  readonly total = input('');
  readonly cobradoEn = input('');

  /** Qué se está por emitir: se confirma en un panel lateral antes de pedirlo a ARCA. */
  protected readonly aConfirmar = signal<'facturar' | 'nota-de-credito' | null>(null);

  protected readonly comprobantes = signal<readonly ComprobanteFiscal[] | null>(null);
  protected readonly Estado = Estado;
  protected readonly ocupado = signal<Operacion | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly sinArca = signal(false);
  protected readonly enviadoA = signal<string | null>(null);

  /** El comprobante que se está por reenviar: con valor, el panel lateral está abierto. */
  protected readonly aReenviar = signal<ComprobanteFiscal | null>(null);
  /** El correo de la ficha: `undefined` mientras se busca, `null` si no tiene. */
  protected readonly correoDeLaFicha = signal<string | null | undefined>(undefined);
  protected readonly destino = signal('');
  protected readonly envioIntentado = signal(false);
  protected readonly errorEnvio = signal<string | null>(null);
  protected readonly problemaDelDestino = computed(() => {
    const valor = this.destino().trim();
    if (valor === '') {
      return this.correoDeLaFicha() ? null : 'Escribí el correo: el paciente no tiene uno cargado.';
    }
    return CORREO.test(valor) ? null : 'El correo no tiene un formato válido.';
  });

  protected readonly puedeReenviar = computed(() => this.permisos.tiene(PERMISO_COBRO_REGISTER));

  protected readonly factura = computed(
    () =>
      this.comprobantes()?.find(
        (c) => c.clase === Clase.FACTURA && c.estado !== Estado.CANCELADO,
      ) ?? null,
  );
  protected readonly notaDeCredito = computed(
    () => this.comprobantes()?.find((c) => c.clase === Clase.NOTA_DE_CREDITO) ?? null,
  );

  protected readonly puedeFacturar = computed(
    () =>
      this.permisos.tiene(PERMISO_COBRO_REGISTER) &&
      !this.anulado() &&
      this.factura()?.estado !== Estado.AUTORIZADO,
  );
  protected readonly puedeEmitirNota = computed(
    () =>
      this.permisos.tiene(PERMISO_COBRO_REGISTER) &&
      this.permisos.tiene(PERMISO_CAJA_OPERATE) &&
      this.anulado() &&
      this.factura()?.estado === Estado.AUTORIZADO &&
      this.notaDeCredito()?.estado !== Estado.AUTORIZADO,
  );
  protected readonly puedeConfigurarArca = computed(() =>
    this.permisos.tiene(PERMISO_TENANT_UPDATE),
  );

  constructor() {
    effect(() => {
      const consultorioId = this.consultorioId();
      const cobroId = this.cobroId();
      untracked(() => this.cargar(consultorioId, cobroId));
    });
  }

  protected titulo(c: ComprobanteFiscal): string {
    const clase = c.clase === Clase.NOTA_DE_CREDITO ? 'Nota de crédito' : 'Factura';
    return `${clase} ${c.letra ?? ''} ${c.numero ?? ''}`.replace(/\s+/g, ' ').trim();
  }

  protected fecha(valor: string | null | undefined): string {
    if (!valor) {
      return '';
    }
    const [anio, mes, dia] = valor.split('-');
    return `${dia}/${mes}/${anio}`;
  }

  protected pedirConfirmacion(operacion: 'facturar' | 'nota-de-credito'): void {
    this.error.set(null);
    this.aConfirmar.set(operacion);
    this.buscarCorreoDeLaFicha();
  }

  protected cerrarConfirmacion(): void {
    if (this.ocupado() === null) {
      this.aConfirmar.set(null);
    }
  }

  protected confirmar(): void {
    const operacion = this.aConfirmar();
    if (operacion === null) {
      return;
    }
    const pedido = { consultorioId: this.consultorioId(), cobroId: this.cobroId() };
    this.escribir(
      operacion,
      () =>
        operacion === 'facturar'
          ? this.facturas.facturarCobro(pedido)
          : this.facturas.emitirNotaDeCreditoDeCobro(pedido),
      () => this.aConfirmar.set(null),
    );
  }

  protected verPdf(c: ComprobanteFiscal): void {
    if (this.ocupado() !== null) {
      return;
    }
    this.ocupado.set('pdf');
    this.error.set(null);
    this.facturas
      .descargarComprobanteFiscal({ consultorioId: this.consultorioId(), comprobanteId: c.id })
      .subscribe({
        next: (pdf) => {
          this.ocupado.set(null);
          const url = URL.createObjectURL(pdf);
          const enlace = document.createElement('a');
          enlace.href = url;
          enlace.target = '_blank';
          enlace.rel = 'noopener';
          enlace.click();
          setTimeout(() => URL.revokeObjectURL(url), 60_000);
        },
        error: (falla: unknown) => {
          this.ocupado.set(null);
          this.error.set(this.mensaje(falla));
        },
      });
  }

  protected importe(c: ComprobanteFiscal): string {
    return importeEnPalabras(c.importe, c.moneda);
  }

  protected abrirReenvio(c: ComprobanteFiscal): void {
    this.aReenviar.set(c);
    this.destino.set('');
    this.envioIntentado.set(false);
    this.errorEnvio.set(null);
    this.enviadoA.set(null);
    this.buscarCorreoDeLaFicha();
  }

  private buscarCorreoDeLaFicha(): void {
    const personaId = this.personaId();
    if (personaId === null) {
      this.correoDeLaFicha.set(null);
      return;
    }
    this.correoDeLaFicha.set(undefined);
    this.personas.verPersona({ personaId }).subscribe({
      next: (persona) => this.correoDeLaFicha.set(persona.email?.trim() || null),
      error: () => this.correoDeLaFicha.set(null),
    });
  }

  protected cerrarReenvio(): void {
    if (this.ocupado() !== 'correo') {
      this.aReenviar.set(null);
    }
  }

  protected enviar(): void {
    const c = this.aReenviar();
    if (c === null || this.ocupado() !== null) {
      return;
    }
    this.envioIntentado.set(true);
    if (this.problemaDelDestino() !== null) {
      return;
    }
    const destinatario = this.destino().trim();
    this.ocupado.set('correo');
    this.errorEnvio.set(null);
    this.facturas
      .reenviarComprobanteFiscal({
        consultorioId: this.consultorioId(),
        comprobanteId: c.id,
        envioDeComprobanteRequest: destinatario ? { destinatario } : undefined,
      })
      .subscribe({
        next: (envio) => {
          this.ocupado.set(null);
          this.aReenviar.set(null);
          this.enviadoA.set(envio.destinatario);
        },
        error: (falla: unknown) => {
          this.ocupado.set(null);
          this.errorEnvio.set(this.mensaje(falla));
        },
      });
  }

  private cargar(consultorioId: number, cobroId: number): void {
    this.comprobantes.set(null);
    this.aReenviar.set(null);
    this.enviadoA.set(null);
    this.error.set(null);
    this.sinArca.set(false);
    this.facturas.listarComprobantesDeCobro({ consultorioId, cobroId }).subscribe({
      next: (lista) => this.comprobantes.set(lista),
      error: (falla: unknown) => {
        this.comprobantes.set([]);
        this.error.set(this.mensaje(falla));
      },
    });
  }

  private escribir(
    operacion: Operacion,
    llamada: () => Observable<ComprobanteFiscal[]>,
    alTerminar?: () => void,
  ): void {
    if (this.ocupado() !== null) {
      return;
    }
    this.ocupado.set(operacion);
    this.error.set(null);
    this.sinArca.set(false);
    llamada().subscribe({
      next: (lista) => {
        this.ocupado.set(null);
        this.comprobantes.set(lista);
        alTerminar?.();
      },
      error: (falla: unknown) => {
        this.ocupado.set(null);
        alTerminar?.();
        if (falla instanceof AkineHttpError && falla.problemType === 'arca-no-configurada') {
          this.sinArca.set(true);
          return;
        }
        this.error.set(this.mensaje(falla));
      },
    });
  }

  private mensaje(falla: unknown): string {
    if (falla instanceof AkineHttpError) {
      if (falla.esDeRed) {
        return 'No pudimos comunicarnos con el servidor. Revisá la conexión y probá de nuevo.';
      }
      return falla.mensaje;
    }
    return 'No pudimos completar la operación.';
  }
}
