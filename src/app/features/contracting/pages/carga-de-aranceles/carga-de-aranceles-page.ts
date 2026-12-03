import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { catchError, concatMap, forkJoin, from, map, of, toArray } from 'rxjs';

import { CoberturaPracticaResponse } from '../../../../api/generated/model/cobertura-practica-response';
import { PERMISO_CONVENIO_MANAGE } from '../../../../core/models/permisos';
import { publicarMigas } from '../../../../core/services/migas.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import { Icono } from '../../../../shared/components/icono/icono';
import { Segmentado } from '../../../../shared/components/segmentado/segmentado';
import { PermisoDirective } from '../../../../shared/directives/permiso.directive';
import { EstadoDeListado } from '../../../../shared/utils/estado-de-listado';
import { formatearImporte } from '../../../../shared/utils/importe-en-texto';
import { numeroDeclarado } from '../../../../shared/utils/numero-declarado';
import { traducirErrorContracting } from '../../models/contracting-errors';
import { CoberturasApi, ServicioDeCoberturas } from '../../services/coberturas-api';

/** Una práctica del catálogo con su arancel actual, si tiene. */
export interface PracticaConArancel {
  readonly id: number;
  readonly codigo: string;
  readonly nombre: string;
  readonly arancel: number | null;
  readonly version: number | undefined;
  readonly servicioId: number | null;
  readonly servicioNombre: string | null;
}

/** Lo escrito en un renglón. `servicioId` sólo cuenta para la práctica sin arancel. */
interface Edicion {
  readonly arancel: string;
  readonly servicioId: string;
}

type Filtro = 'todas' | 'sin' | 'con';

/** Lo que pasó al guardar. */
export interface ResultadoDeAranceles {
  readonly guardados: number;
  readonly errores: readonly string[];
}

/**
 * Carga de aranceles en lote (02/12/2026): todas las prácticas del catálogo en una tabla, el
 * arancel de cada una a mano o el mismo para varias de una vez, y un solo "Guardar". El backend
 * guarda de a una práctica; la primera vez pide el servicio al que pertenece.
 */
@Component({
  selector: 'app-carga-de-aranceles-page',
  imports: [Alerta, Ayuda, CabeceraDePagina, Icono, PermisoDirective, RouterLink, Segmentado],
  templateUrl: './carga-de-aranceles-page.html',
  styleUrl: './carga-de-aranceles-page.css',
})
export class CargaDeArancelesPage {
  private readonly api = inject(CoberturasApi);
  private readonly tenantContext = inject(TenantContextStore);

  private readonly migasDeLaBarra = publicarMigas(() => [
    { etiqueta: 'Aranceles y coseguro', ruta: '/contratacion/coberturas' },
    { etiqueta: 'Cargar aranceles' },
  ]);

  protected readonly permisoManage = PERMISO_CONVENIO_MANAGE;
  protected readonly opcionesDeFiltro = [
    { valor: 'todas', etiqueta: 'Todas' },
    { valor: 'sin', etiqueta: 'Sin arancel' },
    { valor: 'con', etiqueta: 'Con arancel' },
  ];

  protected readonly estado = signal<EstadoDeListado<readonly PracticaConArancel[]>>({
    tipo: 'cargando',
  });
  protected readonly servicios = signal<readonly ServicioDeCoberturas[]>([]);
  protected readonly busqueda = signal('');
  protected readonly filtro = signal<Filtro>('todas');
  protected readonly ediciones = signal<ReadonlyMap<number, Edicion>>(new Map());
  protected readonly elegidas = signal<ReadonlySet<number>>(new Set());

  /** Lo que se aplica a las elegidas. */
  protected readonly arancelEnLote = signal('');
  protected readonly servicioEnLote = signal('');

  protected readonly enviando = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly resultado = signal<ResultadoDeAranceles | null>(null);

  protected readonly practicas = computed(() => {
    const estado = this.estado();
    return estado.tipo === 'listo' ? estado.pagina : [];
  });

  protected readonly sinArancel = computed(
    () => this.practicas().filter((p) => p.arancel === null).length,
  );

  protected readonly visibles = computed(() => {
    const texto = this.busqueda().trim().toLocaleLowerCase('es');
    const filtro = this.filtro();
    return this.practicas().filter(
      (p) =>
        (filtro === 'todas' || (filtro === 'sin') === (p.arancel === null)) &&
        (texto === '' ||
          [p.nombre, p.codigo, p.servicioNombre].some((v) =>
            (v ?? '').toLocaleLowerCase('es').includes(texto),
          )),
    );
  });

  protected readonly todasVisiblesElegidas = computed(
    () => this.visibles().length > 0 && this.visibles().every((p) => this.elegidas().has(p.id)),
  );
  protected readonly algunaVisibleElegida = computed(() =>
    this.visibles().some((p) => this.elegidas().has(p.id)),
  );

  /** Los renglones con un arancel nuevo o distinto del que tienen. */
  protected readonly cambios = computed(() =>
    this.practicas().filter((p) => {
      const escrito = this.ediciones().get(p.id)?.arancel ?? '';
      if (escrito.trim() === '') {
        return false;
      }
      return numeroDeclarado(escrito) !== p.arancel;
    }),
  );

  constructor() {
    effect(() => {
      this.tenantContext.contextEpoch();
      untracked(() => this.cargar());
    });
  }

  protected cargar(): void {
    this.ediciones.set(new Map());
    this.elegidas.set(new Set());
    this.error.set(null);
    if (this.tenantContext.organizationId() === null) {
      this.estado.set({ tipo: 'sin-contexto' });
      return;
    }
    this.estado.set({ tipo: 'cargando' });
    forkJoin({
      catalogo: this.api.practicasDelCatalogo(),
      conArancel: this.api.practicas({ financiadorId: null, planId: null, consultorioId: null }),
      servicios: this.api.servicios(),
    }).subscribe({
      next: ({ catalogo, conArancel, servicios }) => {
        this.servicios.set(servicios);
        this.estado.set({ tipo: 'listo', pagina: unir(catalogo, conArancel) });
      },
      error: (error: unknown) =>
        this.estado.set({
          tipo: 'error',
          mensaje: traducirErrorContracting(error, 'practica').mensaje,
          faltaContexto: false,
        }),
    });
  }

  protected pesos(valor: number | null): string {
    return valor === null ? 'Sin arancel' : `$ ${formatearImporte(valor)}`;
  }

  protected escrito(practica: PracticaConArancel): Edicion {
    return this.ediciones().get(practica.id) ?? { arancel: '', servicioId: '' };
  }

  protected servicioDe(practica: PracticaConArancel): string {
    return this.escrito(practica).servicioId;
  }

  protected editar(id: number, cambio: Partial<Edicion>): void {
    this.ediciones.update((actual) => {
      const nuevo = new Map(actual);
      nuevo.set(id, { ...(actual.get(id) ?? { arancel: '', servicioId: '' }), ...cambio });
      return nuevo;
    });
  }

  protected alternar(id: number): void {
    this.elegidas.update((actual) => {
      const nuevo = new Set(actual);
      if (!nuevo.delete(id)) {
        nuevo.add(id);
      }
      return nuevo;
    });
  }

  protected alternarVisibles(): void {
    const marcar = !this.todasVisiblesElegidas();
    this.elegidas.update((actual) => {
      const nuevo = new Set(actual);
      for (const p of this.visibles()) {
        if (marcar) {
          nuevo.add(p.id);
        } else {
          nuevo.delete(p.id);
        }
      }
      return nuevo;
    });
  }

  /** Escribe el arancel (y el servicio, si se eligió) en cada práctica elegida. */
  protected aplicarALasElegidas(): void {
    const arancel = this.arancelEnLote().trim();
    const servicio = this.servicioEnLote();
    if (arancel === '' && servicio === '') {
      return;
    }
    for (const id of this.elegidas()) {
      this.editar(id, {
        ...(arancel === '' ? {} : { arancel }),
        ...(servicio === '' ? {} : { servicioId: servicio }),
      });
    }
    this.elegidas.set(new Set());
    this.arancelEnLote.set('');
    this.servicioEnLote.set('');
  }

  protected guardar(): void {
    if (this.enviando() || this.cambios().length === 0) {
      return;
    }
    for (const p of this.cambios()) {
      const valor = numeroDeclarado(this.escrito(p).arancel);
      if (valor === null || valor < 0) {
        this.error.set(`${p.nombre}: el arancel tiene que ser un número, 0 o más.`);
        return;
      }
      if (p.arancel === null && this.servicioDe(p) === '') {
        this.error.set(`${p.nombre}: elegí el servicio al que pertenece.`);
        return;
      }
    }
    this.error.set(null);
    this.resultado.set(null);
    this.enviando.set(true);
    from(this.cambios())
      .pipe(
        concatMap((p) =>
          this.api
            .definirArancel(p.id, {
              arancel: numeroDeclarado(this.escrito(p).arancel) as number,
              expectedVersion: p.version,
              servicioId: p.arancel === null ? Number(this.servicioDe(p)) : undefined,
            })
            .pipe(
              map(() => null),
              catchError((error: unknown) =>
                of(`${p.nombre}: ${traducirErrorContracting(error, 'practica').mensaje}`),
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
}

/** El catálogo entero, con el arancel de las que ya tienen. Ordenadas por nombre. */
export function unir(
  catalogo: readonly { id: number; codigo: string; nombre: string }[],
  conArancel: readonly CoberturaPracticaResponse[],
): PracticaConArancel[] {
  const porId = new Map(
    conArancel.filter((p) => p.practicaId !== undefined).map((p) => [p.practicaId as number, p]),
  );
  const filas = new Map<number, PracticaConArancel>();
  for (const c of catalogo) {
    const precio = porId.get(c.id);
    filas.set(c.id, {
      id: c.id,
      codigo: c.codigo,
      nombre: c.nombre,
      arancel: precio?.arancel ?? null,
      version: precio?.arancelVersion,
      servicioId: precio?.servicioId ?? null,
      servicioNombre: precio?.servicioNombre ?? null,
    });
  }
  for (const [id, p] of porId) {
    if (!filas.has(id)) {
      filas.set(id, {
        id,
        codigo: p.codigo ?? '',
        nombre: p.nombre ?? '',
        arancel: p.arancel ?? null,
        version: p.arancelVersion,
        servicioId: p.servicioId ?? null,
        servicioNombre: p.servicioNombre ?? null,
      });
    }
  }
  return [...filas.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}
