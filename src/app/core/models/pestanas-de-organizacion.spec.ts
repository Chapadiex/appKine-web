import { signal } from '@angular/core';

import { PermissionsStore } from '../services/permissions.store';
import { PERMISO_CONSULTORIO_MANAGE } from './permisos';
import { pestanasDeOrganizacion } from './pestanas-de-organizacion';

/** La política de enmienda exige `consultorio:manage` de la organización, no de una sede. */
describe('pestanasDeOrganizacion', () => {
  const deLaSede = signal<ReadonlySet<string>>(new Set());
  const delCentro = signal<ReadonlySet<string>>(new Set());
  const store = {
    tiene: (p: string) => deLaSede().has(p) || delCentro().has(p),
    tieneEnTodoElCentro: (p: string) => delCentro().has(p),
  } as unknown as PermissionsStore;

  it('con consultorio:manage de una sede no ofrece la política de enmienda', () => {
    deLaSede.set(new Set([PERMISO_CONSULTORIO_MANAGE]));
    delCentro.set(new Set());
    const etiquetas = pestanasDeOrganizacion(store)().map((p) => p.etiqueta);
    expect(etiquetas).toEqual(['Datos del centro']);
  });

  it('con consultorio:manage de todo el centro la ofrece', () => {
    deLaSede.set(new Set());
    delCentro.set(new Set([PERMISO_CONSULTORIO_MANAGE]));
    const etiquetas = pestanasDeOrganizacion(store)().map((p) => p.etiqueta);
    expect(etiquetas).toEqual(['Datos del centro', 'Política de enmienda']);
  });
});
