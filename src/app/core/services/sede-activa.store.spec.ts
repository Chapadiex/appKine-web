import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { provideApi } from '../../api/generated/provide-api';
import { SedeActivaStore } from './sede-activa.store';
import { TenantContextStore } from './tenant-context.store';

const UBICACION = '/api/v1/organizations/1/consultorios/10/ubicacion';

/**
 * La sede activa sale de la lectura liviana de ubicación (contrato 0.241.0), que pide `turno:read`
 * sobre la sede: la recepción y los profesionales ven la dirección y "Cómo llegar". La ficha
 * completa (`GET .../consultorios/{id}`) exigía `consultorio:manage` y les daba 403.
 */
describe('SedeActivaStore', () => {
  let store: SedeActivaStore;
  let tenant: TenantContextStore;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideApi('')],
    });
    store = TestBed.inject(SedeActivaStore);
    tenant = TestBed.inject(TenantContextStore);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('lee la ubicación liviana una sola vez por contexto, no la ficha completa', () => {
    tenant.select({ organizationId: 1, organizationName: 'Centro', consultorioId: 10 });
    store.asegurarCargada();
    store.asegurarCargada();

    httpMock.expectOne(UBICACION).flush({
      id: 10,
      name: 'Sede Centro',
      direccionFormateada: 'Av. Colón 1234, Córdoba',
      direccionPublica: true,
      ubicacion: { latitud: -31.42, longitud: -64.18, origen: 'GEOCODIFICADA' },
    });
    httpMock.expectNone('/api/v1/organizations/1/consultorios/10');

    expect(store.sede()?.direccionFormateada).toBe('Av. Colón 1234, Córdoba');
    expect(store.sede()?.ubicacion?.latitud).toBe(-31.42);
  });

  it('un 403 deja la sede en null y cambiar de sede invalida lo leído', () => {
    tenant.select({ organizationId: 1, organizationName: 'Centro', consultorioId: 10 });
    store.asegurarCargada();
    httpMock
      .expectOne(UBICACION)
      .flush({ type: 'forbidden' }, { status: 403, statusText: 'Forbidden' });
    expect(store.sede()).toBeNull();

    tenant.select({ organizationId: 1, organizationName: 'Centro', consultorioId: 11 });
    store.asegurarCargada();
    httpMock
      .expectOne('/api/v1/organizations/1/consultorios/11/ubicacion')
      .flush({ id: 11, name: 'Sede Norte', direccionPublica: true });
    expect(store.sede()?.name).toBe('Sede Norte');
  });
});
