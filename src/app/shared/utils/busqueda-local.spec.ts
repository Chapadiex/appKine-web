import { describe, expect, it } from 'vitest';

import {
  coincideConBusqueda,
  filtrarPorBusqueda,
  normalizarParaBuscar,
  palabrasDeBusqueda,
} from './busqueda-local';

describe('busqueda-local', () => {
  it('normaliza mayusculas, acentos y espacios', () => {
    expect(normalizarParaBuscar('  María  GÓMEZ ')).toBe('maria gomez');
    expect(normalizarParaBuscar(null)).toBe('');
    expect(normalizarParaBuscar(42)).toBe('42');
  });

  it('sin texto no filtra', () => {
    expect(palabrasDeBusqueda('   ')).toEqual([]);
    expect(coincideConBusqueda('', ['a'])).toBe(true);
    const filas = [1, 2];
    expect(filtrarPorBusqueda(filas, undefined, (n) => [n])).toBe(filas);
  });

  it('busca sin distinguir mayusculas ni acentos', () => {
    expect(coincideConBusqueda('maria', ['María', 'López'])).toBe(true);
    expect(coincideConBusqueda('LOPEZ', ['María', 'López'])).toBe(true);
  });

  it('varias palabras son un Y entre todos los datos, en cualquier orden', () => {
    const datos = ['Pérez', 'Ana', '30111222', 'Pendiente'];
    expect(coincideConBusqueda('ana pendiente', datos)).toBe(true);
    expect(coincideConBusqueda('pendiente 3011', datos)).toBe(true);
    expect(coincideConBusqueda('ana cancelado', datos)).toBe(false);
  });

  it('ignora datos vacios y filtra la lista', () => {
    const filas = [
      { n: 'Ana', e: null },
      { n: 'Beto', e: 'Confirmado' },
    ];
    expect(filtrarPorBusqueda(filas, 'confirmado', (f) => [f.n, f.e])).toEqual([filas[1]]);
  });
});
