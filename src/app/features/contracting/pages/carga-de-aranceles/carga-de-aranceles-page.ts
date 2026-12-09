import {
  Component,
  WritableSignal,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Observable, catchError, concatMap, forkJoin, from, map, of, toArray } from 'rxjs';

import { CoberturaFinanciadorResponse } from '../../../../api/generated/model/cobertura-financiador-response';
import { CoberturaPracticaResponse } from '../../../../api/generated/model/cobertura-practica-response';
import { ReglaCoberturaRequestTipoEnum } from '../../../../api/generated/model/regla-cobertura-request';
import { ReglaCoberturaResponse } from '../../../../api/generated/model/regla-cobertura-response';
import { PERMISO_CONVENIO_MANAGE } from '../../../../core/models/permisos';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { publicarMigas } from '../../../../core/services/migas.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { filtrarPorBusqueda } from '../../../../shared/utils/busqueda-local';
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
import { formatearImporte } from '../../../../shared/utils/importe-en-texto';
import { numeroDeclarado } from '../../../../shared/utils/numero-declarado';
import { traducirErrorContracting } from '../../models/contracting-errors';
import { CoberturasApi } from '../../services/coberturas-api';

/** El valor del selector que representa "sin obra social". */
export const PARTICULAR = 'particular';

/**
 * A quién se le cargan los aranceles. Sin elegir no se muestra la tabla: cada arancel es de una
 * cobertura (03/12/2026).
 */
export type Cobertura =
  | { readonly tipo: 'ninguna' }
  | { readonly tipo: 'particular' }
  | {
      readonly tipo: 'obra-social';
      readonly financiadorId: number;
      readonly planId: number | null;
    };

/**
 * Una práctica del catálogo. `arancel` es su precio particular. Con una obra social elegida,
 * `paga` es lo que paga hoy en ese plan y `regla` la regla propia de esa práctica y plan, si hay.
 */
export interface PracticaConArancel {
  readonly id: number;
  readonly codigo: string;
  readonly nombre: string;
  readonly arancel: number | null;
  readonly version: number | undefined;
  readonly paga: number | null;
  readonly regla: ReglaCoberturaResponse | null;
  /** Con un plan elegido, la regla de "Todos los planes" que la práctica hereda si no tiene propia. */
  readonly general?: ReglaCoberturaResponse | null;
}

/** La regla que hoy vale para la práctica: la propia del plan o, si no tiene, la de todos los planes. */
function vigente(p: PracticaConArancel): ReglaCoberturaResponse | null {
  return p.regla ?? p.general ?? null;
}

type Filtro = 'todas' | 'sin' | 'con';

/** Con obra social, el arancel nuevo es un monto en pesos o un porcentaje del precio particular. */
export type TipoDeArancel = 'MONTO' | 'PORCENTAJE';

/** Lo que pasó al guardar. */
export interface ResultadoDeAranceles {
  readonly guardados: number;
  readonly errores: readonly string[];
}

/**
 * Carga de aranceles en lote (02/12/2026). Primero la cobertura (03/12/2026):
 * - **Particular**: el arancel es el precio propio de la práctica (`definirArancel`).
 * - **Obra social y plan**: el arancel es lo que paga esa obra social por la práctica, en pesos o
 *   como porcentaje del precio particular (04/12/2026). Cuántas sesiones cubre lo dice la
 *   autorización de la obra social, no esta pantalla.
 *   Se guarda como regla de esa práctica y plan; si ya hay una, se actualiza. El coseguro es el
 *   precio particular menos lo que paga, así que sin precio particular no se puede cargar.
 */
@Component({
  selector: 'app-carga-de-aranceles-page',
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
  templateUrl: './carga-de-aranceles-page.html',
  styleUrl: './carga-de-aranceles-page.css',
})
export class CargaDeArancelesPage {
  private readonly api = inject(CoberturasApi);
  private readonly tenantContext = inject(TenantContextStore);
  private readonly diaDeLaSede = inject(DiaDeLaSede);
  private readonly ruta = inject(ActivatedRoute).snapshot.queryParamMap;

  private readonly migasDeLaBarra = publicarMigas(() => [
    { etiqueta: 'Aranceles y coseguro', ruta: '/contratacion/coberturas' },
    { etiqueta: 'Cargar aranceles' },
  ]);

  protected readonly permisoManage = PERMISO_CONVENIO_MANAGE;
  protected readonly opcionesDeFiltro: readonly { valor: Filtro; etiqueta: string }[] = [
    { valor: 'todas', etiqueta: 'Todas' },
    { valor: 'sin', etiqueta: 'Sin arancel' },
    { valor: 'con', etiqueta: 'Con arancel' },
  ];

  // ---- Cobertura -------------------------------------------------------------------------

  protected readonly financiadores = signal<
    EstadoDeListado<readonly CoberturaFinanciadorResponse[]>
  >({ tipo: 'cargando' });
  protected readonly selectorDeCobertura = new FormControl('', { nonNullable: true });
  protected readonly cobertura = signal<Cobertura>({ tipo: 'ninguna' });

  protected readonly opcionesDeCobertura = computed<readonly GrupoDeSelector[]>(() => {
    const estado = this.financiadores();
    const obras = (estado.tipo === 'listo' ? estado.pagina : [])
      .filter((f) => f.id !== undefined)
      .map((f) => ({
        valor: String(f.id),
        etiqueta: f.nombre ?? '',
        claves: (f.planes ?? []).map((p) => p.nombre ?? '').join(' '),
      }));
    return [
      {
        etiqueta: 'Sin obra social',
        // Particular es la base: lo que paga cada obra social se compara contra este precio.
        opciones: [
          { valor: PARTICULAR, etiqueta: 'Particular (sin cobertura)', destacada: 'Base' },
        ],
      },
      { etiqueta: 'Obras sociales y prepagas', opciones: obras },
    ];
  });

  protected readonly financiador = computed(() => {
    const c = this.cobertura();
    const estado = this.financiadores();
    if (c.tipo !== 'obra-social' || estado.tipo !== 'listo') {
      return null;
    }
    return estado.pagina.find((f) => f.id === c.financiadorId) ?? null;
  });

  protected readonly planes = computed(() =>
    (this.financiador()?.planes ?? []).filter((p) => p.id !== undefined),
  );

  protected readonly planId = computed(() => {
    const c = this.cobertura();
    return c.tipo === 'obra-social' ? c.planId : null;
  });

  /** "GALENO · Azul 200", "GALENO · todos los planes" o "Particular". */
  protected readonly nombreDeCobertura = computed(() => {
    const fin = this.financiador();
    if (fin === null) {
      return 'Particular';
    }
    const plan = this.planes().find((p) => p.id === this.planId());
    if (plan) {
      return `${fin.nombre} · ${plan.nombre}`;
    }
    return this.planes().length > 0 ? `${fin.nombre} · todos los planes` : (fin.nombre ?? '');
  });

  // ---- Prácticas -------------------------------------------------------------------------

  protected readonly estado = signal<EstadoDeListado<readonly PracticaConArancel[]>>({
    tipo: 'inicial',
  });
  protected readonly busqueda = signal('');
  protected readonly filtro = signal<Filtro>('todas');
  /** El arancel escrito en cada renglón, por práctica. */
  protected readonly ediciones = signal<ReadonlyMap<number, string>>(new Map());
  /** $ o % elegido en cada renglón; sin entrada, el de su regla (o $). */
  protected readonly tipos = signal<ReadonlyMap<number, TipoDeArancel>>(new Map());
  protected readonly elegidas = signal<ReadonlySet<number>>(new Set());

  /** El arancel y su tipo que se aplican a las elegidas. */
  protected readonly arancelEnLote = signal('');
  protected readonly tipoEnLote = signal<TipoDeArancel>('MONTO');

  protected readonly enviando = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly resultado = signal<ResultadoDeAranceles | null>(null);

  protected readonly practicas = computed(() => {
    const estado = this.estado();
    return estado.tipo === 'listo' ? estado.pagina : [];
  });

  /** El arancel que esta pantalla edita: el precio particular, o lo que paga la obra social. */
  protected actual(p: PracticaConArancel): number | null {
    return this.financiador() === null ? p.arancel : (vigente(p)?.valor ?? null);
  }

  /** El $ o % del renglón: lo elegido, o el de su regla. */
  protected tipoDe(p: PracticaConArancel): TipoDeArancel {
    return this.tipos().get(p.id) ?? tipoDeRegla(vigente(p));
  }

  /** "$ 5.000,00", "60 %" o "Sin arancel". */
  protected textoActual(p: PracticaConArancel): string {
    const valor = this.actual(p);
    if (valor !== null && this.financiador() && vigente(p)?.tipo === 'PORCENTAJE') {
      return `${formatearImporte(valor).replace(/,00$/, '')} %`;
    }
    return this.pesos(valor);
  }

  /** La práctica no tiene regla propia en el plan elegido y usa la de todos los planes. */
  protected heredada(p: PracticaConArancel): boolean {
    return p.regla === null && (p.general ?? null) !== null;
  }

  /** Con obra social, una práctica sin precio particular no admite arancel. */
  protected bloqueada(p: PracticaConArancel): boolean {
    return this.financiador() !== null && p.arancel === null;
  }

  protected readonly sinArancel = computed(
    () => this.practicas().filter((p) => this.actual(p) === null).length,
  );

  protected readonly visibles = computed(() => {
    const filtro = this.filtro();
    const porFiltro = this.practicas().filter(
      (p) => filtro === 'todas' || (filtro === 'sin') === (this.actual(p) === null),
    );
    // Busca por todo lo que muestra la fila: practica, codigo, precio particular, arancel actual y sus notas.
    return filtrarPorBusqueda(porFiltro, this.busqueda(), (p) => [
      p.nombre,
      p.codigo,
      this.financiador() ? this.pesos(p.arancel, 'Sin precio') : null,
      this.textoActual(p),
      this.heredada(p) ? 'De todos los planes' : null,
      this.financiador() && this.actual(p) === null && p.paga
        ? `Hoy paga ${this.pesos(p.paga)}`
        : null,
      this.bloqueada(p) ? 'Falta el precio particular' : null,
    ]);
  });

  private readonly elegibles = computed(() => this.visibles().filter((p) => !this.bloqueada(p)));

  protected readonly todasVisiblesElegidas = computed(
    () => this.elegibles().length > 0 && this.elegibles().every((p) => this.elegidas().has(p.id)),
  );
  protected readonly algunaVisibleElegida = computed(() =>
    this.elegibles().some((p) => this.elegidas().has(p.id)),
  );

  /** Los renglones con un arancel o un tipo distinto del que tienen. */
  protected readonly cambios = computed(() =>
    this.practicas().filter((p) => {
      if (this.bloqueada(p)) {
        return false;
      }
      const escrito = (this.ediciones().get(p.id) ?? '').trim();
      const valorNuevo = escrito !== '' && numeroDeclarado(escrito) !== this.actual(p);
      if (this.financiador() === null) {
        return valorNuevo;
      }
      const tipoNuevo = this.tipos().has(p.id) && this.tipoDe(p) !== tipoDeRegla(p.regla);
      // Cambiar sólo el tipo, sin un valor escrito ni regla, no tiene qué guardar.
      return valorNuevo || (tipoNuevo && (escrito !== '' || p.regla !== null));
    }),
  );

  constructor() {
    effect(() => {
      this.tenantContext.contextEpoch();
      untracked(() => this.reiniciar());
    });
  }

  private reiniciar(): void {
    this.cobertura.set({ tipo: 'ninguna' });
    this.selectorDeCobertura.setValue('', { emitEvent: false });
    this.estado.set({ tipo: 'inicial' });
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
        // Llega elegida desde Aranceles y coseguro: ?cobertura=particular o ?financiador=&plan=.
        if (this.ruta.get('cobertura') === PARTICULAR) {
          this.elegirCobertura(PARTICULAR);
          return;
        }
        const pedida = lista.find((f) => f.id === Number(this.ruta.get('financiador')));
        if (pedida) {
          const plan = Number(this.ruta.get('plan')) || null;
          this.elegirCobertura(
            String(pedida.id),
            pedida.planes?.some((p) => p.id === plan) ? plan : null,
          );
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

  /** Particular u obra social; con obra social arranca en todos los planes, o en el pedido. */
  protected elegirCobertura(valor: string, planPedido?: number | null): void {
    this.selectorDeCobertura.setValue(valor, { emitEvent: false });
    if (valor === PARTICULAR) {
      this.cobertura.set({ tipo: 'particular' });
    } else {
      const id = Number(valor) || null;
      const fin =
        this.financiadores().tipo === 'listo' && id !== null
          ? (this.listaDeFinanciadores().find((f) => f.id === id) ?? null)
          : null;
      if (fin === null) {
        this.cobertura.set({ tipo: 'ninguna' });
        this.estado.set({ tipo: 'inicial' });
        return;
      }
      const plan = planPedido ?? null;
      this.cobertura.set({ tipo: 'obra-social', financiadorId: fin.id as number, planId: plan });
    }
    this.cargar();
  }

  /** `null`: todos los planes. */
  protected elegirPlan(planId: number | null): void {
    const c = this.cobertura();
    if (c.tipo !== 'obra-social' || c.planId === planId) {
      return;
    }
    this.cobertura.set({ ...c, planId });
    this.cargar();
  }

  private listaDeFinanciadores(): readonly CoberturaFinanciadorResponse[] {
    const estado = this.financiadores();
    return estado.tipo === 'listo' ? estado.pagina : [];
  }

  protected cargar(): void {
    const c = this.cobertura();
    this.ediciones.set(new Map());
    this.tipos.set(new Map());
    this.elegidas.set(new Set());
    this.error.set(null);
    if (c.tipo === 'ninguna') {
      this.estado.set({ tipo: 'inicial' });
      return;
    }
    this.estado.set({ tipo: 'cargando' });
    const sede = this.tenantContext.consultorioId();
    const reglas: Observable<readonly ReglaCoberturaResponse[]> =
      c.tipo === 'obra-social' ? this.api.reglas(c.financiadorId) : of([]);
    forkJoin({
      catalogo: sede === null ? of([]) : this.api.practicasDelCentro(sede),
      conArancel: this.api.practicas({ financiadorId: null, planId: null, consultorioId: null }),
      cubiertas:
        c.tipo === 'obra-social'
          ? this.api.practicas({
              financiadorId: c.financiadorId,
              planId: c.planId,
              consultorioId: null,
            })
          : of([]),
      reglas,
    }).subscribe({
      next: ({ catalogo, conArancel, cubiertas, reglas }) => {
        const propias =
          c.tipo === 'obra-social' ? reglasPropias(reglas, c.planId) : new Map<number, never>();
        // Con un plan elegido, lo cargado en "Todos los planes" también vale para él.
        const generales =
          c.tipo === 'obra-social' && c.planId !== null
            ? reglasPropias(reglas, null)
            : new Map<number, never>();
        this.estado.set({
          tipo: 'listo',
          pagina: unir(catalogo, conArancel, cubiertas, propias, generales),
        });
      },
      error: (error: unknown) =>
        this.estado.set({
          tipo: 'error',
          mensaje: traducirErrorContracting(error, 'practica').mensaje,
          faltaContexto: false,
        }),
    });
  }

  protected pesos(valor: number | null, vacio = 'Sin arancel'): string {
    return valor === null ? vacio : `$ ${formatearImporte(valor)}`;
  }

  protected escrito(practica: PracticaConArancel): string {
    return this.ediciones().get(practica.id) ?? '';
  }

  protected editar(id: number, arancel: string): void {
    this.ediciones.update((actual) => new Map(actual).set(id, arancel));
  }

  protected alternar(id: number): void {
    this.elegidas.update((actual) => {
      const nuevo = new Set(actual);
      if (!nuevo.delete(id)) {
        nuevo.add(id);
      }
      return nuevo;
    });
    this.olvidarLoteSiNoQuedanElegidas();
  }

  /** Sin elegidas la fila de lote se cierra; al volver a elegir arranca vacía. */
  private olvidarLoteSiNoQuedanElegidas(): void {
    if (this.elegidas().size === 0) {
      this.arancelEnLote.set('');
      this.tipoEnLote.set('MONTO');
    }
  }

  protected alternarTipo(p: PracticaConArancel): void {
    const nuevo = this.tipoDe(p) === 'MONTO' ? 'PORCENTAJE' : 'MONTO';
    this.tipos.update((actual) => new Map(actual).set(p.id, nuevo));
  }

  /** El $ o % de la cabecera va a todas las elegidas. */
  protected alternarTipoEnLote(): void {
    const nuevo = this.tipoEnLote() === 'MONTO' ? 'PORCENTAJE' : 'MONTO';
    this.tipoEnLote.set(nuevo);
    this.aLasElegidas(this.tipos, nuevo);
  }

  private aLasElegidas<T>(destino: WritableSignal<ReadonlyMap<number, T>>, valor: T): void {
    destino.update((actual) => {
      const nuevo = new Map(actual);
      for (const id of this.elegidas()) {
        nuevo.set(id, valor);
      }
      return nuevo;
    });
  }

  protected alternarVisibles(): void {
    const marcar = !this.todasVisiblesElegidas();
    this.elegidas.update((actual) => {
      const nuevo = new Set(actual);
      for (const p of this.elegibles()) {
        if (marcar) {
          nuevo.add(p.id);
        } else {
          nuevo.delete(p.id);
        }
      }
      return nuevo;
    });
    this.olvidarLoteSiNoQuedanElegidas();
  }

  /** Lo que se escribe en la fila de lote va al mismo tiempo a cada práctica elegida. */
  protected escribirEnLote(arancel: string): void {
    this.arancelEnLote.set(arancel);
    this.aLasElegidas(this.ediciones, arancel);
    // El tipo de la cabecera viaja con el valor: "60" en % es 60 % en todas las elegidas.
    if (this.financiador() !== null) {
      this.aLasElegidas(this.tipos, this.tipoEnLote());
    }
  }

  protected guardar(): void {
    if (this.enviando() || this.cambios().length === 0) {
      return;
    }
    const conObraSocial = this.financiador() !== null;
    for (const p of this.cambios()) {
      const valor = this.valorAGuardar(p);
      if (valor === null || valor < 0) {
        this.error.set(`${p.nombre}: el arancel tiene que ser un número, 0 o más.`);
        return;
      }
      const porcentaje = conObraSocial && this.tipoDe(p) === 'PORCENTAJE';
      if (porcentaje && valor > 100) {
        this.error.set(`${p.nombre}: el porcentaje va de 0 a 100.`);
        return;
      }
      if (conObraSocial && !porcentaje && p.arancel !== null && valor > p.arancel) {
        this.error.set(
          `${p.nombre}: la obra social no puede pagar más que el precio particular (${this.pesos(p.arancel)}).`,
        );
        return;
      }
    }
    this.error.set(null);
    this.resultado.set(null);
    this.enviando.set(true);
    from(this.cambios())
      .pipe(
        concatMap((p) =>
          this.guardarUno(p, this.valorAGuardar(p) as number).pipe(
            map(() => null),
            catchError((error: unknown) =>
              of(
                `${p.nombre}: ${traducirErrorContracting(error, conObraSocial ? 'regla' : 'practica').mensaje}`,
              ),
            ),
          ),
        ),
        toArray(),
      )
      .subscribe((salidas) => {
        const errores = salidas.filter((s): s is string => s !== null);
        this.enviando.set(false);
        this.resultado.set({ guardados: salidas.length - errores.length, errores });
        this.cargar();
      });
  }

  /** Lo escrito; sin escribir (sólo cambió el tipo), el valor de su regla. */
  private valorAGuardar(p: PracticaConArancel): number | null {
    const escrito = this.escrito(p).trim();
    return escrito === '' ? (vigente(p)?.valor ?? null) : numeroDeclarado(escrito);
  }

  /** Particular: el precio de la práctica. Obra social: la regla de la práctica, nueva o la suya. */
  private guardarUno(p: PracticaConArancel, valor: number): Observable<unknown> {
    const c = this.cobertura();
    if (c.tipo !== 'obra-social') {
      return this.api.definirArancel(p.id, { arancel: valor, expectedVersion: p.version });
    }
    const cuerpo = {
      planId: c.planId ?? undefined,
      practicaId: p.id,
      tipo:
        this.tipoDe(p) === 'PORCENTAJE'
          ? ReglaCoberturaRequestTipoEnum.PORCENTAJE
          : ReglaCoberturaRequestTipoEnum.MONTO,
      valor,
    };
    if (p.regla?.id !== undefined) {
      return this.api.editarRegla(c.financiadorId, p.regla.id, {
        ...cuerpo,
        vigenciaDesde: p.regla.vigenciaDesde ?? this.diaDeLaSede.hoy(),
        vigenciaHasta: p.regla.vigenciaHasta ?? undefined,
        expectedVersion: p.regla.version,
      });
    }
    return this.api.crearRegla(c.financiadorId, {
      ...cuerpo,
      vigenciaDesde: this.diaDeLaSede.hoy(),
    });
  }
}

/**
 * Las reglas vigentes propias de cada práctica en ese plan (`null`: las de toda la obra social),
 * sin sede: son las que esta pantalla crea y edita.
 */
export function reglasPropias(
  reglas: readonly ReglaCoberturaResponse[],
  planId: number | null,
): Map<number, ReglaCoberturaResponse> {
  const propias = new Map<number, ReglaCoberturaResponse>();
  for (const r of reglas) {
    if (
      r.vigente !== false &&
      r.practicaId != null &&
      (r.planId ?? null) === planId &&
      (r.consultorioId ?? null) === null &&
      (r.tipo === 'MONTO' || r.tipo === 'PORCENTAJE')
    ) {
      propias.set(r.practicaId, r);
    }
  }
  return propias;
}

function tipoDeRegla(regla: ReglaCoberturaResponse | null): TipoDeArancel {
  return regla?.tipo === 'PORCENTAJE' ? 'PORCENTAJE' : 'MONTO';
}

/** El catálogo entero, con su precio particular y lo que paga la obra social. Por nombre. */
export function unir(
  catalogo: readonly { id: number; codigo: string; nombre: string }[],
  conArancel: readonly CoberturaPracticaResponse[],
  cubiertas: readonly CoberturaPracticaResponse[] = [],
  propias: ReadonlyMap<number, ReglaCoberturaResponse> = new Map(),
  generales: ReadonlyMap<number, ReglaCoberturaResponse> = new Map(),
): PracticaConArancel[] {
  const porId = new Map(
    conArancel.filter((p) => p.practicaId !== undefined).map((p) => [p.practicaId as number, p]),
  );
  const pagas = new Map(
    cubiertas
      .filter((p) => p.practicaId !== undefined)
      .map((p) => [p.practicaId as number, p.pagaFinanciador ?? null]),
  );
  const fila = (id: number, codigo: string, nombre: string): PracticaConArancel => {
    const precio = porId.get(id);
    return {
      id,
      codigo,
      nombre,
      arancel: precio?.arancel ?? null,
      version: precio?.arancelVersion,
      paga: pagas.get(id) ?? null,
      regla: propias.get(id) ?? null,
      general: generales.get(id) ?? null,
    };
  };
  const filas = new Map<number, PracticaConArancel>();
  for (const c of catalogo) {
    filas.set(c.id, fila(c.id, c.codigo || (porId.get(c.id)?.codigo ?? ''), c.nombre));
  }
  for (const [id, p] of porId) {
    if (!filas.has(id)) {
      filas.set(id, fila(id, p.codigo ?? '', p.nombre ?? ''));
    }
  }
  return [...filas.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}
