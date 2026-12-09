import { nombreVisibleDePlan } from '../../../models/contratacion';
import { contenidoDeContratado } from './frases-de-contratado';

const base = {
  planCode: 'CRECIMIENTO',
  servicios: ['KINESIOLOGIA'],
  nivelIa: 'no' as const,
  ajustesLeidos: true,
};
const textos = (d: Parameters<typeof contenidoDeContratado>[0]): string[] =>
  contenidoDeContratado(d).frases.map((f) => f.texto);

describe('contenidoDeContratado', () => {
  it('titular con el nombre visible y sin bajada', () => {
    const c = contenidoDeContratado(base);
    expect(c.titular).toMatch(/^Plan \S+/);
    expect(c.bajada).toBeNull();
    expect(c.estado).toBeNull();
  });

  it('con un plan desconocido usa el nombre del servidor', () => {
    expect(contenidoDeContratado({ ...base, planCode: 'X', planName: 'Especial' }).titular).toBe(
      'Plan Especial',
    );
  });

  it('servicios: uno, dos y ninguno (la frase no va)', () => {
    expect(textos(base)[0]).toBe('Servicios: Kinesiología.');
    expect(textos({ ...base, servicios: ['KINESIOLOGIA', 'ACTIVIDADES'] })[0]).toBe(
      'Servicios: Kinesiología y Actividades.',
    );
    expect(textos({ ...base, servicios: [] })).not.toContain('Servicios: .');
    expect(textos({ ...base, servicios: undefined }).join(' ')).not.toContain('Servicios');
  });

  it('IA integrada, propia y sin IA', () => {
    expect(textos({ ...base, nivelIa: 'integrada' })).toContain('Con IA integrada.');
    expect(textos({ ...base, nivelIa: 'propia' })).toContain('Usa IA con su propia clave.');
    expect(textos(base)).toContain('Sin IA.');
  });

  it('cambio programado, con y sin fecha', () => {
    const programado = { planCode: 'RED', rigeDesde: '2027-01-15' };
    const t = textos({ ...base, cambioProgramado: programado });
    expect(t).toContain(`Pasa a Plan ${nombreVisibleDePlan('RED')} el 15/01.`);
    expect(t).not.toContain('Sin cambios programados.');
    expect(textos({ ...base, cambioProgramado: { planCode: 'RED' } })).toContain(
      `Pasa a Plan ${nombreVisibleDePlan('RED')}.`,
    );
  });

  it('sin cambio programado', () => {
    expect(textos({ ...base, cambioProgramado: null })).toContain('Sin cambios programados.');
  });

  it('si no se pudo leer el cambio, la frase no va', () => {
    const t = textos({ ...base, ajustesLeidos: false });
    expect(t).toEqual(['Servicios: Kinesiología.', 'Sin IA.']);
  });

  it('solo lectura marca el estado y nunca hay más de tres frases', () => {
    const c = contenidoDeContratado({ ...base, soloLectura: true, cambioProgramado: null });
    expect(c.estado).toEqual({ texto: 'Solo lectura', tono: 'suspendida' });
    expect(c.frases.length).toBeLessThanOrEqual(3);
    expect(c.frases.some((f) => f.aviso)).toBe(false);
  });
});
