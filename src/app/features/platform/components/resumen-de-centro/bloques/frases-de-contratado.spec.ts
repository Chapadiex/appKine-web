import { nombreVisibleDePlan } from '../../../models/contratacion';
import { contenidoDeContratado } from './frases-de-contratado';

const base = {
  planCode: 'CRECIMIENTO',
  servicios: ['KINESIOLOGIA'],
  nivelIa: 'no' as const,
  ajustesLeidos: true,
};
const datos = (d: Parameters<typeof contenidoDeContratado>[0]): readonly string[] =>
  contenidoDeContratado(d).datos;

describe('contenidoDeContratado', () => {
  it('titular con el nombre visible, sin avisos', () => {
    const c = contenidoDeContratado(base);
    expect(c.titular).toMatch(/^Plan \S+/);
    expect(c.avisos).toEqual([]);
  });

  it('con un plan desconocido usa el nombre del servidor', () => {
    expect(contenidoDeContratado({ ...base, planCode: 'X', planName: 'Especial' }).titular).toBe(
      'Plan Especial',
    );
  });

  it('servicios: uno, dos unidos con "+" y ninguno (el dato no va)', () => {
    expect(datos(base)[0]).toBe('Kinesiología');
    expect(datos({ ...base, servicios: ['KINESIOLOGIA', 'ACTIVIDADES'] })[0]).toBe(
      'Kinesiología + Actividades',
    );
    expect(datos({ ...base, servicios: [] })).toEqual([]);
    expect(datos({ ...base, servicios: undefined })).toEqual([]);
  });

  it('IA integrada, propia y sin IA (no se dice nada)', () => {
    expect(datos({ ...base, nivelIa: 'integrada' })).toContain('IA');
    expect(datos({ ...base, nivelIa: 'propia' })).toContain('IA con su clave');
    expect(datos(base)).toEqual(['Kinesiología']);
  });

  it('cambio programado, con y sin fecha', () => {
    const programado = { planCode: 'RED', rigeDesde: '2027-01-15' };
    expect(datos({ ...base, cambioProgramado: programado })).toContain(
      `pasa a Plan ${nombreVisibleDePlan('RED')} el 15/01`,
    );
    expect(datos({ ...base, cambioProgramado: { planCode: 'RED' } })).toContain(
      `pasa a Plan ${nombreVisibleDePlan('RED')}`,
    );
  });

  it('sin cambio programado o sin poder leerlo, el dato no va', () => {
    expect(datos({ ...base, cambioProgramado: null })).toEqual(['Kinesiología']);
    const sinLeer = { ...base, ajustesLeidos: false, cambioProgramado: { planCode: 'RED' } };
    expect(datos(sinLeer)).toEqual(['Kinesiología']);
  });

  it('solo lectura es un aviso y los datos nunca pasan de tres', () => {
    const c = contenidoDeContratado({
      ...base,
      servicios: ['KINESIOLOGIA', 'ACTIVIDADES'],
      nivelIa: 'propia',
      soloLectura: true,
      cambioProgramado: { planCode: 'RED', rigeDesde: '2027-01-15' },
    });
    expect(c.avisos).toEqual(['solo lectura']);
    expect(c.datos.length).toBe(3);
  });
});
