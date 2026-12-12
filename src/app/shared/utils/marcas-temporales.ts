import { signal } from '@angular/core';

/** Cuanto queda marcado lo que acaba de cambiar. */
export const DURACION_DE_MARCA_MS = 6000;

/** Claves marcadas por unos segundos (lo que acaba de entrar o cambiar en una pantalla). */
export class MarcasTemporales<T> {
  private readonly marcadas = signal<ReadonlySet<T>>(new Set());
  private readonly temporizadores = new Map<T, ReturnType<typeof setTimeout>>();

  tiene(clave: T): boolean {
    return this.marcadas().has(clave);
  }

  marcar(claves: Iterable<T>): void {
    const nuevas = [...claves];
    if (nuevas.length === 0) {
      return;
    }
    this.marcadas.update((actuales) => new Set([...actuales, ...nuevas]));
    for (const clave of nuevas) {
      clearTimeout(this.temporizadores.get(clave));
      this.temporizadores.set(
        clave,
        setTimeout(() => this.quitar(clave), DURACION_DE_MARCA_MS),
      );
    }
  }

  limpiar(): void {
    this.temporizadores.forEach((t) => clearTimeout(t));
    this.temporizadores.clear();
    this.marcadas.set(new Set());
  }

  private quitar(clave: T): void {
    this.temporizadores.delete(clave);
    this.marcadas.update((actuales) => new Set([...actuales].filter((c) => c !== clave)));
  }
}
