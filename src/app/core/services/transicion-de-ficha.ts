import { ActivatedRouteSnapshot, ViewTransitionInfo } from '@angular/router';

/** El `personaId` de la ruta, si la pantalla es de una persona. */
function personaDe(raiz: ActivatedRouteSnapshot | null): string | null {
  for (let ruta = raiz; ruta !== null; ruta = ruta.firstChild) {
    const id = ruta.paramMap.get('personaId');
    if (id !== null) {
      return id;
    }
  }
  return null;
}

/**
 * Transicion entre pestanas de la ficha (09/12/2026): el contenido de abajo se funde en lugar de
 * reemplazarse de golpe, y la banda queda quieta (`view-transition-name` en `styles.css`). Solo
 * entre pantallas de la MISMA persona: en el resto de la app se navega como siempre, sin animar.
 */
export function soloEntrePestanasDeLaFicha({ transition, from, to }: ViewTransitionInfo): void {
  const persona = personaDe(to);
  if (persona === null || persona !== personaDe(from)) {
    transition.skipTransition();
  }
}
