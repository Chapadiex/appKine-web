import { formatearCupo, formatearDolares } from './dolares';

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
});
