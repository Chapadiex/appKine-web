import { conOrigen, olvidarElOrigen, origenDeLaNavegacion, puedeVolverAtras } from './origen';

describe('origen de la navegación', () => {
  it('conOrigen y origenDeLaNavegacion van y vuelven', () => {
    const estado = conOrigen('Volver al Resumen', '/pacientes/1');
    expect(origenDeLaNavegacion(estado)).toEqual({
      texto: 'Volver al Resumen',
      url: '/pacientes/1',
    });
  });

  it('sin origen, o con uno mal formado, devuelve null', () => {
    expect(origenDeLaNavegacion(null)).toBeNull();
    expect(origenDeLaNavegacion({})).toBeNull();
    expect(origenDeLaNavegacion({ origen: { texto: 1, url: '/x' } })).toBeNull();
    expect(origenDeLaNavegacion({ origen: { texto: 'a' } })).toBeNull();
  });

  it('puedeVolverAtras: solo si hubo una navegación anterior en la sesión', () => {
    expect(puedeVolverAtras({ navigationId: 1 }, 5)).toBe(false);
    expect(puedeVolverAtras({ navigationId: 2 }, 5)).toBe(true);
    expect(puedeVolverAtras({ navigationId: 2 }, 1)).toBe(false);
    expect(puedeVolverAtras(null, 5)).toBe(false);
    expect(puedeVolverAtras({}, 5)).toBe(false);
  });

  it('olvidarElOrigen quita solo el origen del estado', () => {
    const reemplazar = vi.fn();
    olvidarElOrigen({
      state: { ...conOrigen('Volver', '/x'), navigationId: 4 },
      length: 3,
      replaceState: reemplazar,
    });
    expect(reemplazar).toHaveBeenCalledWith({ navigationId: 4 }, '');
  });

  it('olvidarElOrigen no toca nada si no hay origen', () => {
    const reemplazar = vi.fn();
    olvidarElOrigen({ state: { navigationId: 1 }, length: 1, replaceState: reemplazar });
    olvidarElOrigen({ state: null, length: 1, replaceState: reemplazar });
    expect(reemplazar).not.toHaveBeenCalled();
  });
});
