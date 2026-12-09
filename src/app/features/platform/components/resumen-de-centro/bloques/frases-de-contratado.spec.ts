import { nombreVisibleDePlan } from '../../../models/contratacion';
import { contenidoDeContratado, contenidoDeTopes } from './frases-de-contratado';

const base = {
  planCode: 'CRECIMIENTO',
  servicios: ['KINESIOLOGIA'],
  nivelIa: 'no' as const,
  ajustesLeidos: true,
};
const renglones = (d: Parameters<typeof contenidoDeContratado>[0]): readonly string[] =>
  contenidoDeContratado(d).renglones;

describe('contenidoDeContratado', () => {
  it('franja neutra con el nombre visible del plan', () => {
    const c = contenidoDeContratado(base);
    expect(c.estado.tono).toBe('neutro');
    expect(c.estado.texto).toMatch(/^Plan \S+/);
  });

  it('con un plan desconocido usa el nombre del servidor', () => {
    expect(
      contenidoDeContratado({ ...base, planCode: 'X', planName: 'Especial' }).estado.texto,
    ).toBe('Plan Especial');
  });

  it('servicios: uno, dos unidos con "+" y ninguno (el renglón no va)', () => {
    expect(renglones(base)).toEqual(['Kinesiología']);
    expect(renglones({ ...base, servicios: ['KINESIOLOGIA', 'ACTIVIDADES'] })).toEqual([
      'Kinesiología + Actividades',
    ]);
    expect(renglones({ ...base, servicios: [] })).toEqual([]);
    expect(renglones({ ...base, servicios: undefined })).toEqual([]);
  });

  it('IA integrada, propia y sin IA (no se dice nada)', () => {
    expect(renglones({ ...base, nivelIa: 'integrada' })).toEqual(['Kinesiología · IA']);
    expect(renglones({ ...base, nivelIa: 'propia' })).toEqual(['Kinesiología · IA con su clave']);
    expect(renglones({ ...base, servicios: [], nivelIa: 'integrada' })).toEqual(['IA']);
  });

  it('cambio programado, con y sin fecha', () => {
    const plan = nombreVisibleDePlan('RED');
    expect(
      renglones({ ...base, cambioProgramado: { planCode: 'RED', rigeDesde: '2027-01-15' } }),
    ).toEqual(['Kinesiología', `pasa a Plan ${plan} el 15/01`]);
    expect(renglones({ ...base, cambioProgramado: { planCode: 'RED' } })[1]).toBe(
      `pasa a Plan ${plan}`,
    );
  });

  it('sin cambio programado o sin poder leerlo, el renglón no va', () => {
    expect(renglones({ ...base, cambioProgramado: null })).toEqual(['Kinesiología']);
    const sinLeer = { ...base, ajustesLeidos: false, cambioProgramado: { planCode: 'RED' } };
    expect(renglones(sinLeer)).toEqual(['Kinesiología']);
  });

  it('solo lectura: franja de alerta, el renglón 1 lo dice y nunca hay más de dos', () => {
    const c = contenidoDeContratado({
      ...base,
      soloLectura: true,
      cambioProgramado: { planCode: 'RED', rigeDesde: '2027-01-15' },
    });
    expect(c.estado.tono).toBe('alerta');
    expect(c.renglones).toEqual(['en solo lectura', 'Kinesiología']);
  });
});

describe('contenidoDeTopes', () => {
  it('plan con todos los topes', () => {
    const c = contenidoDeTopes({ maxPacientes: 20, maxProfesionales: 2, maxSedes: 3 });
    expect(c.estado).toEqual({ tono: 'neutro', texto: 'Con topes' });
    expect(c.renglones).toEqual(['20 pacientes · 2 profesionales', '3 sedes']);
  });

  it('singulares', () => {
    const c = contenidoDeTopes({ maxPacientes: 1, maxProfesionales: 1, maxSedes: 1 });
    expect(c.renglones).toEqual(['1 paciente · 1 profesional', '1 sede']);
  });

  it('un tope nulo dentro de un plan con topes dice "sin tope"', () => {
    expect(contenidoDeTopes({ maxPacientes: 20, maxSedes: 1 }).renglones).toEqual([
      '20 pacientes · profesionales sin tope',
      '1 sede',
    ]);
    expect(contenidoDeTopes({ maxProfesionales: 2, maxSedes: null }).renglones).toEqual([
      'pacientes sin tope · 2 profesionales',
      'sedes sin tope',
    ]);
    expect(contenidoDeTopes({ maxSedes: 2 }).renglones[0]).toBe(
      'pacientes y profesionales sin tope',
    );
  });

  it('plan sin topes: franja verde y un solo renglón', () => {
    const c = contenidoDeTopes({ maxPacientes: null });
    expect(c.estado).toEqual({ tono: 'ok', texto: 'Sin topes' });
    expect(c.renglones).toEqual(['sin límite de pacientes', 'ni de profesionales']);
    expect(contenidoDeTopes({})).toEqual(c);
  });
});
