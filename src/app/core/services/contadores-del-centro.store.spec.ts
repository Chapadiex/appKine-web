import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { ColaboradoresService } from '../../api/generated/api/colaboradores.service';
import { OrganizacionesService } from '../../api/generated/api/organizaciones.service';
import { ContadoresDelCentroStore } from './contadores-del-centro.store';
import { PermissionsStore } from './permissions.store';
import { SessionService } from './session.service';
import { TenantContextStore } from './tenant-context.store';

describe('ContadoresDelCentroStore', () => {
  const organizacion = signal<number | null>(7);
  const permisosCargados = signal(true);
  let tieneColaboradores = true;
  const listOrganizationConsultorios = vi.fn();
  const listMemberships = vi.fn();

  beforeEach(() => {
    organizacion.set(7);
    permisosCargados.set(true);
    tieneColaboradores = true;
    listOrganizationConsultorios.mockReset();
    listMemberships.mockReset();
    TestBed.configureTestingModule({
      providers: [
        { provide: OrganizacionesService, useValue: { listOrganizationConsultorios } },
        { provide: ColaboradoresService, useValue: { listMemberships } },
        {
          provide: PermissionsStore,
          useValue: { cargados: permisosCargados, tiene: () => tieneColaboradores },
        },
        { provide: SessionService, useValue: { epocaDeIdentidad: signal(1) } },
        { provide: TenantContextStore, useValue: { organizationId: organizacion } },
      ],
    });
  });

  it('cuenta las sedes activas y los colaboradores activos', () => {
    listOrganizationConsultorios.mockReturnValue(of({ totalElements: 2 }));
    listMemberships.mockReturnValue(
      of({ content: [{ estado: 'ACTIVA' }, { estado: 'REVOCADA' }, { estado: 'ACTIVA' }] }),
    );
    const store = TestBed.inject(ContadoresDelCentroStore);
    expect(store.cargados()).toBe(false);

    store.refrescar();

    expect(store.cargados()).toBe(true);
    expect(store.valor('sedes')).toBe(2);
    expect(store.valor('colaboradores')).toBe(2);
    expect(listOrganizationConsultorios).toHaveBeenCalledWith({
      orgId: 7,
      estado: 'ACTIVO',
      size: 1,
    });
  });

  it('sin permiso de colaboradores no los pide, y un fallo deja el contador en null', () => {
    tieneColaboradores = false;
    listOrganizationConsultorios.mockReturnValue(throwError(() => new Error('red')));
    const store = TestBed.inject(ContadoresDelCentroStore);

    store.refrescar();

    expect(listMemberships).not.toHaveBeenCalled();
    expect(store.sedes()).toBeNull();
    expect(store.colaboradores()).toBeNull();
    expect(store.cargados()).toBe(true);
  });

  it('cambiar de centro o recibir los permisos invalida los numeros', () => {
    listOrganizationConsultorios.mockReturnValue(of({ totalElements: 1 }));
    listMemberships.mockReturnValue(of({ content: [] }));
    const store = TestBed.inject(ContadoresDelCentroStore);
    store.refrescar();
    expect(store.sedes()).toBe(1);

    permisosCargados.set(false);
    expect(store.cargados()).toBe(false);
    permisosCargados.set(true);
    organizacion.set(8);
    expect(store.sedes()).toBeNull();

    organizacion.set(null);
    store.refrescar();
    expect(listOrganizationConsultorios).toHaveBeenCalledTimes(1);
  });

  it('no repite un pedido en vuelo ni guarda la respuesta de otro centro', () => {
    const sedes = new Subject<{ totalElements: number }>();
    listOrganizationConsultorios.mockReturnValue(sedes);
    listMemberships.mockReturnValue(of({ content: [] }));
    const store = TestBed.inject(ContadoresDelCentroStore);

    store.refrescar();
    store.refrescar();
    expect(listOrganizationConsultorios).toHaveBeenCalledTimes(1);

    organizacion.set(9);
    sedes.next({ totalElements: 5 });
    sedes.complete();
    expect(store.sedes()).toBeNull();
  });
});
