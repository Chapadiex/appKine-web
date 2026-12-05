import { Icono } from '../../../../shared/components/icono/icono';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { Observable } from 'rxjs';

import { ColaboradoresService } from '../../../../api/generated/api/colaboradores.service';
import { PermisoDePlantilla } from '../../../../api/generated/model/permiso-de-plantilla';
import { PlantillaDeRol } from '../../../../api/generated/model/plantilla-de-rol';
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
import { OpcionChip } from '../../../../shared/components/chips/chips';
import { Segmentado } from '../../../../shared/components/segmentado/segmentado';
import { Pestanas } from '../../../../shared/components/pestanas/pestanas';

type Rol = 'ADMINISTRATIVO' | 'PROFESIONAL';

const ROLES: readonly OpcionChip[] = [
  { valor: 'ADMINISTRATIVO', etiqueta: 'Secretaría' },
  { valor: 'PROFESIONAL', etiqueta: 'Profesional' },
];

/** Una pantalla del menú con sus permisos: la hoja del árbol. */
interface GrupoDePermisos {
  readonly clave: string;
  readonly nombre: string;
  readonly permisos: readonly PermisoDePlantilla[];
}

/** Un grupo del menú lateral con sus pantallas: el primer nivel del árbol. */
interface SeccionDePermisos {
  readonly clave: string;
  readonly nombre: string;
  readonly pantallas: readonly GrupoDePermisos[];
}

/**
 * Organización → Permisos por rol (contrato 0.215.0).
 *
 * <p>El ORG_ADMIN marca, pantalla por pantalla, qué puede hacer la secretaría y el profesional en su
 * centro. Parte de la plantilla por defecto que trae AKINE. Marcar un permiso marca los que necesita
 * y desmarcarlo desmarca los que dependen de él, así nunca se arma una selección que el backend
 * rechace. Se guarda con la versión leída: un 409 vuelve a leer y avisa.
 */
@Component({
  selector: 'app-permisos-por-rol-page',
  imports: [CabeceraDePagina, Pestanas, Ayuda, Alerta, Segmentado, Icono],
  templateUrl: './permisos-por-rol-page.html',
  styleUrls: ['../../organization.css', './permisos-por-rol-page.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PermisosPorRolPage {
  protected readonly pestanasDeOrganizacion = pestanasDeOrganizacion(inject(PermissionsStore));
  protected readonly etiquetaDePestanasDeOrganizacion = ETIQUETA_PESTANAS_DE_ORGANIZACION;
  protected readonly roles = ROLES;

  private readonly api = inject(ColaboradoresService);
  private readonly tenant = inject(TenantContextStore);
  private readonly avisos = inject(AvisosStore);

  protected readonly rol = signal<Rol>('ADMINISTRATIVO');
  protected readonly estado = signal<'cargando' | 'listo' | 'error'>('cargando');
  protected readonly mensajeDeCarga = signal('');
  protected readonly guardando = signal(false);
  protected readonly confirmandoRestablecer = signal(false);
  protected readonly errorAlGuardar = signal<{
    readonly cambio: boolean;
    readonly mensaje: string;
  } | null>(null);

  protected readonly plantilla = signal<PlantillaDeRol | null>(null);
  protected readonly marcados = signal<ReadonlySet<string>>(new Set());

  /** El árbol del menú: grupo, pantalla y permisos, en el orden en que llegan. */
  protected readonly arbol = computed<readonly SeccionDePermisos[]>(() => {
    const secciones: SeccionDePermisos[] = [];
    for (const permiso of this.plantilla()?.permisos ?? []) {
      let seccion = secciones.at(-1);
      if (seccion?.clave !== permiso.seccion) {
        seccion = { clave: permiso.seccion, nombre: permiso.seccionNombre, pantallas: [] };
        secciones.push(seccion);
      }
      const pantallas = seccion.pantallas as GrupoDePermisos[];
      const ultima = pantallas.at(-1);
      if (ultima?.clave === permiso.grupo) {
        (ultima.permisos as PermisoDePlantilla[]).push(permiso);
      } else {
        pantallas.push({ clave: permiso.grupo, nombre: permiso.grupoNombre, permisos: [permiso] });
      }
    }
    return secciones;
  });

  private readonly claveElegida = signal<string | null>(null);

  /** La pantalla abierta a la derecha; si la elegida ya no está, la primera. */
  protected readonly pantalla = computed<GrupoDePermisos | null>(() => {
    const todas = this.arbol().flatMap((s) => s.pantallas);
    return todas.find((p) => p.clave === this.claveElegida()) ?? todas[0] ?? null;
  });

  private readonly guardados = computed(
    () => new Set((this.plantilla()?.permisos ?? []).filter((p) => p.marcado).map((p) => p.codigo)),
  );

  protected readonly sinCambios = computed(() => mismosCodigos(this.marcados(), this.guardados()));

  /** Si lo que está en pantalla difiere de la plantilla por defecto. */
  protected readonly distintaDeLaPorDefecto = computed(() => {
    const porDefecto = new Set(
      (this.plantilla()?.permisos ?? []).filter((p) => p.porDefecto).map((p) => p.codigo),
    );
    return !mismosCodigos(this.marcados(), porDefecto);
  });

  protected readonly cantidadMarcada = computed(() => this.marcados().size);
  protected readonly cantidadTotal = computed(() => this.plantilla()?.permisos.length ?? 0);

  constructor() {
    effect(() => {
      this.tenant.contextEpoch();
      const rol = this.rol();
      untracked(() => {
        this.errorAlGuardar.set(null);
        this.confirmandoRestablecer.set(false);
        this.guardando.set(false);
        this.cargar(rol);
      });
    });
  }

  protected elegirRol(valor: string | null): void {
    if ((valor === 'ADMINISTRATIVO' || valor === 'PROFESIONAL') && valor !== this.rol()) {
      this.rol.set(valor);
    }
  }

  protected cargar(rol: Rol = this.rol()): void {
    const orgId = this.tenant.organizationId();
    if (orgId === null) {
      return;
    }
    this.estado.set('cargando');
    this.delPedidoActual(this.api.getPlantillaDeRol({ orgId, roleCode: rol })).subscribe({
      next: (plantilla) => {
        this.adoptar(plantilla);
        this.estado.set('listo');
      },
      error: (error: unknown) => {
        this.mensajeDeCarga.set(mensajeDe(error));
        this.estado.set('error');
      },
    });
  }

  protected elegirPantalla(clave: string): void {
    this.claveElegida.set(clave);
  }

  protected cuantosMarcados(pantalla: GrupoDePermisos): number {
    return pantalla.permisos.filter((p) => this.marcados().has(p.codigo)).length;
  }

  /** Si la pantalla tiene algún permiso cambiado respecto de lo guardado. */
  protected conCambios(pantalla: GrupoDePermisos): boolean {
    const guardados = this.guardados();
    return pantalla.permisos.some((p) => this.marcados().has(p.codigo) !== guardados.has(p.codigo));
  }

  /** Marca o desmarca todos los permisos de una pantalla, con requisitos y dependientes. */
  protected marcarTodos(pantalla: GrupoDePermisos, marcar: boolean): void {
    const todos = this.plantilla()?.permisos ?? [];
    const siguiente = new Set(this.marcados());
    for (const permiso of pantalla.permisos) {
      if (marcar) {
        agregarConRequisitos(permiso.codigo, todos, siguiente);
      } else {
        quitarConDependientes(permiso.codigo, todos, siguiente);
      }
    }
    this.marcados.set(siguiente);
  }

  protected marcado(codigo: string): boolean {
    return this.marcados().has(codigo);
  }

  /** Marca con lo que necesita, o desmarca con lo que depende de él. */
  protected alternar(permiso: PermisoDePlantilla, marcar: boolean): void {
    const todos = this.plantilla()?.permisos ?? [];
    const siguiente = new Set(this.marcados());
    if (marcar) {
      agregarConRequisitos(permiso.codigo, todos, siguiente);
    } else {
      quitarConDependientes(permiso.codigo, todos, siguiente);
    }
    this.marcados.set(siguiente);
  }

  /** Nombres de lo que necesita un permiso, para la línea de ayuda debajo de la casilla. */
  protected nombresDeRequisitos(permiso: PermisoDePlantilla): string {
    const todos = this.plantilla()?.permisos ?? [];
    return permiso.requiere
      .map((codigo) => todos.find((p) => p.codigo === codigo)?.nombre ?? codigo)
      .join(' y ');
  }

  protected descartar(): void {
    this.marcados.set(this.guardados());
    this.errorAlGuardar.set(null);
  }

  protected guardar(): void {
    const orgId = this.tenant.organizationId();
    const actual = this.plantilla();
    if (orgId === null || actual === null || this.guardando() || this.sinCambios()) {
      return;
    }
    this.guardando.set(true);
    this.errorAlGuardar.set(null);
    this.delPedidoActual(
      this.api.guardarPlantillaDeRol({
        orgId,
        roleCode: actual.rol,
        guardarPlantillaDeRol: {
          permisos: [...this.marcados()],
          version: actual.version,
        },
      }),
    ).subscribe({
      next: (plantilla) => {
        this.guardando.set(false);
        this.adoptar(plantilla);
        this.avisos.exito(`Guardamos los permisos de ${this.nombreDelRol(plantilla.rol)}`);
      },
      error: (error: unknown) => this.alFallar(error, orgId),
    });
  }

  protected restablecer(): void {
    const orgId = this.tenant.organizationId();
    const actual = this.plantilla();
    if (orgId === null || actual === null || this.guardando()) {
      return;
    }
    this.guardando.set(true);
    this.errorAlGuardar.set(null);
    this.delPedidoActual(
      this.api.restablecerPlantillaDeRol({ orgId, roleCode: actual.rol }),
    ).subscribe({
      next: (plantilla) => {
        this.guardando.set(false);
        this.confirmandoRestablecer.set(false);
        this.adoptar(plantilla);
        this.avisos.exito(`${this.nombreDelRol(plantilla.rol)} volvió a la plantilla por defecto`);
      },
      error: (error: unknown) => this.alFallar(error, orgId),
    });
  }

  protected nombreDelRol(rol: string): string {
    return ROLES.find((r) => r.valor === rol)?.etiqueta ?? rol;
  }

  private alFallar(error: unknown, orgId: number): void {
    this.guardando.set(false);
    const cambio =
      error instanceof AkineHttpError && error.problemType === 'concurrent-modification';
    this.errorAlGuardar.set({
      cambio,
      mensaje: cambio
        ? 'Otra persona cambió la plantilla mientras la mirabas. Te mostramos lo que quedó guardado: revisalo y, si hace falta, volvé a marcar y guardar.'
        : mensajeDe(error),
    });
    if (cambio) {
      this.delPedidoActual(this.api.getPlantillaDeRol({ orgId, roleCode: this.rol() })).subscribe({
        next: (plantilla) => this.adoptar(plantilla),
        error: () => undefined,
      });
    }
  }

  private adoptar(plantilla: PlantillaDeRol): void {
    this.plantilla.set(plantilla);
    this.marcados.set(new Set(plantilla.permisos.filter((p) => p.marcado).map((p) => p.codigo)));
  }

  /** Descarta la respuesta de un pedido que salió con otro centro o con otro rol elegido. */
  private delPedidoActual<T>(pedido: Observable<T>): Observable<T> {
    const epoca = this.tenant.contextEpoch();
    const rol = this.rol();
    const vigente = (): boolean => this.tenant.contextEpoch() === epoca && this.rol() === rol;
    return new Observable<T>((destino) =>
      pedido.subscribe({
        next: (valor) => vigente() && destino.next(valor),
        error: (error: unknown) => vigente() && destino.error(error),
        complete: () => destino.complete(),
      }),
    );
  }
}

function agregarConRequisitos(
  codigo: string,
  todos: readonly PermisoDePlantilla[],
  marcados: Set<string>,
): void {
  if (marcados.has(codigo)) {
    return;
  }
  marcados.add(codigo);
  for (const requerido of todos.find((p) => p.codigo === codigo)?.requiere ?? []) {
    agregarConRequisitos(requerido, todos, marcados);
  }
}

function quitarConDependientes(
  codigo: string,
  todos: readonly PermisoDePlantilla[],
  marcados: Set<string>,
): void {
  if (!marcados.delete(codigo)) {
    return;
  }
  for (const dependiente of todos.filter((p) => p.requiere.includes(codigo))) {
    quitarConDependientes(dependiente.codigo, todos, marcados);
  }
}

function mismosCodigos(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((codigo) => b.has(codigo));
}

function mensajeDe(error: unknown): string {
  return error instanceof AkineHttpError ? error.mensaje : 'Volvé a intentar en un momento.';
}
