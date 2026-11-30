import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';

import { RecepcionDelCentroService } from '../../../../api/generated/api/recepcion-del-centro.service';
import {
  PoliticaDeRecepcion,
  PoliticaDeRecepcionCobroPrevioEnum,
} from '../../../../api/generated/model/politica-de-recepcion';
import { UpdatePoliticaDeRecepcionRequestCobroPrevioEnum } from '../../../../api/generated/model/update-politica-de-recepcion-request';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import {
  ETIQUETA_PESTANAS_DE_ORGANIZACION,
  pestanasDeOrganizacion,
} from '../../../../core/models/pestanas-de-organizacion';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import {
  OpcionEnTarjeta,
  OpcionesEnTarjetas,
} from '../../../../shared/components/opciones-en-tarjetas/opciones-en-tarjetas';
import { Pestanas } from '../../../../shared/components/pestanas/pestanas';

/** Las tres respuestas a "¿Cobrás antes de atender?", en el orden en que se leen. */
const OPCIONES: readonly OpcionEnTarjeta[] = [
  {
    valor: PoliticaDeRecepcionCobroPrevioEnum.APAGADO,
    etiqueta: 'No',
    descripcion: 'La recepción no pide el cobro.',
  },
  {
    valor: PoliticaDeRecepcionCobroPrevioEnum.AVISO,
    etiqueta: 'Avisar',
    descripcion: 'La recepción muestra lo que falta cobrar y deja seguir.',
  },
  {
    valor: PoliticaDeRecepcionCobroPrevioEnum.OBLIGATORIO,
    etiqueta: 'Obligatorio',
    descripcion:
      'Sin el cobro no se pasa a la sala de espera. Quien administra la sede puede autorizar ' +
      'una excepción con motivo.',
  },
];

/**
 * Organización → Recepción: si el centro cobra antes de atender (contrato 0.202.0).
 *
 * <p>Una sola decisión, para todas las sedes y servicios. Se guarda con la versión leída: si otra
 * persona la cambió mientras tanto (409 `concurrent-modification`), se vuelve a leer y se avisa.
 */
@Component({
  selector: 'app-recepcion-page',
  imports: [CabeceraDePagina, Pestanas, Ayuda, Alerta, OpcionesEnTarjetas, ReactiveFormsModule],
  templateUrl: './recepcion-page.html',
  styleUrls: ['../../organization.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecepcionPage {
  protected readonly pestanasDeOrganizacion = pestanasDeOrganizacion(inject(PermissionsStore));
  protected readonly etiquetaDePestanasDeOrganizacion = ETIQUETA_PESTANAS_DE_ORGANIZACION;
  protected readonly opciones = OPCIONES;

  private readonly api = inject(RecepcionDelCentroService);
  private readonly tenant = inject(TenantContextStore);
  private readonly avisos = inject(AvisosStore);

  protected readonly estado = signal<'cargando' | 'listo' | 'error'>('cargando');
  protected readonly mensajeDeCarga = signal('');
  protected readonly guardando = signal(false);
  protected readonly errorAlGuardar = signal<{
    readonly cambio: boolean;
    readonly mensaje: string;
  } | null>(null);

  private readonly politica = signal<PoliticaDeRecepcion | null>(null);

  protected readonly cobroPrevio = new FormControl<string>('', { nonNullable: true });
  private readonly elegido = toSignal(this.cobroPrevio.valueChanges, { initialValue: '' });

  protected readonly sinCambios = computed(
    () => this.politica() === null || this.elegido() === this.politica()?.cobroPrevio,
  );

  constructor() {
    effect(() => {
      this.tenant.contextEpoch();
      untracked(() => {
        this.errorAlGuardar.set(null);
        this.guardando.set(false);
        this.cargar();
      });
    });
  }

  protected cargar(): void {
    const orgId = this.tenant.organizationId();
    if (orgId === null) {
      return;
    }
    this.estado.set('cargando');
    this.delContextoActual(this.api.getPoliticaDeRecepcion({ orgId })).subscribe({
      next: (politica) => {
        this.adoptar(politica);
        this.estado.set('listo');
      },
      error: (error: unknown) => {
        this.mensajeDeCarga.set(mensajeDe(error));
        this.estado.set('error');
      },
    });
  }

  protected guardar(): void {
    const orgId = this.tenant.organizationId();
    const actual = this.politica();
    if (orgId === null || actual === null || this.guardando() || this.sinCambios()) {
      return;
    }
    this.guardando.set(true);
    this.errorAlGuardar.set(null);
    this.delContextoActual(
      this.api.updatePoliticaDeRecepcion({
        orgId,
        updatePoliticaDeRecepcionRequest: {
          cobroPrevio: this.cobroPrevio.value as UpdatePoliticaDeRecepcionRequestCobroPrevioEnum,
          version: actual.version,
        },
      }),
    ).subscribe({
      next: (politica) => {
        this.guardando.set(false);
        this.adoptar(politica);
        this.avisos.exito('Guardamos cómo cobra la recepción');
      },
      error: (error: unknown) => {
        this.guardando.set(false);
        const cambio =
          error instanceof AkineHttpError && error.problemType === 'concurrent-modification';
        this.errorAlGuardar.set({
          cambio,
          mensaje: cambio
            ? 'Otra persona cambió esta opción mientras la mirabas. Te mostramos lo que quedó guardado: revisalo y, si hace falta, volvé a elegir.'
            : mensajeDe(error),
        });
        if (cambio) {
          this.releerTrasConflicto(orgId);
        }
      },
    });
  }

  /** Tras un 409: trae lo guardado sin tapar el aviso que explica qué pasó. */
  private releerTrasConflicto(orgId: number): void {
    this.delContextoActual(this.api.getPoliticaDeRecepcion({ orgId })).subscribe({
      next: (politica) => this.adoptar(politica),
      error: () => undefined,
    });
  }

  private adoptar(politica: PoliticaDeRecepcion): void {
    this.politica.set(politica);
    this.cobroPrevio.setValue(politica.cobroPrevio);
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

function mensajeDe(error: unknown): string {
  return error instanceof AkineHttpError ? error.mensaje : 'Volvé a intentar en un momento.';
}
