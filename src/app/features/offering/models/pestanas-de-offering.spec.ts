import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { PERMISO_CONSULTORIO_MANAGE } from '../../../core/models/permisos';
import { PermissionsStore } from '../../../core/services/permissions.store';
import { pestanasDeOferta } from './pestanas-de-offering';

/**
 * Honorarios por clase se lista con `consultorio:manage` de la sede (`OfertaHonorarioClaseService`
 * `exigirLecturaDeGestion`): sin ese permiso la pestaña terminaba en 403.
 */
describe('pestanasDeOferta', () => {
  const permisos = signal<ReadonlySet<string>>(new Set());
  const store = { tiene: (p: string) => permisos().has(p) } as unknown as PermissionsStore;

  function etiquetas(): string[] {
    return TestBed.runInInjectionContext(() => pestanasDeOferta(9, store))().map(
      (pestana) => pestana.etiqueta,
    );
  }

  it('sin consultorio:manage no ofrece Honorarios por clase', () => {
    permisos.set(new Set());
    expect(etiquetas()).toEqual(['Habilitaciones', 'Precios particulares']);
  });

  it('con consultorio:manage la ofrece, y aparece apenas se otorga', () => {
    const pestanas = pestanasDeOferta(9, store);
    permisos.set(new Set());
    expect(pestanas().map((p) => p.etiqueta)).not.toContain('Honorarios por clase');

    permisos.set(new Set([PERMISO_CONSULTORIO_MANAGE]));
    expect(pestanas().map((p) => p.ruta)).toEqual([
      '/servicios/ofertas/9/habilitaciones',
      '/servicios/ofertas/9/precios',
      '/servicios/ofertas/9/honorarios',
    ]);
  });
});
