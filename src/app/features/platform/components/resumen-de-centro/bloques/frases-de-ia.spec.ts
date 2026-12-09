import { IaDePlataforma } from '../../../../../api/generated/model/ia-de-plataforma';
import { FilaDeIa, atajoDeIa, contenidoDeIa, necesitaLecturaDeIa } from './frases-de-ia';

const integrada: FilaDeIa = { ia: true };

function ficha(parcial: Partial<IaDePlataforma> = {}): IaDePlataforma {
  return {
    adminConfigurada: false,
    nivelIa: 'INTEGRADA' as IaDePlataforma['nivelIa'],
    estado: 'ACTIVA' as IaDePlataforma['estado'],
    modelo: 'claude-sonnet-5-5',
    consumo: {
      mes: '2026-12',
      consultas: 40,
      costoEstimadoUsd: 3.42,
      cupoUsd: 10,
      porcentajeDelCupo: 34,
    },
    ...parcial,
  };
}

const AHORA = new Date('2026-12-09T15:00:00Z');

describe('contenidoDeIa', () => {
  it('funcionando con consumo: estado, barra y consultas con la última de hoy', () => {
    const c = contenidoDeIa(
      integrada,
      ficha({ ultimaConsultaRespondida: '2026-12-09T13:42:00Z' }),
      AHORA,
    );
    expect(c.estado).toEqual({ tono: 'ok', texto: 'Funcionando', detalle: '34 %' });
    expect(c.barra).toEqual({
      etiqueta: 'Cupo del mes',
      valor: 'US$ 3,42 de 10',
      porcentaje: 34,
      tono: 'ia',
    });
    expect(c.renglones).toHaveLength(1);
    expect(c.renglones[0]).toMatch(/^40 consultas · última hoy \d{2}:\d{2}$/);
  });

  it('la última consulta de otro día dice la fecha; sin ella, solo las consultas', () => {
    const otro = contenidoDeIa(
      integrada,
      ficha({ ultimaConsultaRespondida: '2026-12-05T15:00:00Z' }),
      AHORA,
    );
    expect(otro.renglones).toEqual(['40 consultas · última el 05/12']);
    expect(contenidoDeIa(integrada, ficha(), AHORA).renglones).toEqual(['40 consultas']);
    expect(
      contenidoDeIa(integrada, ficha({ ultimaConsultaRespondida: 'basura' }), AHORA).renglones,
    ).toEqual(['40 consultas']);
  });

  it('el cupo con centavos conserva el formato', () => {
    const base = ficha();
    const c = contenidoDeIa(integrada, ficha({ consumo: { ...base.consumo!, cupoUsd: 12.5 } }));
    expect(c.barra?.valor).toBe('US$ 3,42 de 12,50');
  });

  it('sin cupo: sin barra ni detalle', () => {
    const base = ficha();
    const c = contenidoDeIa(
      integrada,
      ficha({ consumo: { ...base.consumo!, cupoUsd: undefined, porcentajeDelCupo: undefined } }),
    );
    expect(c.barra).toBeNull();
    expect(c.estado.detalle).toBeNull();
    expect(c.estado.tono).toBe('ok');
  });

  it('cerca del cupo: alerta, barra en alerta y fecha estimada si hay', () => {
    const base = ficha();
    const consumo = { ...base.consumo!, porcentajeDelCupo: 85, superoAviso: true };
    const sin = contenidoDeIa(integrada, ficha({ consumo }), AHORA);
    expect(sin.estado).toEqual({ tono: 'alerta', texto: 'Cerca del cupo', detalle: '85 %' });
    expect(sin.barra?.tono).toBe('alerta');
    expect(sin.renglones).toEqual(['40 consultas']);
    const con = contenidoDeIa(
      integrada,
      ficha({ consumo: { ...consumo, fechaEstimadaDeAgotamiento: '2026-12-20' } }),
      AHORA,
    );
    expect(con.renglones).toEqual(['al ritmo actual llega al 20/12', '40 consultas']);
  });

  it('cupo agotado: alerta con barra al tope', () => {
    const base = ficha();
    const c = contenidoDeIa(
      integrada,
      ficha({ consumo: { ...base.consumo!, agotado: true, porcentajeDelCupo: 100 } }),
      AHORA,
    );
    expect(c.estado).toEqual({ tono: 'alerta', texto: 'Cupo agotado', detalle: '100 %' });
    expect(c.barra).toMatchObject({ porcentaje: 100, tono: 'alerta' });
  });

  it('falta la clave, por la ficha o por la fila', () => {
    const esperado = { estado: { tono: 'alerta', texto: 'Falta la clave' }, renglones: [] };
    expect(contenidoDeIa(integrada, ficha({ estado: 'FALTA_CLAVE' as never }))).toEqual(esperado);
    expect(contenidoDeIa({ ia: true, iaFaltaClave: true }, null)).toEqual(esperado);
  });

  it('no funciona: alerta y detalle corto del último error si viene', () => {
    const c = contenidoDeIa(
      integrada,
      ficha({
        estado: 'NO_FUNCIONA' as never,
        consumo: undefined,
        ultimoError: { detalle: 'La clave fue revocada.', ocurridoEn: '2026-12-08T15:00:00Z' },
      }),
    );
    expect(c.estado).toEqual({ tono: 'alerta', texto: 'No funciona' });
    expect(c.renglones).toEqual(['La clave fue revocada']);
  });

  it('no funciona: recorta el detalle largo a 30 con "…"', () => {
    const c = contenidoDeIa(
      integrada,
      ficha({
        estado: 'NO_FUNCIONA' as never,
        ultimoError: { detalle: 'x'.repeat(80), ocurridoEn: '2026-12-08T15:00:00Z' },
      }),
    );
    expect(c.renglones[0]).toHaveLength(30);
    expect(c.renglones[0]?.endsWith('…')).toBe(true);
  });

  it('no funciona sin error: sin renglones y sin undefined', () => {
    const c = contenidoDeIa(integrada, ficha({ estado: 'NO_FUNCIONA' as never }));
    expect(c.renglones).toEqual([]);
    expect(JSON.stringify(c)).not.toContain('undefined');
  });

  it('con su propia clave: neutro, sin barra ni consumo', () => {
    expect(contenidoDeIa({ ia: true, iaPropia: true }, null)).toEqual({
      estado: { tono: 'neutro', texto: 'Clave propia' },
      renglones: ['AKINE no ve su consumo'],
    });
  });

  it('sin IA: por la fila o por la ficha', () => {
    const esperado = { estado: { tono: 'neutro', texto: 'Sin IA' }, renglones: [] };
    expect(contenidoDeIa({ ia: false }, null)).toEqual(esperado);
    expect(contenidoDeIa(integrada, ficha({ nivelIa: 'NINGUNA' as never }))).toEqual(esperado);
  });

  it('sin consumo: "nunca consultó" o "sin consumo este mes" según la última consulta', () => {
    const nunca = contenidoDeIa(integrada, ficha({ consumo: undefined }));
    expect(nunca.estado).toEqual({ tono: 'neutro', texto: 'Sin uso' });
    expect(nunca.renglones).toEqual(['nunca consultó']);
    expect(nunca.barra).toBeUndefined();
    const base = ficha().consumo!;
    const hubo = contenidoDeIa(
      integrada,
      ficha({
        consumo: { ...base, consultas: 0, costoEstimadoUsd: 0 },
        ultimaConsultaRespondida: '2026-11-20T15:00:00Z',
      }),
    );
    expect(hubo.renglones).toEqual(['sin consumo este mes']);
  });

  it('IA integrada sin lectura todavía: neutro, sin renglones', () => {
    expect(contenidoDeIa(integrada, null)).toEqual({
      estado: { tono: 'neutro', texto: 'IA integrada' },
      renglones: [],
    });
  });
});

describe('atajoDeIa y necesitaLecturaDeIa', () => {
  it('elige el atajo según el caso', () => {
    expect(atajoDeIa({ ia: false }, null)).toEqual({
      texto: 'Cambiar',
      seccion: 'suscripcion',
      etiqueta: 'Cambiar la contratación',
    });
    expect(atajoDeIa({ ia: true, iaFaltaClave: true }, null)).toEqual({
      texto: 'Cargar clave',
      seccion: 'ia',
      destacado: true,
      etiqueta: 'Cargar la clave de IA',
    });
    expect(atajoDeIa(integrada, ficha())).toEqual({
      texto: 'Abrir',
      seccion: 'ia',
      destacado: true,
      etiqueta: 'Abrir la inteligencia artificial del centro',
    });
  });

  it('solo pide al back con IA integrada', () => {
    expect(necesitaLecturaDeIa({ ia: true })).toBe(true);
    expect(necesitaLecturaDeIa({ ia: true, iaPropia: true })).toBe(false);
    expect(necesitaLecturaDeIa({ ia: false })).toBe(false);
  });
});
