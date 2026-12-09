import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  IsActiveMatchOptions,
  NavigationEnd,
  Router,
  RouterLink,
  RouterLinkActive,
} from '@angular/router';
import { filter, map } from 'rxjs';

/** Una pestana: un enlace a una pantalla hermana de la seccion. */
export interface Pestana {
  readonly etiqueta: string;

  readonly ruta: string;

  /**
   * `true` para marcar la pestana solo cuando la URL es exactamente su ruta. Hace falta en la
   * pestana raiz de la seccion (`/agenda`), que si no quedaria marcada en todas sus hermanas.
   */
  readonly exacta?: boolean;

  /**
   * Otras rutas que también la marcan como actual (05/12/2026): una pestaña que agrupa pantallas
   * hermanas, como Coberturas con Órdenes y autorizaciones.
   */
  readonly tambien?: readonly string[];

  /**
   * Cantidad para mostrar al lado de la etiqueta (09/12/2026): un número que pide atención, como los
   * horarios liberados que le sirven a alguien de la lista de espera. Con 0 o sin valor no se muestra.
   */
  readonly contador?: number;
}

/**
 * Navegacion secundaria de una seccion (UX-01): las pantallas hermanas, una al lado de la otra,
 * con la actual marcada.
 *
 * <p><b>Son enlaces, no `role="tab"`.</b> Cada pestana es una ruta con su propia URL, su titulo
 * y su historial: el patron ARIA de tabs es para paneles dentro de una misma pagina, y usarlo
 * aca le diria al lector de pantalla que cambiar de pestana no cambia de pagina, que es falso.
 * Lo que marca la actual es `aria-current="page"`, como en la barra lateral.
 *
 * <p><b>No sabe de dominio.</b> Recibe etiquetas y rutas; quien la usa decide cuales y con que
 * permiso. Por eso vive en `shared/` (AGENT.md 4.1).
 *
 * <p><b>Hoja propia</b> para la lista y los enlaces; `.pestanas` (el `nav`) la aporta
 * `src/design-system.css`.
 */
@Component({
  selector: 'akine-pestanas, app-pestanas',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './pestanas.html',
  styleUrl: './pestanas.css',
})
export class Pestanas {
  /** Las pestanas, en orden. Con una sola no se renderiza nada: no hay entre que elegir. */
  readonly pestanas = input.required<readonly Pestana[]>();

  /** `aria-label` del `nav`. Ej: "Pantallas de la agenda". */
  readonly etiqueta = input.required<string>();

  /** Variante chica, para las sub-pestañas de una pestaña que agrupa pantallas. */
  readonly chicas = input(false);

  private readonly router = inject(Router);
  /** La URL actual como signal: con OnPush, `tambien` se reevalúa en cada navegación. */
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  /** `true` si la URL es una de las rutas extra de la pestaña. */
  protected porOtraRuta(pestana: Pestana): boolean {
    const camino = this.url().split(/[?#]/)[0];
    return (pestana.tambien ?? []).some((ruta) => camino === ruta || camino.startsWith(ruta + '/'));
  }

  /*
   * Solo cuenta el camino: `exact: true` comparaba tambien los parametros, y `/agenda?fecha=...`
   * dejaba sin marcar la pestaña Agenda en cuanto se movia la fecha (08/11/2026).
   */
  protected readonly COINCIDENCIA_EXACTA: IsActiveMatchOptions = {
    paths: 'exact',
    queryParams: 'ignored',
    matrixParams: 'ignored',
    fragment: 'ignored',
  };
  protected readonly COINCIDENCIA_PARCIAL: IsActiveMatchOptions = {
    ...this.COINCIDENCIA_EXACTA,
    paths: 'subset',
  };
}
