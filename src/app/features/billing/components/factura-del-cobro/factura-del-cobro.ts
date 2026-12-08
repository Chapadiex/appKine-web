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
  imports: [Alerta, RouterLink],
  templateUrl: './factura-del-cobro.html',
  styleUrl: './factura-del-cobro.css',
})
export class FacturaDelCobro {
  private readonly facturas = inject(FacturasService);
  private readonly permisos = inject(PermissionsStore);

  readonly consultorioId = input.required<number>();
  readonly cobroId = input.required<number>();
  readonly anulado = input(false);

  protected readonly comprobantes = signal<readonly ComprobanteFiscal[] | null>(null);
  protected readonly Estado = Estado;
  protected readonly ocupado = signal<Operacion | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly sinArca = signal(false);
  protected readonly enviadoA = signal<string | null>(null);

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

  protected facturar(): void {
    this.escribir('facturar', () =>
      this.facturas.facturarCobro({ consultorioId: this.consultorioId(), cobroId: this.cobroId() }),
    );
  }

  protected emitirNotaDeCredito(): void {
    this.escribir('nota-de-credito', () =>
      this.facturas.emitirNotaDeCreditoDeCobro({
        consultorioId: this.consultorioId(),
        cobroId: this.cobroId(),
      }),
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

  protected reenviar(c: ComprobanteFiscal): void {
    if (this.ocupado() !== null) {
      return;
    }
    this.ocupado.set('correo');
    this.error.set(null);
    this.enviadoA.set(null);
    this.facturas
      .reenviarComprobanteFiscal({ consultorioId: this.consultorioId(), comprobanteId: c.id })
      .subscribe({
        next: (envio) => {
          this.ocupado.set(null);
          this.enviadoA.set(envio.destinatario);
        },
        error: (falla: unknown) => {
          this.ocupado.set(null);
          this.error.set(this.mensaje(falla));
        },
      });
  }

  private cargar(consultorioId: number, cobroId: number): void {
    this.comprobantes.set(null);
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

  private escribir(operacion: Operacion, llamada: () => Observable<ComprobanteFiscal[]>): void {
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
      },
      error: (falla: unknown) => {
        this.ocupado.set(null);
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
