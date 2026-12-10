import { Injectable, Signal, TemplateRef, computed, linkedSignal, signal } from '@angular/core';

import type { ModeloDeCabeceraDeFicha } from '../../shared/components/cabecera-de-ficha/cabecera-de-ficha-vista';

/** Lo que una pantalla le presta a la banda fija: todo como signal, lo lee el layout. */
export interface CabeceraPrestada {
  readonly modelo: Signal<ModeloDeCabeceraDeFicha | null>;
  readonly titulo: Signal<string | null>;
  readonly ayuda: Signal<TemplateRef<unknown> | undefined>;
  readonly acciones: Signal<TemplateRef<unknown> | undefined>;
}

/**
 * La banda de la ficha, fija entre pestanas (09/12/2026).
 *
 * <p><b>Por que.</b> Cada pestana de la ficha es una ruta hermana con su componente, y cada una
 * dibujaba su propia banda: al cambiar de pestana la banda se destruia y volvia a armarse, primero
 * vacia ("Ficha de la persona", sin pestanas que dependen de que sea paciente) y despues con la
 * persona. Parecia una recarga, y las pestanas quedaban a otra altura en cada pantalla.
 *
 * <p><b>Como.</b> La banda la dibuja el layout raiz (`app.html`), arriba del `router-outlet`, asi
 * que sobrevive a la navegacion entre pestanas. Cada pantalla le presta su modelo, su titulo y
 * sus ranuras con `app-cabecera-de-ficha`, que se anota aca al construirse y se borra al
 * destruirse. Es una pila: una pantalla que se arma antes de que la anterior termine de irse no
 * pisa a nadie.
 *
 * <p>No guarda datos de la persona: eso es de `cabeceraDePersona`. Esta es solo la ranura.
 */
@Injectable({ providedIn: 'root' })
export class CabeceraDeFichaFijaStore {
  private readonly prestadas = signal<readonly CabeceraPrestada[]>([]);

  /** La de la pantalla a la vista, o `null` fuera de la ficha. */
  readonly actual = computed(() => this.prestadas().at(-1) ?? null);

  /**
   * El modelo a dibujar. La pantalla que llega lee sus inputs un instante despues de anotarse:
   * mientras tanto sigue el de la anterior, que es de la misma persona.
   */
  readonly modelo = linkedSignal<ModeloDeCabeceraDeFicha | null, ModeloDeCabeceraDeFicha | null>({
    source: () => this.actual()?.modelo() ?? null,
    computation: (nuevo, anterior) =>
      nuevo ?? (this.actual() === null ? null : (anterior?.value ?? null)),
  });

  /** Anota la banda de una pantalla. Devuelve como borrarla. */
  prestar(cabecera: CabeceraPrestada): () => void {
    this.prestadas.update((lista) => [...lista, cabecera]);
    return () => this.prestadas.update((lista) => lista.filter((otra) => otra !== cabecera));
  }
}
