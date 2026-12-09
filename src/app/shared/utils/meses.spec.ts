import { diaYMes, mesSiguiente, nombreDelMes } from './meses';

describe('meses', () => {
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
