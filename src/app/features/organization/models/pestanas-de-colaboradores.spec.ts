import { signal } from '@angular/core';

import { PERMISO_COLABORADOR_MANAGE } from '../../../core/models/permisos';
import { PermissionsStore } from '../../../core/services/permissions.store';
import { pestanasDeColaboradores } from './pestanas-de-colaboradores';

/**
 * Notificaciones se lista con `colaborador:manage` sobre el centro entero (la API no pasa sede):
 * quien administra una sola sede no la puede abrir. Invitaciones, con cualquier alcance.
 */
describe('pestanasDeColaboradores', () => {
  const deLaSede = signal<ReadonlySet<string>>(new Set());
  const delCentro = signal<ReadonlySet<string>>(new Set());
  const store = {
    tiene: (p: string) => deLaSede().has(p) || delCentro().has(p),
    tieneEnTodoElCentro: (p: string) => delCentro().has(p),
  } as unknown as PermissionsStore;
  const etiquetas = (pestanas: ReturnType<typeof pestanasDeColaboradores>) =>
    pestanas().map((p) => p.etiqueta);

  beforeEach(() => {
    deLaSede.set(new Set());
    delCentro.set(new Set());
  });

  it('sin colaborador:manage solo queda el listado', () => {
    expect(etiquetas(pestanasDeColaboradores(store))).toEqual(['Colaboradores']);
  });

  it('con colaborador:manage de una sede ofrece Invitaciones pero no Notificaciones', () => {
    deLaSede.set(new Set([PERMISO_COLABORADOR_MANAGE]));
    expect(etiquetas(pestanasDeColaboradores(store))).toEqual(['Colaboradores', 'Invitaciones']);
  });

  it('con colaborador:manage de todo el centro ofrece las tres, apenas se otorga', () => {
    const pestanas = pestanasDeColaboradores(store);
    expect(etiquetas(pestanas)).toEqual(['Colaboradores']);

    delCentro.set(new Set([PERMISO_COLABORADOR_MANAGE]));
    expect(etiquetas(pestanas)).toEqual(['Colaboradores', 'Invitaciones', 'Notificaciones']);
  });
});
