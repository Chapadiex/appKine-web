import { nombreVisibleDePlan } from '../../../models/contratacion';
import { contenidoDeContratado, contenidoDeTopes } from './frases-de-contratado';

const base = {
  planCode: 'CRECIMIENTO',
  servicios: ['KINESIOLOGIA'],
  nivelIa: 'no' as const,
  ajustesLeidos: true,
};
const textos = (d: Parameters<typeof contenidoDeContratado>[0]): readonly string[] =>
  contenidoDeContratado(d).renglones.map((r) => r.texto);

describe('contenidoDeContratado', () => {
  it('titular con el nombre visible del plan, sin atención', () => {
    const c = contenidoDeContratado(base);
    expect(c.titular).toMatch(/^Plan \S+/);
    expect(c.atencion).toBe(false);
  });

  it('con un plan desconocido usa el nombre del servidor', () => {
    expect(contenidoDeContratado({ ...base, planCode: 'X', planName: 'Especial' }).titular).toBe(
      'Plan Especial',
    );
  });

  it('servicios: uno, dos unidos con "y" y ninguno (el renglón no va)', () => {
    expect(textos(base)).toEqual(['Kinesiología']);
    expect(textos({ ...base, servicios: ['KINESIOLOGIA', 'ACTIVIDADES'] })).toEqual([
      'Kinesiología y Actividades',
    ]);
    expect(textos({ ...base, servicios: [] })).toEqual([]);
    expect(textos({ ...base, servicios: undefined })).toEqual([]);
  });

  it('IA integrada, propia y sin IA (no se dice nada)', () => {
    expect(textos({ ...base, nivelIa: 'integrada' })).toEqual(['Kinesiología', 'IA integrada']);
    expect(textos({ ...base, nivelIa: 'propia' })).toEqual([
      'Kinesiología',
      'IA con su propia clave',
    ]);
    expect(textos({ ...base, servicios: [], nivelIa: 'integrada' })).toEqual(['IA integrada']);
  });

  it('cambio programado, con y sin fecha', () => {
    const plan = nombreVisibleDePlan('RED');
    expect(
      textos({ ...base, cambioProgramado: { planCode: 'RED', rigeDesde: '2027-01-15' } }),
    ).toEqual(['Kinesiología', `Pasa a Plan ${plan} el 15/01`]);
    expect(textos({ ...base, cambioProgramado: { planCode: 'RED' } })[1]).toBe(
      `Pasa a Plan ${plan}`,
    );
  });

  it('sin cambio programado o sin poder leerlo, el renglón no va', () => {
    expect(textos({ ...base, cambioProgramado: null })).toEqual(['Kinesiología']);
    const sinLeer = { ...base, ajustesLeidos: false, cambioProgramado: { planCode: 'RED' } };
    expect(textos(sinLeer)).toEqual(['Kinesiología']);
  });

  it('solo lectura: atención, primer renglón en aviso y nunca más de tres', () => {
    const c = contenidoDeContratado({
      ...base,
      nivelIa: 'integrada',
      soloLectura: true,
      cambioProgramado: { planCode: 'RED', rigeDesde: '2027-01-15' },
    });
    expect(c.atencion).toBe(true);
    expect(c.renglones).toHaveLength(3);
    expect(c.renglones[0]).toEqual({ texto: 'En solo lectura', aviso: true });
    expect(c.renglones[1].texto).toBe('Kinesiología');
    expect(c.renglones[1].aviso).toBeUndefined();
  });
});

describe('contenidoDeTopes', () => {
  it('plan con todos los topes: tres renglones parejos, sin titular ni atención', () => {
    const c = contenidoDeTopes({ maxPacientes: 20, maxProfesionales: 2, maxSedes: 3 });
    expect(c.titular).toBeNull();
    expect(c.atencion).toBeUndefined();
    expect(c.renglones).toEqual([
      { fuerte: '20', texto: 'pacientes' },
      { fuerte: '2', texto: 'profesionales' },
      { fuerte: '3', texto: 'sedes' },
    ]);
  });

  it('singulares', () => {
    const c = contenidoDeTopes({ maxPacientes: 1, maxProfesionales: 1, maxSedes: 1 });
    expect(c.renglones).toEqual([
      { fuerte: '1', texto: 'paciente' },
      { fuerte: '1', texto: 'profesional' },
      { fuerte: '1', texto: 'sede' },
    ]);
  });

  it('un tope nulo dice "sin límite" al final', () => {
    expect(contenidoDeTopes({ maxPacientes: 20, maxSedes: 1 }).renglones).toEqual([
      { fuerte: '20', texto: 'pacientes' },
      { texto: 'Profesionales', fuerte: 'sin límite', fuerteAlFinal: true },
      { fuerte: '1', texto: 'sede' },
    ]);
    expect(contenidoDeTopes({ maxProfesionales: 2, maxSedes: null }).renglones[2]).toEqual({
      texto: 'Sedes',
      fuerte: 'sin límite',
      fuerteAlFinal: true,
    });
  });

  it('plan sin ningún tope: los tres sin límite', () => {
    const c = contenidoDeTopes({ maxPacientes: null });
    expect(c.renglones).toEqual([
      { texto: 'Pacientes', fuerte: 'sin límite', fuerteAlFinal: true },
      { texto: 'Profesionales', fuerte: 'sin límite', fuerteAlFinal: true },
      { texto: 'Sedes', fuerte: 'sin límite', fuerteAlFinal: true },
    ]);
    expect(contenidoDeTopes({})).toEqual(c);
  });
});
