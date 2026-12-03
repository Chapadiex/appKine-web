import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, concatMap, from, map, of, toArray } from 'rxjs';

import { CoberturaFinanciadorResponse } from '../../../../api/generated/model/cobertura-financiador-response';
import { CoberturaPracticaResponse } from '../../../../api/generated/model/cobertura-practica-response';
import { ReglaCoberturaRequestTipoEnum } from '../../../../api/generated/model/regla-cobertura-request';
import { ReglaCoberturaResponse } from '../../../../api/generated/model/regla-cobertura-response';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import { PERMISO_CONVENIO_MANAGE } from '../../../../core/models/permisos';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { publicarMigas } from '../../../../core/services/migas.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import { Icono } from '../../../../shared/components/icono/icono';
import {
  GrupoDeSelector,
  SelectorConBuscador,
} from '../../../../shared/components/selector-con-buscador/selector-con-buscador';
import { PermisoDirective } from '../../../../shared/directives/permiso.directive';
import { EstadoDeListado } from '../../../../shared/utils/estado-de-listado';
import { numeroDeclarado } from '../../../../shared/utils/numero-declarado';
import { traducirErrorContracting } from '../../models/contracting-errors';
import { CoberturasApi } from '../../services/coberturas-api';
import { formatearImporte } from '../../../../shared/utils/importe-en-texto';

type Tipo = ReglaCoberturaRequestTipoEnum;
const Tipo = ReglaCoberturaRequestTipoEnum;

const TIPOS: readonly { readonly valor: Tipo; readonly etiqueta: string }[] = [
  { valor: Tipo.PORCENTAJE, etiqueta: 'Porcentaje' },
  { valor: Tipo.MONTO, etiqueta: 'Monto fijo' },
  { valor: Tipo.TOTAL, etiqueta: 'Cubre todo' },
  { valor: Tipo.NO_CUBRE, etiqueta: 'No se atiende' },
];

/** Un renglón de la grilla: lo que paga la obra social en ese plan (`null` = toda la obra social). */
export interface FilaDePlan {
  readonly planId: number | null;
  readonly nombre: string;
  readonly tipo: Tipo;
  readonly valor: string;
}

/** Lo que pasó al cargar. */
export interface ResultadoDeCarga {
  readonly creadas: number;
  readonly salteadas: readonly string[];
  readonly errores: readonly string[];
}

interface Pedido {
  readonly practica: CoberturaPracticaResponse;
  readonly fila: FilaDePlan;
}

/**
 * Carga masiva de reglas de cobertura (02/12/2026): una obra social, todos sus planes o uno,
 * varias prácticas y, por plan, cuánto paga. Crea una regla por práctica y plan, de a una; la que
 * ya tiene regla para ese plan se saltea y se avisa al final. No hay alta en lote en el backend.
 */
@Component({
  selector: 'app-carga-masiva-de-coberturas-page',
  imports: [
    Alerta,
    Ayuda,
    CabeceraDePagina,
    Icono,
    PermisoDirective,
    ReactiveFormsModule,
    RouterLink,
    SelectorConBuscador,
  ],
  templateUrl: './carga-masiva-de-coberturas-page.html',
  styleUrl: './carga-masiva-de-coberturas-page.css',
})
export class CargaMasivaDeCoberturasPage {
  private readonly api = inject(CoberturasApi);
  private readonly tenantContext = inject(TenantContextStore);
  private readonly diaDeLaSede = inject(DiaDeLaSede);
  private readonly ruta = inject(ActivatedRoute).snapshot.queryParamMap;

  private readonly migasDeLaBarra = publicarMigas(() => [
    {
      etiqueta: 'Aranceles y coseguro',
      ruta: '/contratacion/coberturas',
    },
    { etiqueta: 'Carga masiva' },
  ]);

  protected readonly permisoManage = PERMISO_CONVENIO_MANAGE;
  protected readonly tipos = TIPOS;
  protected readonly pesos = (valor: number | undefined) =>
    valor === undefined ? '—' : `$ ${formatearImporte(valor)}`;

  // ---- Obra social y planes ------------------------------------------------------------

  protected readonly financiadores = signal<
    EstadoDeListado<readonly CoberturaFinanciadorResponse[]>
  >({ tipo: 'cargando' });
  protected readonly obraSocial = new FormControl('', { nonNullable: true });
  protected readonly financiadorId = signal<number | null>(null);
  /** `null`: todos los planes. */
  protected readonly planElegido = signal<number | null>(null);

  protected readonly opcionesDeObraSocial = computed<readonly GrupoDeSelector[]>(() => {
    const estado = this.financiadores();
    const obras = (estado.tipo === 'listo' ? estado.pagina : [])
      .filter((f) => f.id !== undefined)
      .map((f) => ({
        valor: String(f.id),
        etiqueta: f.nombre ?? '',
        claves: (f.planes ?? []).map((p) => p.nombre ?? '').join(' '),
      }));
    return [{ etiqueta: 'Obras sociales', opciones: obras }];
  });

  protected readonly financiador = computed(() => {
    const estado = this.financiadores();
    const id = this.financiadorId();
    return estado.tipo === 'listo' ? (estado.pagina.find((f) => f.id === id) ?? null) : null;
  });

  protected readonly planes = computed(() =>
    (this.financiador()?.planes ?? []).filter((p) => p.id !== undefined),
  );

  /** La grilla: un renglón por plan alcanzado; sin planes, uno para toda la obra social. */
  protected readonly filas = signal<readonly FilaDePlan[]>([]);

  // ---- Prácticas -------------------------------------------------------------------------

  protected readonly estadoPracticas = signal<
    EstadoDeListado<readonly CoberturaPracticaResponse[]>
  >({ tipo: 'inicial' });
  private readonly reglas = signal<readonly ReglaCoberturaResponse[]>([]);
  protected readonly busqueda = signal('');
  protected readonly elegidas = signal<ReadonlySet<number>>(new Set());

  protected readonly practicas = computed(() => {
    const estado = this.estadoPracticas();
    return (estado.tipo === 'listo' ? estado.pagina : []).filter(
      (p) => p.practicaId !== undefined && p.servicioId !== undefined,
    );
  });

  protected readonly visibles = computed(() => {
    const texto = this.busqueda().trim().toLocaleLowerCase('es');
    if (texto === '') {
      return this.practicas();
    }
    return this.practicas().filter((p) =>
      [p.nombre, p.codigo, p.servicioNombre].some((v) =>
        (v ?? '').toLocaleLowerCase('es').includes(texto),
      ),
    );
  });

  protected readonly todasVisiblesElegidas = computed(
    () =>
      this.visibles().length > 0 &&
      this.visibles().every((p) => this.elegidas().has(p.practicaId as number)),
  );
  protected readonly algunaVisibleElegida = computed(() =>
    this.visibles().some((p) => this.elegidas().has(p.practicaId as number)),
  );

  // ---- Envío -----------------------------------------------------------------------------

  protected readonly desde = signal(this.diaDeLaSede.hoy());
  protected readonly enviando = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly resultado = signal<ResultadoDeCarga | null>(null);

  protected readonly cantidad = computed(() => this.elegidas().size * this.filas().length);

  constructor() {
    effect(() => {
      this.tenantContext.contextEpoch();
      untracked(() => this.reiniciar());
    });
  }

  private reiniciar(): void {
    const pedida = Number(this.ruta.get('financiador')) || null;
    this.financiadorId.set(null);
    this.estadoPracticas.set({ tipo: 'inicial' });
    this.resultado.set(null);
    this.error.set(null);
    if (this.tenantContext.organizationId() === null) {
      this.financiadores.set({ tipo: 'sin-contexto' });
      return;
    }
    this.financiadores.set({ tipo: 'cargando' });
    this.api.financiadores().subscribe({
      next: (lista) => {
        this.financiadores.set({ tipo: 'listo', pagina: lista });
        const elegido = lista.find((f) => f.id === pedida);
        if (elegido) {
          this.elegirObraSocial(String(elegido.id));
          const plan = Number(this.ruta.get('plan')) || null;
          if (elegido.planes?.some((p) => p.id === plan)) {
            this.elegirAlcance(plan);
          }
        }
      },
      error: (error: unknown) =>
        this.financiadores.set({
          tipo: 'error',
          mensaje: traducirErrorContracting(error, 'financiador').mensaje,
          faltaContexto: false,
        }),
    });
  }

  protected elegirObraSocial(valor: string): void {
    const id = Number(valor) || null;
    this.obraSocial.setValue(valor, { emitEvent: false });
    this.financiadorId.set(id);
    this.elegidas.set(new Set());
    this.busqueda.set('');
    this.resultado.set(null);
    this.error.set(null);
    this.elegirAlcance(null);
    if (id === null) {
      return;
    }
    this.estadoPracticas.set({ tipo: 'cargando' });
    this.api.practicas({ financiadorId: id, planId: null, consultorioId: null }).subscribe({
      next: (lista) => this.estadoPracticas.set({ tipo: 'listo', pagina: lista }),
      error: (error: unknown) =>
        this.estadoPracticas.set({
          tipo: 'error',
          mensaje: traducirErrorContracting(error, 'practica').mensaje,
          faltaContexto: false,
        }),
    });
    this.cargarReglas(id);
  }

  private cargarReglas(id: number): void {
    this.reglas.set([]);
    this.api
      .reglas(id)
      .pipe(catchError(() => of([])))
      .subscribe((lista) => this.reglas.set(lista));
  }

  /** Todos los planes (`null`) o uno. Conserva lo ya escrito en cada renglón. */
  protected elegirAlcance(planId: number | null): void {
    this.planElegido.set(planId);
    const previas = new Map(this.filas().map((f) => [f.planId, f]));
    const planes = this.planes().filter((p) => planId === null || p.id === planId);
    const base = planes.length
      ? planes.map((p) => ({ planId: p.id as number, nombre: p.nombre ?? `Plan ${p.id}` }))
      : [{ planId: null, nombre: 'Toda la obra social' }];
    this.filas.set(
      base.map((b) => previas.get(b.planId) ?? { ...b, tipo: Tipo.PORCENTAJE, valor: '' }),
    );
  }

  protected cambiarFila(indice: number, cambio: Partial<FilaDePlan>): void {
    this.filas.update((filas) => filas.map((f, i) => (i === indice ? { ...f, ...cambio } : f)));
  }

  /** El tipo y el valor del primer renglón, en todos. */
  protected copiarATodos(): void {
    const [primera] = this.filas();
    if (primera) {
      this.filas.update((filas) =>
        filas.map((f) => ({ ...f, tipo: primera.tipo, valor: primera.valor })),
      );
    }
  }

  protected tituloDelResultado(r: ResultadoDeCarga): string {
    if (r.creadas === 0) {
      return 'No se cargó ninguna regla nueva';
    }
    return r.creadas === 1 ? 'Se cargó 1 regla' : 'Se cargaron ' + r.creadas + ' reglas';
  }

  protected conValor(tipo: Tipo): boolean {
    return tipo === Tipo.PORCENTAJE || tipo === Tipo.MONTO;
  }

  protected alternar(practica: CoberturaPracticaResponse): void {
    const id = practica.practicaId as number;
    this.elegidas.update((actual) => {
      const nuevo = new Set(actual);
      if (!nuevo.delete(id)) {
        nuevo.add(id);
      }
      return nuevo;
    });
  }

  /** Marca o desmarca todas las que se ven con la búsqueda actual. */
  protected alternarVisibles(): void {
    const marcar = !this.todasVisiblesElegidas();
    this.elegidas.update((actual) => {
      const nuevo = new Set(actual);
      for (const p of this.visibles()) {
        if (marcar) {
          nuevo.add(p.practicaId as number);
        } else {
          nuevo.delete(p.practicaId as number);
        }
      }
      return nuevo;
    });
  }

  private validar(): string | null {
    if (this.elegidas().size === 0) {
      return 'Elegí al menos una práctica.';
    }
    if (this.desde() === '') {
      return 'Falta la fecha "Vigente desde".';
    }
    for (const fila of this.filas()) {
      const valor = numeroDeclarado(fila.valor);
      if (fila.tipo === Tipo.PORCENTAJE && (valor === null || valor < 0 || valor > 100)) {
        return `${fila.nombre}: el porcentaje tiene que estar entre 0 y 100.`;
      }
      if (fila.tipo === Tipo.MONTO && (valor === null || valor < 0)) {
        return `${fila.nombre}: el monto tiene que ser 0 o más.`;
      }
    }
    return null;
  }

  /** Ya hay una regla de esa práctica y ese plan que sigue vigente desde la fecha elegida. */
  private yaTieneRegla(practicaId: number, planId: number | null): boolean {
    const desde = this.desde();
    return this.reglas().some(
      (r) =>
        r.practicaId === practicaId &&
        (r.planId ?? null) === planId &&
        (r.consultorioId ?? null) === null &&
        (r.vigenciaHasta === undefined || r.vigenciaHasta === null || r.vigenciaHasta >= desde),
    );
  }

  protected cargar(): void {
    const financiadorId = this.financiadorId();
    if (financiadorId === null || this.enviando()) {
      return;
    }
    const invalido = this.validar();
    this.error.set(invalido);
    if (invalido !== null) {
      return;
    }
    const nombre = ({ practica, fila }: Pedido) =>
      this.filas().length > 1 || fila.planId !== null
        ? `${practica.nombre} · ${fila.nombre}`
        : (practica.nombre ?? '');
    const salteadas: string[] = [];
    const pedidos: Pedido[] = [];
    for (const practica of this.practicas()) {
      if (!this.elegidas().has(practica.practicaId as number)) {
        continue;
      }
      for (const fila of this.filas()) {
        if (this.yaTieneRegla(practica.practicaId as number, fila.planId)) {
          salteadas.push(nombre({ practica, fila }));
        } else {
          pedidos.push({ practica, fila });
        }
      }
    }
    this.enviando.set(true);
    this.resultado.set(null);
    from(pedidos)
      .pipe(
        concatMap((pedido) =>
          this.api
            .crearRegla(financiadorId, {
              servicioId: pedido.practica.servicioId as number,
              practicaId: pedido.practica.practicaId,
              planId: pedido.fila.planId ?? undefined,
              tipo: pedido.fila.tipo,
              valor: this.conValor(pedido.fila.tipo)
                ? (numeroDeclarado(pedido.fila.valor) ?? undefined)
                : undefined,
              vigenciaDesde: this.desde(),
            })
            .pipe(
              map(() => ({ pedido, resultado: 'creada' as const, mensaje: '' })),
              catchError((error: unknown) =>
                of(
                  error instanceof AkineHttpError &&
                    error.problemType === 'regla-cobertura-solapada'
                    ? { pedido, resultado: 'salteada' as const, mensaje: '' }
                    : {
                        pedido,
                        resultado: 'error' as const,
                        mensaje: traducirErrorContracting(error, 'regla').mensaje,
                      },
                ),
              ),
            ),
        ),
        toArray(),
      )
      .subscribe((resultados) => {
        this.enviando.set(false);
        const errores: string[] = [];
        let creadas = 0;
        for (const r of resultados) {
          if (r.resultado === 'creada') {
            creadas++;
          } else if (r.resultado === 'salteada') {
            salteadas.push(nombre(r.pedido));
          } else {
            errores.push(`${nombre(r.pedido)}: ${r.mensaje}`);
          }
        }
        this.resultado.set({ creadas, salteadas, errores });
        this.elegidas.set(new Set());
        this.cargarReglas(financiadorId);
      });
  }
}
