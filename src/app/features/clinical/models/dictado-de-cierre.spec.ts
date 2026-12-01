import { interpretarDictadoDeCierre, nadaReconocidoEnElCierre } from './dictado-de-cierre';

describe('interpretarDictadoDeCierre', () => {
  it('reparte tolerancia, conducta y los dos textos en un solo dictado', () => {
    expect(
      interpretarDictadoDeCierre(
        'Tolerancia buena. Continúa el tratamiento. Respuesta al tratamiento: mejoró la movilidad de la rodilla. Indicaciones: hielo veinte minutos a la noche',
      ),
    ).toEqual({
      tolerancia: 'BUENA',
      proximaConducta: 'CONTINUA',
      respuestaTratamiento: 'Mejoró la movilidad de la rodilla',
      indicaciones: 'Hielo veinte minutos a la noche',
    });
  });

  it('entiende formas sueltas: «lo toleró mal», «le doy el alta», «se deriva», «reevaluar»', () => {
    expect(interpretarDictadoDeCierre('Lo toleró mal')).toEqual({ tolerancia: 'MALA' });
    expect(interpretarDictadoDeCierre('Le doy el alta')).toEqual({ proximaConducta: 'ALTA' });
    expect(interpretarDictadoDeCierre('Se deriva a traumatología')).toEqual({
      proximaConducta: 'DERIVA',
    });
    expect(interpretarDictadoDeCierre('Hay que reevaluar la próxima')).toEqual({
      proximaConducta: 'REEVALUA',
    });
    expect(interpretarDictadoDeCierre('tolerancia regular')).toEqual({ tolerancia: 'REGULAR' });
  });

  it('no inventa: sin palabras clave no reconoce nada', () => {
    const nada = interpretarDictadoDeCierre('Buen día, ¿cómo andás?');
    expect(nadaReconocidoEnElCierre(nada)).toBe(true);
  });
});
