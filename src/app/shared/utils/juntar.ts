import { Observable, OperatorFunction } from 'rxjs';

/**
 * Junta en un lote lo que llega dentro de `ms` desde el primero. No es un debounce: un goteo
 * continuo no posterga la entrega.
 */
export function juntar<T>(ms: number): OperatorFunction<T, readonly T[]> {
  return (fuente) =>
    new Observable<readonly T[]>((suscriptor) => {
      let lote: T[] = [];
      let temporizador: ReturnType<typeof setTimeout> | null = null;
      const suscripcion = fuente.subscribe({
        next: (valor) => {
          lote.push(valor);
          temporizador ??= setTimeout(() => {
            const listo = lote;
            lote = [];
            temporizador = null;
            suscriptor.next(listo);
          }, ms);
        },
        error: (error: unknown) => suscriptor.error(error),
        complete: () => suscriptor.complete(),
      });
      return () => {
        if (temporizador !== null) {
          clearTimeout(temporizador);
        }
        suscripcion.unsubscribe();
      };
    });
}
