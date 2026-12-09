import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

import { IAIntegradaPlataformaService } from '../../../../api/generated/api/ia-integrada-plataforma.service';
import { HistorialDeIa } from '../../../../api/generated/model/historial-de-ia';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import {
  BarraDeUso,
  porcentajeEntero,
} from '../../../../shared/components/barra-de-uso/barra-de-uso';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import {
  FILAS_POR_PAGINA_INICIAL,
  Paginacion,
} from '../../../../shared/components/paginacion/paginacion';
import { formatearCupo, formatearDolares } from '../../../../shared/utils/dolares';
import { nombreDelMes } from '../../../../shared/utils/meses';
import { RUTA_SUSCRIPCIONES_DE_PLATAFORMA } from '../../models/rutas-de-plataforma';
import { mensajeDeError } from '../../../../core/models/mensaje-de-error';

/**
 * Plataforma → ficha del centro → Ver historial completo (F4): un renglón por mes con consumo,
 * paginado en el servidor, con el cupo que regía al terminar cada mes y el detalle por modelo.
 * Solo existe para centros con IA integrada (el backend responde 409 `ia-no-incluida` si no).
 */
@Component({
  selector: 'app-historial-de-ia-page',
  imports: [RouterLink, Alerta, Ayuda, BarraDeUso, CabeceraDePagina, EstadoVacio, Paginacion],
  templateUrl: './historial-de-ia-page.html',
  styleUrl: './historial-de-ia-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HistorialDeIaPage {
  /** El número que acompaña a la barra: mismo redondeo que ella, en es-AR. */
  protected readonly porcentaje = (valor: number | undefined): string =>
    porcentajeEntero(valor).toLocaleString('es-AR');
  private readonly api = inject(IAIntegradaPlataformaService);

  /** Ruta `centros/:orgId/consumo-de-ia`, por `withComponentInputBinding`. */
  readonly orgId = input.required<string>();
  /** `?nombre=` opcional, solo para el título. */
  readonly nombre = input<string>();

  protected readonly rutaDeFicha = RUTA_SUSCRIPCIONES_DE_PLATAFORMA;
  protected readonly dolares = formatearDolares;
  protected readonly cupo = formatearCupo;
  protected readonly nombreDelMes = nombreDelMes;

  protected readonly estado = signal<'cargando' | 'listo' | 'error' | 'invalido'>('cargando');
  protected readonly historial = signal<HistorialDeIa | null>(null);
  protected readonly mensajeError = signal<string | null>(null);
  protected readonly pagina = signal(0);
  protected readonly porPagina = signal<number>(FILAS_POR_PAGINA_INICIAL);

  protected readonly totalPaginas = computed(() =>
    Math.max(1, Math.ceil((this.historial()?.totalElements ?? 0) / this.porPagina())),
  );

  private readonly destroyRef = inject(DestroyRef);
  private pedido?: Subscription;

  constructor() {
    effect(() => {
      this.orgId();
      untracked(() => {
        this.pagina.set(0);
        this.cargar();
      });
    });
  }

  protected cargar(): void {
    // El último pedido gana: paginar rápido o cambiar de centro cancela el anterior.
    this.pedido?.unsubscribe();
    const orgId = Number(this.orgId());
    if (!Number.isInteger(orgId) || orgId <= 0) {
      this.estado.set('invalido');
      return;
    }
    this.estado.set('cargando');
    this.pedido = this.api
      .getHistorialDeIa({
        orgId,
        page: this.pagina(),
        size: this.porPagina(),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (historial) => {
          this.historial.set(historial);
          this.estado.set('listo');
        },
        error: (error: unknown) => {
          this.mensajeError.set(mensajeDeError(error));
          this.estado.set('error');
        },
      });
  }

  protected irA(pagina: number): void {
    this.pagina.set(pagina);
    this.cargar();
  }

  protected cambiarPorPagina(porPagina: number): void {
    this.porPagina.set(porPagina);
    this.irA(0);
  }
}
