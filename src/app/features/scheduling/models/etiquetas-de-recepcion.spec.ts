import {
  PrepagoDeRecepcionConceptoEnum,
  PrepagoDeRecepcionEstadoEnum,
} from '../../../api/generated/model/prepago-de-recepcion';
import {
  RecepcionEstadoEnum,
  RecepcionModalidadEnum,
  RecepcionOrigenLlegadaEnum,
} from '../../../api/generated/model/recepcion';
import {
  admiteParticular,
  cobroDeRecepcion,
  importeCorto,
  admiteRetiro,
  llegadaAlIniciar,
  llegadaVigente,
  nombreDeEstadoDeRecepcion,
  pendienteDeValidar,
  recepcionAbierta,
  recepcionRetirada,
  textoDeEventoDeRecepcion,
  textoDeModalidad,
  textoDeRecepcion,
} from './etiquetas-de-recepcion';
import { textoDeEstado } from './etiquetas-de-turno';

describe('etiquetas de recepción', () => {
  describe('la atención registró la llegada (contrato 0.240.0)', () => {
    const PASO = { estado: RecepcionEstadoEnum.PASO_A_ATENCION };

    it('el estado y los eventos nuevos tienen texto, no el código crudo', () => {
      expect(nombreDeEstadoDeRecepcion('PASO_A_ATENCION')).toBe('Pasó a la atención');
      expect(textoDeEventoDeRecepcion('LLEGADA_AL_INICIAR')).toBe(
        'Llegada registrada al iniciar la atención',
      );
      expect(textoDeEventoDeRecepcion('INICIO_DE_ATENCION')).toBe('Pasó a la atención');
    });

    it('la llegada consta: no está abierta, pero no admite otro check-in', () => {
      expect(recepcionAbierta(PASO)).toBe(false);
      expect(llegadaVigente(PASO)).toBe(true);
    });

    it('sin modalidad queda pendiente de validar y admite Particular; resuelta, no', () => {
      expect(pendienteDeValidar(PASO)).toBe(true);
      expect(admiteParticular(PASO)).toBe(true);
      const resuelta = { ...PASO, modalidad: RecepcionModalidadEnum.COBERTURA };
      expect(pendienteDeValidar(resuelta)).toBe(false);
      expect(admiteParticular(resuelta)).toBe(false);
      expect(pendienteDeValidar({ estado: RecepcionEstadoEnum.LLEGO })).toBe(false);
    });

    it('distingue la llegada implícita de la del mostrador', () => {
      expect(
        llegadaAlIniciar({
          ...PASO,
          origenLlegada: RecepcionOrigenLlegadaEnum.AL_INICIAR_ATENCION,
        }),
      ).toBe(true);
      expect(
        llegadaAlIniciar({ ...PASO, origenLlegada: RecepcionOrigenLlegadaEnum.MOSTRADOR }),
      ).toBe(false);
      expect(llegadaAlIniciar(undefined)).toBe(false);
    });

    it('con el paciente en atención, el cobro obligatorio ya no habla de la sala de espera', () => {
      const cobro = cobroDeRecepcion(
        {
          estado: PrepagoDeRecepcionEstadoEnum.PENDIENTE,
          concepto: PrepagoDeRecepcionConceptoEnum.COSEGURO,
          obligatorio: true,
          importeSugerido: 2500,
          moneda: 'ARS',
        },
        { enAtencion: true },
      );
      expect(cobro?.estado).toBe('obligatorio');
      expect(cobro?.detalle).toBe('Falta cobrar: el paciente ya está en atención.');
    });
  });

  it('ningún estado dice que el paciente fue atendido', () => {
    for (const estado of ['LLEGO', 'VALIDADA', 'OBSERVADA', 'EN_ESPERA', 'LLAMADA']) {
      expect(textoDeRecepcion(estado)).not.toMatch(/atendido|atendiendo/);
    }
    // Un estado que este cliente no conoce se muestra crudo, nunca en blanco.
    expect(textoDeRecepcion('SE_RETIRO')).toBe('SE_RETIRO');
    expect(textoDeRecepcion(undefined)).toBe('Estado desconocido');
  });

  it('la modalidad solo se rotula cuando se resolvio', () => {
    expect(textoDeModalidad('PARTICULAR')).toBe('Particular');
    expect(textoDeModalidad(undefined)).toBe('');
  });

  it('anulada y cerrada no son recepciones abiertas', () => {
    expect(recepcionAbierta({ estado: RecepcionEstadoEnum.LLAMADA })).toBe(true);
    expect(recepcionAbierta({ estado: RecepcionEstadoEnum.ANULADA })).toBe(false);
    expect(recepcionAbierta({ estado: RecepcionEstadoEnum.CERRADA })).toBe(false);
    expect(recepcionAbierta(undefined)).toBe(false);
  });

  it('EN_ESPERA del turno solo sobrevive como historia', () => {
    // DP-16: el servidor ya no lo emite, pero los eventos viejos del turno pueden traerlo.
    expect(textoDeEstado('EN_ESPERA')).toContain('historico');
  });

  it('RETIRADO (U-21): terminal, pero la llegada vale', () => {
    const retirada = { estado: RecepcionEstadoEnum.RETIRADO };
    expect(recepcionAbierta(retirada)).toBe(false);
    expect(recepcionRetirada(retirada)).toBe(true);
    expect(textoDeRecepcion('RETIRADO')).toContain('la llegada consta');
    expect(textoDeEventoDeRecepcion('RETIRO')).toBe('Se retiro sin ser atendido');
    expect(textoDeEventoDeRecepcion('NUEVO')).toBe('NUEVO');
    expect(textoDeEventoDeRecepcion(undefined)).toBe('Evento desconocido');
    // La llegada consta: ni otro check-in ni el prepago 'antes de la llegada'.
    expect(llegadaVigente(retirada)).toBe(true);
    expect(llegadaVigente({ estado: RecepcionEstadoEnum.ANULADA })).toBe(false);
    expect(llegadaVigente({ estado: RecepcionEstadoEnum.EN_ESPERA })).toBe(true);
    expect(llegadaVigente(undefined)).toBe(false);
    expect(nombreDeEstadoDeRecepcion('RETIRADO')).toBe('Se retiró');
    expect(nombreDeEstadoDeRecepcion('EN_ESPERA')).not.toContain(' — ');
    expect(nombreDeEstadoDeRecepcion('NUEVO')).toBe('NUEVO');
  });

  it('Particular desde la espera salvo que ya lo sea; retiro solo desde LLEGO o EN_ESPERA', () => {
    expect(admiteParticular({ estado: RecepcionEstadoEnum.LLEGO })).toBe(true);
    expect(admiteParticular({ estado: RecepcionEstadoEnum.OBSERVADA })).toBe(true);
    expect(
      admiteParticular({
        estado: RecepcionEstadoEnum.EN_ESPERA,
        modalidad: RecepcionModalidadEnum.COBERTURA,
      }),
    ).toBe(true);
    expect(
      admiteParticular({
        estado: RecepcionEstadoEnum.EN_ESPERA,
        modalidad: RecepcionModalidadEnum.PARTICULAR,
      }),
    ).toBe(false);
    expect(admiteParticular({ estado: RecepcionEstadoEnum.VALIDADA })).toBe(false);
    expect(admiteParticular(undefined)).toBe(false);
    expect(admiteRetiro({ estado: RecepcionEstadoEnum.LLEGO })).toBe(true);
    expect(admiteRetiro({ estado: RecepcionEstadoEnum.EN_ESPERA })).toBe(true);
    expect(admiteRetiro({ estado: RecepcionEstadoEnum.LLAMADA })).toBe(false);
    expect(admiteRetiro({ estado: RecepcionEstadoEnum.VALIDADA })).toBe(false);
  });
});

describe('cobroDeRecepcion (contrato 0.202.0)', () => {
  it('sin nada que cobrar no dice nada', () => {
    expect(cobroDeRecepcion(undefined)).toBeNull();
    expect(
      cobroDeRecepcion({ estado: PrepagoDeRecepcionEstadoEnum.NO_EXIGIDO, obligatorio: false }),
    ).toBeNull();
  });

  it('con el cobro previo apagado igual dice el coseguro, sin exigirlo', () => {
    const cobro = cobroDeRecepcion({
      estado: PrepagoDeRecepcionEstadoEnum.NO_EXIGIDO,
      importeSugerido: 6000,
      moneda: 'ARS',
      concepto: PrepagoDeRecepcionConceptoEnum.COSEGURO,
      obligatorio: false,
    });
    expect(cobro?.estado).toBe('pendiente');
    expect(cobro?.marca).toMatch(/^Coseguro \$\s?6\.000$/);
    expect(cobro?.detalle).toContain('no lo exige');
  });

  it('un importe con centavos los muestra, y una moneda desconocida no rompe', () => {
    expect(importeCorto(2500.5, 'ARS')).toMatch(/2\.500,50/);
    expect(importeCorto(100, 'NO-ES')).toBe('100 NO-ES');
    expect(importeCorto(undefined, 'ARS')).toBe('');
  });

  it('cobrado sin importe dice solo "Cobrado"', () => {
    expect(
      cobroDeRecepcion({ estado: PrepagoDeRecepcionEstadoEnum.REGISTRADO, obligatorio: false }),
    ).toEqual({ estado: 'cobrado', marca: 'Cobrado', detalle: '' });
  });
});
