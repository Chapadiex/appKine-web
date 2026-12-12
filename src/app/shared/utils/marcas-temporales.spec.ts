import { vi } from 'vitest';

import { MarcasTemporales } from './marcas-temporales';

describe('MarcasTemporales', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('la marca dura 6 segundos y volver a marcar la renueva', () => {
    const marcas = new MarcasTemporales<number>();
    marcas.marcar([1, 2]);
    vi.advanceTimersByTime(4000);
    marcas.marcar([2]);
    vi.advanceTimersByTime(2000);
    expect([marcas.tiene(1), marcas.tiene(2)]).toEqual([false, true]);
    vi.advanceTimersByTime(4000);
    expect(marcas.tiene(2)).toBe(false);
  });
});
