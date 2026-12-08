import { diaYMes, formatearCupo, formatearDolares, mesSiguiente, nombreDelMes } from './dolares';

describe('dolares', () => {
  it('formatea con coma decimal y dos decimales', () => {
    expect(formatearDolares(12.4)).toBe('US$ 12,40');
    expect(formatearDolares(null)).toBe('');
    expect(formatearDolares(Number.NaN)).toBe('');
  });

  it('un cupo entero va sin decimales', () => {
    expect(formatearCupo(20)).toBe('US$ 20');
    expect(formatearCupo(12.5)).toBe('US$ 12,50');
  });

  it('nombra el mes y el siguiente, también al pasar de año', () => {
    expect(nombreDelMes('2026-12')).toBe('diciembre de 2026');
    expect(nombreDelMes('raro')).toBe('raro');
    expect(mesSiguiente('2026-12')).toBe('enero');
    expect(mesSiguiente('2026-03')).toBe('abril');
    expect(mesSiguiente('nada')).toBe('');
  });

  it('día y mes de una fecha', () => {
    expect(diaYMes('2026-12-24')).toBe('24/12');
    expect(diaYMes(undefined)).toBe('');
  });
});
