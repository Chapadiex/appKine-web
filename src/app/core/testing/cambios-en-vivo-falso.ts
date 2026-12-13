import { Subject, filter } from 'rxjs';

import { CambioEnVivo, TemaEnVivo } from '../services/cambios-en-vivo';

/** `CambiosEnVivo` sin red, para los specs de las pantallas que se actualizan solas. */
export class CambiosEnVivoFalso {
  private readonly eventos = new Subject<CambioEnVivo>();
  readonly reconectado = new Subject<void>();

  cambios(tema: TemaEnVivo) {
    return this.eventos.pipe(filter((c) => c.tema === tema));
  }

  emitir(cambio: Partial<CambioEnVivo> & Pick<CambioEnVivo, 'tema'>): void {
    this.eventos.next({
      tipo: 'alta',
      ids: [],
      personaIds: [],
      cuentaId: null,
      propio: false,
      ...cambio,
    });
  }
}

/** Lo que tardan las pantallas en juntar eventos antes de releer, con margen. */
export function pasarLaEsperaDeEventos(): Promise<void> {
  return new Promise((resolver) => setTimeout(resolver, 450));
}
