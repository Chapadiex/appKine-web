import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { HuecoLiberado } from '../../../api/generated/model/hueco-liberado';
import { FlujoDeTurnosStore } from '../../../core/services/flujo-de-turnos.store';
import { PermissionsStore } from '../../../core/services/permissions.store';
import { TenantContextStore } from '../../../core/services/tenant-context.store';
import { pestanasDeAgenda } from '../models/pestanas-de-agenda';
import { HuecosLiberadosStore } from './huecos-liberados.store';
import { SchedulingApi } from './scheduling-api';

const HUECO: HuecoLiberado = { turnoId: 1005, ofertaNombre: 'Kinesiología general', enEspera: 1 };

function armar(opciones: { consultorioId?: number | null; puede?: boolean; respuesta?: unknown }) {
  const epoch = signal(0);
  const cambios = signal(0);
  const pedidos: number[] = [];
  TestBed.configureTestingModule({
    providers: [
      {
        provide: SchedulingApi,
        useValue: {
          huecosLiberados: (consultorioId: number) => {
            pedidos.push(consultorioId);
            return opciones.respuesta ?? of([HUECO]);
          },
        },
      },
      {
        provide: TenantContextStore,
        useValue: {
          contextEpoch: epoch,
          consultorioId: () => (opciones.consultorioId === undefined ? 7 : opciones.consultorioId),
        },
      },
      { provide: PermissionsStore, useValue: { tiene: () => opciones.puede ?? true } },
      { provide: FlujoDeTurnosStore, useValue: { cambios } },
    ],
  });
  const store = TestBed.inject(HuecosLiberadosStore);
  TestBed.tick();
  return { store, pedidos, epoch, cambios };
}

describe('HuecosLiberadosStore', () => {
  it('lee los horarios de la sede y se relee cuando el flujo toca un turno', () => {
    const { store, pedidos, cambios } = armar({});
    expect(store.cantidad()).toBe(1);
    expect(pedidos).toEqual([7]);

    cambios.set(1);
    TestBed.tick();
    expect(pedidos).toEqual([7, 7]);
  });

  it('sin sede o sin turno:read no pide nada, y un error deja el contador en cero', () => {
    expect(armar({ consultorioId: null }).pedidos).toEqual([]);
    TestBed.resetTestingModule();
    expect(armar({ puede: false }).pedidos).toEqual([]);
    TestBed.resetTestingModule();
    expect(armar({ respuesta: throwError(() => new Error('caida')) }).store.cantidad()).toBe(0);
  });

  it('una respuesta vieja no pisa la última pedida', () => {
    const lenta = new Subject<HuecoLiberado[]>();
    const { store } = armar({ respuesta: lenta });
    store.releer();
    lenta.next([HUECO]);
    expect(store.cantidad()).toBe(1);
  });

  it('la pestaña de la lista de espera lleva el contador', () => {
    const lista = pestanasDeAgenda(true, 3).find((p) => p.ruta === '/agenda/lista-de-espera');
    expect(lista?.contador).toBe(3);
    expect(pestanasDeAgenda(false).some((p) => p.ruta === '/agenda/lista-de-espera')).toBe(false);
  });
});
