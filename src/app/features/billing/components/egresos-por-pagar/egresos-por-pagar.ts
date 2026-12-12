import { Component, computed, effect, inject, output, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { map } from 'rxjs';

import { Egreso } from '../../../../api/generated/model/egreso';
import { ResumenDeEgresos } from '../../../../api/generated/model/resumen-de-egresos';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { Filtros } from '../../../../shared/components/filtros/filtros';
import { Icono } from '../../../../shared/components/icono/icono';
import {
  FILAS_POR_PAGINA_INICIAL,
  Paginacion,
} from '../../../../shared/components/paginacion/paginacion';
import {
  ErrorEgreso,
  errorSinContextoDeEgreso,
  traducirErrorEgreso,
} from '../../models/egreso-errors';
import {
  CATEGORIAS_DE_EGRESO,
  ESTADOS_DE_EGRESO,
  categoriaEnPalabras,
  claseDeEstadoDeEgreso,
  estadoDeEgresoEnPalabras,
  primeroDelMes,
} from '../../models/etiquetas-de-egreso';
import { fechaEnPalabras, importeEnPalabras } from '../../models/etiquetas-de-obligacion';
import { fechaIsoEnPalabras } from '../../models/etiquetas-de-presentacion';
import { EgresosApi } from '../../services/egresos-api';

type EstadoListado =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'listo'; readonly egresos: readonly Egreso[]; readonly hayMas: boolean }
  | { readonly tipo: 'error'; readonly error: ErrorEgreso };

/** La tira del mes: el resumen, o por que no esta. Un fallo no tapa el listado. */
type EstadoResumen =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'listo'; readonly resumen: ResumenDeEgresos }
  | { readonly tipo: 'error' };

/**
 * Egresos de la sede (M22, RF-M22-001/003/004): la pestaña "Por pagar" de la Caja desde el
 * 08/12/2026, cuando Caja diaria y Egresos por pagar pasaron a ser una sola pantalla. Antes era la
 * página `/egresos`, que ahora redirige acá.
 *
 * <p>Los filtros son los del contrato y los aplica el servidor. El periodo filtra por la fecha de
 * registro; por defecto arranca el primer dia del mes <b>de la sede</b>, no del navegador. La
 * busqueda por texto (`q`, DP-45) tambien es del servidor, y buscar vuelve a la primera pagina.
 * El contrato no ordena este listado (siempre del mas nuevo al mas viejo): los encabezados no
 * ofrecen orden, porque ordenar la pagina visible haria creer que se ordeno todo (plan §3.4).
 *
 * <p>La tira de arriba es el resumen del <b>mes en curso</b> que calcula el servidor (DP-45):
 * no depende de los filtros ni se suma nada aca.
 */
@Component({
  selector: 'app-egresos-por-pagar',
  imports: [
    Ayuda,
    Filtros,
    EstadoVacio,
    Paginacion,
    Icono,
    ReactiveFormsModule,
    RouterLink,
    Alerta,
  ],
  templateUrl: './egresos-por-pagar.html',
  styleUrls: ['../../billing.css', '../../economia.css'],
})
export class EgresosPorPagar {
  /** Pide abrir el alta: el panel de registro es de la Caja. */
  readonly registrar = output<void>();
  /** Abrir un egreso: la Caja lo muestra en su panel lateral. */
  readonly abrir = output<number>();

  private readonly api = inject(EgresosApi);
  private readonly tenantContext = inject(TenantContextStore);
  private readonly diaDeLaSede = inject(DiaDeLaSede);
  private readonly fb = inject(NonNullableFormBuilder);

  protected readonly estados = ESTADOS_DE_EGRESO;
  protected readonly categorias = CATEGORIAS_DE_EGRESO;
  protected readonly estadoEnPalabras = estadoDeEgresoEnPalabras;
  protected readonly claseDeEstado = claseDeEstadoDeEgreso;
  protected readonly categoriaEnPalabras = categoriaEnPalabras;
  protected readonly fecha = (valor: string | undefined): string =>
    fechaEnPalabras(valor, this.diaDeLaSede.zona());
  /** Un dia de la sede (`YYYY-MM-DD`), sin zona que aplicar. */
  protected readonly dia = fechaIsoEnPalabras;

  private readonly desdePorDefecto = primeroDelMes(this.diaDeLaSede.hoy());
  protected readonly filtro = this.fb.group({
    q: [''],
    estado: [''],
    categoria: [''],
    desde: [this.desdePorDefecto],
    hasta: [''],
  });

  private readonly valorDelFiltro = toSignal(
    this.filtro.valueChanges.pipe(map(() => this.filtro.getRawValue())),
    { initialValue: this.filtro.getRawValue() },
  );
  /** Filtros avanzados fuera de su valor por defecto: el contador del embudo. */
  protected readonly filtrosAvanzadosActivos = computed(() => {
    const { estado, categoria, desde, hasta } = this.valorDelFiltro();
    return (
      Number(estado !== '') +
      Number(categoria !== '') +
      Number(desde !== this.desdePorDefecto) +
      Number(hasta !== '')
    );
  });

  protected readonly estado = signal<EstadoListado>({ tipo: 'cargando' });
  /** Pagina mostrada, en base 0. */
  protected readonly pagina = signal(0);
  /**
   * Filas por pagina (UX-14). Viaja como `limite`; se pide una de mas para saber si hay pagina
   * siguiente, porque la respuesta es un arreglo sin total.
   */
  protected readonly porPagina = signal<number>(FILAS_POR_PAGINA_INICIAL);
  /** Si la ultima busqueda llevaba texto o algun filtro avanzado: decide el estado vacio. */
  protected readonly conFiltros = signal(false);
  protected readonly estadoResumen = signal<EstadoResumen>({ tipo: 'cargando' });

  protected readonly egresos = computed(() => {
    const actual = this.estado();
    return actual.tipo === 'listo' ? actual.egresos : [];
  });
  protected readonly error = computed(() => {
    const actual = this.estado();
    return actual.tipo === 'error' ? actual.error : null;
  });
  protected readonly vacio = computed(
    () => this.estado().tipo === 'listo' && this.egresos().length === 0,
  );
  protected readonly hayMas = computed(() => {
    const actual = this.estado();
    return actual.tipo === 'listo' && actual.hayMas;
  });
  /**
   * Total de egresos con los filtros, solo cuando se sabe: en la ultima pagina (no hay mas). El
   * contrato no lo devuelve; mientras haya paginas por delante, el contador no se inventa.
   */
  protected readonly totalConocido = computed(() =>
    this.estado().tipo === 'listo' && !this.hayMas()
      ? this.pagina() * this.porPagina() + this.egresos().length
      : null,
  );
  /** Las paginas conocidas: hasta la actual, y una mas si el servidor dijo que hay. */
  protected readonly totalPaginas = computed(() => this.pagina() + 1 + Number(this.hayMas()));
  protected readonly resumen = computed(() => {
    const actual = this.estadoResumen();
    return actual.tipo === 'listo' ? actual.resumen : null;
  });

  constructor() {
    const desde = this.filtro.controls.desde;
    this.diaDeLaSede.alinear(
      () => desde.value,
      (hoy) => {
        desde.setValue(primeroDelMes(hoy));
        this.buscar();
      },
    );

    effect(() => {
      this.tenantContext.claveDeContexto();
      // Cambiar de organizacion no puede dejar egresos de la anterior.
      untracked(() => this.recargar());
    });
  }

  /** Vuelve a leer la tira y la página actual: lo usa la Caja después de registrar algo. */
  recargar(): void {
    this.cargarResumen();
    this.buscar();
  }

  /** Buscar con los filtros del formulario: siempre desde la primera pagina. */
  protected buscar(): void {
    this.irAPagina(0);
  }

  /**
   * Vuelve los filtros avanzados a su valor por defecto (y la busqueda, desde el estado vacio) y
   * busca de nuevo.
   */
  protected limpiarFiltros(tambienLaBusqueda = false): void {
    this.filtro.patchValue({
      ...(tambienLaBusqueda ? { q: '' } : {}),
      estado: '',
      categoria: '',
      desde: this.desdePorDefecto,
      hasta: '',
    });
    this.buscar();
  }

  protected cambiarPorPagina(porPagina: number): void {
    this.porPagina.set(porPagina);
    this.buscar();
  }

  protected irAPagina(pagina: number): void {
    const consultorioId = this.tenantContext.consultorioId();
    if (consultorioId === null) {
      this.estado.set({ tipo: 'error', error: errorSinContextoDeEgreso() });
      return;
    }
    const valor = this.filtro.getRawValue();
    const limite = this.porPagina();
    this.pagina.set(pagina);
    this.conFiltros.set(valor.q.trim() !== '' || this.filtrosAvanzadosActivos() > 0);
    this.estado.set({ tipo: 'cargando' });
    this.api
      .buscar(consultorioId, {
        q: valor.q.trim() || undefined,
        estado: valor.estado || undefined,
        categoria: valor.categoria || undefined,
        desde: valor.desde || undefined,
        hasta: valor.hasta || undefined,
        limite: limite + 1,
        desplazamiento: pagina * limite,
      })
      .subscribe({
        next: (egresos) =>
          this.estado.set({
            tipo: 'listo',
            egresos: egresos.slice(0, limite),
            hayMas: egresos.length > limite,
          }),
        error: (error: unknown) =>
          this.estado.set({ tipo: 'error', error: traducirErrorEgreso(error) }),
      });
  }

  protected importe(egreso: Egreso, valor: number | undefined): string {
    return importeEnPalabras(valor, egreso.moneda);
  }

  protected cargarResumen(): void {
    // Sin sede no hay tira: el listado ya dice que falta el contexto.
    this.estadoResumen.set({ tipo: 'cargando' });
    const consultorioId = this.tenantContext.consultorioId();
    if (consultorioId === null) {
      return;
    }
    this.api.resumen(consultorioId).subscribe({
      next: (resumen) => this.estadoResumen.set({ tipo: 'listo', resumen }),
      error: () => this.estadoResumen.set({ tipo: 'error' }),
    });
  }
}
