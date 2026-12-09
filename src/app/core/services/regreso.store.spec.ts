import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { vi } from 'vitest';

import { RegresoStore } from './regreso.store';

describe('RegresoStore', () => {
  const navigateByUrl = vi.fn(() => Promise.resolve(true));

  function crear(): RegresoStore {
    TestBed.configureTestingModule({
      providers: [{ provide: Router, useValue: { navigateByUrl } }],
    });
    return TestBed.inject(RegresoStore);
  }

  it('vuelve a la URL de origen y entrega lo abierto una sola vez, a quien lo pide por su clave', async () => {
    const regresos = crear();
    regresos.recordar({ etiqueta: 'Volver a la caja', url: '/caja', clave: 'caja', valor: 7 });

    const alLlegar = vi.fn();
    regresos.volver(alLlegar);
    await Promise.resolve();
    await Promise.resolve();

    expect(navigateByUrl).toHaveBeenCalledWith('/caja');
    expect(alLlegar).toHaveBeenCalled();
    expect(regresos.regreso()).toBeNull();
    expect(regresos.tomar('otra')).toBeNull();
    expect(regresos.tomar<number>('caja')).toBe(7);
    expect(regresos.tomar('caja')).toBeNull();
  });

  it('sin regreso no navega, y olvidar lo descarta', () => {
    const regresos = crear();
    navigateByUrl.mockClear();
    regresos.volver();
    expect(navigateByUrl).not.toHaveBeenCalled();

    regresos.recordar({ etiqueta: 'Volver', url: '/agenda' });
    regresos.olvidar();
    expect(regresos.regreso()).toBeNull();
  });
});
