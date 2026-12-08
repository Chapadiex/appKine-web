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

import { IAIntegradaPlataformaService } from '../../../../api/generated/api/ia-integrada-plataforma.service';
import { HistorialDeIa } from '../../../../api/generated/model/historial-de-ia';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { BarraDeUso } from '../../../../shared/components/barra-de-uso/barra-de-uso';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import {
  FILAS_POR_PAGINA_INICIAL,
  Paginacion,
} from '../../../../shared/components/paginacion/paginacion';
import { formatearCupo, formatearDolares, nombreDelMes } from '../../../../shared/utils/dolares';
import { RUTA_SUSCRIPCIONES_DE_PLATAFORMA } from '../../models/rutas-de-plataforma';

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
  private readonly api = inject(IAIntegradaPlataformaService);

  /** Ruta `centros/:orgId/consumo-de-ia`, por `withComponentInputBinding`. */
  readonly orgId = input.required<string>();
  /** `?nombre=` opcional, solo para el título. */
  readonly nombre = input<string>();

  protected readonly rutaDeFicha = RUTA_SUSCRIPCIONES_DE_PLATAFORMA;
  protected readonly dolares = formatearDolares;
  protected readonly cupo = formatearCupo;
  protected readonly nombreDelMes = nombreDelMes;

  protected readonly estado = signal<'cargando' | 'listo' | 'error'>('cargando');
  protected readonly historial = signal<HistorialDeIa | null>(null);
  protected readonly mensajeError = signal<string | null>(null);
  protected readonly pagina = signal(0);
  protected readonly porPagina = signal<number>(FILAS_POR_PAGINA_INICIAL);

  protected readonly totalPaginas = computed(() =>
    Math.max(1, Math.ceil((this.historial()?.totalElements ?? 0) / this.porPagina())),
  );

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
    const orgId = Number(this.orgId());
    this.estado.set('cargando');
    this.api.getHistorialDeIa({ orgId, page: this.pagina(), size: this.porPagina() }).subscribe({
      next: (historial) => {
        if (orgId !== Number(this.orgId())) return;
        this.historial.set(historial);
        this.estado.set('listo');
      },
      error: (error: unknown) => {
        if (orgId !== Number(this.orgId())) return;
        this.mensajeError.set(
          error instanceof AkineHttpError ? error.mensaje : 'Volvé a intentar en un momento.',
        );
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
