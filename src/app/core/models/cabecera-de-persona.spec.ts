import { PersonaResponse } from '../../api/generated/model/persona-response';
import { edadDePersona, migasDePersona, modeloDeCabeceraDePersona } from './cabecera-de-persona';
import {
  PERMISO_COBRO_REGISTER,
  PERMISO_HC_READ,
  PERMISO_PACIENTE_READ,
  PERMISO_PASE_READ,
} from './permisos';

const PACIENTE = {
  id: '7',
  apellido: 'Sintetica',
  nombre: 'Lucia',
  tipoDocumento: 'DNI',
  numeroDocumento: '30111222',
  estado: 'ACTIVO',
  esPaciente: true,
} as unknown as PersonaResponse;

const con =
  (...permisos: string[]) =>
  (permiso: string) =>
    permisos.includes(permiso);

const etiquetas = (m: ReturnType<typeof modeloDeCabeceraDePersona>) =>
  m.pestanas.map((p) => p.etiqueta);

describe('modeloDeCabeceraDePersona', () => {
  // En un centro de solo actividades la API responde 409 a coberturas, órdenes y autorizaciones.
  it('sin KINESIOLOGIA contratada ni en lectura no ofrece Coberturas', () => {
    const soloActividades = modeloDeCabeceraDePersona(
      { personaId: '7', persona: PACIENTE, actual: 'ficha' },
      con(PERMISO_HC_READ, PERMISO_COBRO_REGISTER, PERMISO_PASE_READ),
      (servicio) => servicio === 'ACTIVIDADES',
    );
    expect(etiquetas(soloActividades)).toEqual([
      'Resumen',
      'Datos',
      'Historia clínica',
      'Evolución',
      'Pagos',
      'Documentos',
    ]);
    expect(soloActividades.subpestanas).toEqual([]);

    const conKinesiologia = modeloDeCabeceraDePersona(
      { personaId: '7', persona: PACIENTE, actual: 'ficha' },
      con(PERMISO_HC_READ, PERMISO_COBRO_REGISTER, PERMISO_PASE_READ),
      (servicio) => servicio === 'KINESIOLOGIA',
    );
    expect(etiquetas(conKinesiologia)).toContain('Coberturas');
  });

  it('en la ficha, con todos los permisos, ofrece el hub completo y la persona arriba', () => {
    const m = modeloDeCabeceraDePersona(
      { personaId: '7', persona: PACIENTE, actual: 'ficha' },
      con(PERMISO_HC_READ, PERMISO_COBRO_REGISTER, PERMISO_PASE_READ),
    );
    expect(etiquetas(m)).toEqual([
      'Resumen',
      'Datos',
      'Historia clínica',
      'Evolución',
      'Coberturas',
      'Pagos',
      'Documentos',
    ]);
    // Coberturas agrupa sus órdenes y Pagos agrupa los pases (05/12/2026): sub-pestañas adentro.
    expect(m.subpestanas).toEqual([]);
    const enCoberturas = modeloDeCabeceraDePersona(
      { personaId: '7', persona: PACIENTE, actual: 'autorizaciones' },
      con(PERMISO_HC_READ, PERMISO_COBRO_REGISTER, PERMISO_PASE_READ),
    );
    expect(enCoberturas.subpestanas?.map((p) => p.etiqueta)).toEqual([
      'Coberturas',
      'Órdenes y autorizaciones',
    ]);
    expect(enCoberturas.pestanas.find((p) => p.etiqueta === 'Coberturas')?.tambien).toEqual([
      '/pacientes/7/autorizaciones',
    ]);
    expect(m.titulo).toBe('Sintetica, Lucia');
    expect(m.datos).toEqual(['DNI 30111222']);
    // Una sola marca: "Activa" es lo normal y no se dice.
    expect(m.marcas.map((x) => x.texto)).toEqual(['Paciente']);
    // En la ficha el nombre es la pantalla actual de la ruta de navegacion.
    expect(migasDePersona({ personaId: '7', persona: PACIENTE, actual: 'ficha' }, con())).toEqual([
      { etiqueta: 'Pacientes', ruta: '/pacientes' },
      { etiqueta: 'Sintetica, Lucia' },
    ]);
  });

  it('en una pestana el nombre lleva a la ficha y la pantalla agrega sus pasos', () => {
    expect(
      migasDePersona(
        {
          personaId: '7',
          persona: PACIENTE,
          actual: 'cuenta-corriente',
          masMigas: [{ etiqueta: 'Pagos y saldos', ruta: '/pacientes/7/cuenta-corriente' }],
        },
        con(PERMISO_PACIENTE_READ),
      ),
    ).toEqual([
      { etiqueta: 'Pacientes', ruta: '/pacientes' },
      { etiqueta: 'Sintetica, Lucia', ruta: '/pacientes/7' },
      { etiqueta: 'Pagos y saldos', ruta: '/pacientes/7/cuenta-corriente' },
    ]);
    // Sin la ficha cargada todavia, el nombre no se inventa.
    expect(migasDePersona({ personaId: '7', persona: null, actual: 'coberturas' }, con())).toEqual([
      { etiqueta: 'Pacientes', ruta: '/pacientes' },
    ]);
  });

  it('sin hc:read no ofrece la historia clinica, y a una persona que no es paciente tampoco', () => {
    const sinPermiso = modeloDeCabeceraDePersona(
      { personaId: '7', persona: PACIENTE, actual: 'ficha' },
      con(),
    );
    expect(etiquetas(sinPermiso)).not.toContain('Historia clínica');

    const persona = { ...PACIENTE, esPaciente: false } as PersonaResponse;
    const noPaciente = modeloDeCabeceraDePersona(
      { personaId: '7', persona, actual: 'ficha' },
      con(PERMISO_HC_READ),
    );
    expect(etiquetas(noPaciente)).not.toContain('Historia clínica');
    expect(etiquetas(sinPermiso)).not.toContain('Evolución');
    expect(etiquetas(noPaciente)).not.toContain('Evolución');
    expect(noPaciente.marcas[0].texto).toBe('Persona');
  });

  it('la banda suma la edad y no el teléfono', () => {
    const persona = {
      ...PACIENTE,
      fechaNacimiento: '1990-03-10',
      telefono: '3515550000',
    } as PersonaResponse;
    const m = modeloDeCabeceraDePersona({ personaId: '7', persona, actual: 'ficha' }, con());
    expect(m.datos[1]).toBe(edadDePersona(persona));
    expect(m.datos).not.toContain('3515550000');
    expect(edadDePersona(persona, new Date(2026, 2, 9))).toBe('35 años');
    expect(edadDePersona(persona, new Date(2026, 2, 10))).toBe('36 años');
  });

  it('fuera del padron y sin paciente:read no ofrece la ficha, ni migas, ni enlace en el nombre', () => {
    const m = modeloDeCabeceraDePersona(
      { personaId: '7', persona: PACIENTE, actual: 'cuenta-corriente' },
      con(),
    );
    // Pagos y saldos y Cobros van juntos en la pestaña Pagos.
    expect(etiquetas(m)).toEqual(['Pagos']);
    expect(m.subpestanas?.map((p) => p.etiqueta)).toEqual(['Pagos y saldos', 'Cobros']);
    expect(
      migasDePersona({ personaId: '7', persona: PACIENTE, actual: 'cuenta-corriente' }, con()),
    ).toEqual([]);
    expect(m.rutaTitulo).toBeNull();
  });

  it('la pantalla actual se ofrece siempre, aunque falte su permiso', () => {
    const pases = modeloDeCabeceraDePersona(
      { personaId: '7', persona: PACIENTE, actual: 'pases' },
      con(PERMISO_PACIENTE_READ),
    );
    expect(etiquetas(pases)).toContain('Pases');
    expect(etiquetas(pases)).not.toContain('Pagos y saldos');
  });

  it('sin la ficha usa el nombre y el documento que trae la pantalla', () => {
    const m = modeloDeCabeceraDePersona(
      {
        personaId: '7',
        persona: null,
        actual: 'historia',
        nombreAlternativo: 'Sintetica, Lucia',
        documentoAlternativo: 'DNI 30111222',
        esPaciente: true,
      },
      con(),
    );
    expect(m.titulo).toBe('Sintetica, Lucia');
    expect(m.datos).toEqual(['DNI 30111222']);
    expect(m.marcas).toEqual([]);
    expect(etiquetas(m)).toEqual(['Historia clínica']);
  });

  it('en la evolucion ofrece su pestaña y la historia sigue marcada en sus casos', () => {
    const m = modeloDeCabeceraDePersona(
      { personaId: '7', persona: null, actual: 'evolucion', esPaciente: true },
      con(),
    );
    expect(etiquetas(m)).toEqual(['Evolución']);
    const conPermiso = modeloDeCabeceraDePersona(
      { personaId: '7', persona: PACIENTE, actual: 'ficha' },
      con(PERMISO_HC_READ),
    );
    const evolucion = conPermiso.pestanas.find((p) => p.etiqueta === 'Evolución');
    expect(evolucion?.ruta).toBe('/historia-clinica/personas/7/evolucion');
    const historia = conPermiso.pestanas.find((p) => p.etiqueta === 'Historia clínica');
    expect(historia?.exacta).toBe(true);
    expect(historia?.tambien).toEqual(['/historia-clinica/personas/7/casos']);
  });

  it('una persona sin documento dice "Sin documento" y una dada de baja lo marca', () => {
    const persona = {
      ...PACIENTE,
      tipoDocumento: undefined,
      numeroDocumento: undefined,
      estado: 'INACTIVO',
    } as unknown as PersonaResponse;
    const m = modeloDeCabeceraDePersona({ personaId: '7', persona, actual: 'ficha' }, con());
    expect(m.datos).toEqual(['Sin documento']);
    expect(m.marcas[0]).toEqual({ texto: 'Dada de baja', tono: 'revocada' });
  });
});
