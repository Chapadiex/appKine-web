import { PlatformOrganizationResponse } from '../../../../../api/generated/model/platform-organization-response';
import { DatosDeSuscripcion, contenidoDeSuscripcion } from './frases-de-suscripcion';

const AHORA = Date.parse('2026-12-09T15:00:00Z');
const dias = (n: number): string => new Date(AHORA + n * 86_400_000).toISOString();

function armar(
  centro: Record<string, unknown>,
  resto: Partial<Omit<DatosDeSuscripcion, 'centro'>> = {},
) {
  return contenidoDeSuscripcion({
    centro: centro as PlatformOrganizationResponse,
    debito: null,
    ultimoCobro: null,
    cargosPendientes: null,
    ahora: AHORA,
    ...resto,
  });
}

describe('contenidoDeSuscripcion', () => {
  it('vigente y paga: Al día con el plazo y los renglones del débito y del cliente', () => {
    const c = armar(
      {
        status: 'ACTIVA',
        situacionDeCobro: 'AL_DIA',
        pagadoHasta: dias(14),
        debitoAutomatico: 'AUTORIZADO',
        createdAt: '2026-03-10T15:00:00Z',
      },
      {
        debito: { montoArs: 18000, proximoCobro: '2026-12-23T15:00:00Z' },
        cargosPendientes: 0,
      },
    );
    expect(c.estado).toEqual({ tono: 'ok', texto: 'Al día', detalle: 'vence en 14 días' });
    expect(c.renglones).toEqual(['débito $ 18.000 el 23/12', 'cliente desde mar. 2026']);
  });

  it('vence hoy y mañana; sin fecha de período no hay detalle', () => {
    expect(armar({ status: 'ACTIVA', pagadoHasta: dias(0) }).estado.detalle).toBe('vence hoy');
    expect(armar({ status: 'ACTIVA', pagadoHasta: dias(1) }).estado.detalle).toBe('vence mañana');
    const sin = armar({ status: 'ACTIVA', situacionDeCobro: 'SIN_CONTROL' }, { sinCobros: false });
    expect(sin.estado).toEqual({ tono: 'ok', texto: 'Al día', detalle: null });
  });

  it('activa sin ningún cobro registrado: Sin cobros, neutro', () => {
    const c = armar(
      { status: 'ACTIVA', createdAt: '2026-12-01T15:00:00Z' },
      { sinCobros: true, debito: {} },
    );
    expect(c.estado).toEqual({ tono: 'neutro', texto: 'Sin cobros', detalle: null });
    expect(c.renglones).toEqual(['sin débito', 'cliente desde dic. 2026']);
  });

  it('en prueba: neutro con los días que quedan', () => {
    expect(armar({ status: 'PRUEBA', pruebaHasta: dias(12) }).estado).toEqual({
      tono: 'neutro',
      texto: 'En prueba',
      detalle: 'quedan 12 días',
    });
    expect(armar({ status: 'PRUEBA', pruebaHasta: dias(1) }).estado.detalle).toBe('queda 1 día');
    expect(armar({ status: 'PRUEBA' }).estado).toEqual({
      tono: 'neutro',
      texto: 'En prueba',
      detalle: null,
    });
  });

  it('prueba vencida: alerta con la fecha', () => {
    const c = armar({ status: 'PRUEBA', pruebaHasta: dias(-2) });
    expect(c.estado.tono).toBe('alerta');
    expect(c.estado.texto).toBe('Prueba vencida');
    expect(c.estado.detalle).toMatch(/^venció el \d{2}\/\d{2}$/);
  });

  it('vencida, en gracia, solo lectura y sin acceso: alerta de una o dos palabras', () => {
    const gracia = armar({
      status: 'ACTIVA',
      situacionDeCobro: 'EN_GRACIA',
      pagadoHasta: dias(-3),
      cierreEl: dias(7),
    });
    expect(gracia.estado.tono).toBe('alerta');
    expect(gracia.estado.texto).toBe('Vencida');
    expect(gracia.estado.detalle).toMatch(/^solo lectura el \d{2}\/\d{2}$/);
    const sl = armar({
      status: 'ACTIVA',
      situacionDeCobro: 'SOLO_LECTURA',
      pagadoHasta: dias(-40),
    });
    expect(sl.estado.texto).toBe('Solo lectura');
    expect(sl.estado.detalle).toMatch(/^venció el /);
    const sa = armar({ status: 'ACTIVA', situacionDeCobro: 'SIN_ACCESO' });
    expect(sa.estado).toEqual({ tono: 'alerta', texto: 'Sin acceso', detalle: null });
    expect(armar({ status: 'ACTIVA', situacionDeCobro: 'EN_GRACIA' }).estado.texto).toBe('Vencida');
  });

  it('período vencido sin situación de cobro: Vencida', () => {
    const c = armar({ status: 'ACTIVA', pagadoHasta: dias(-5) });
    expect(c.estado.tono).toBe('alerta');
    expect(c.estado.texto).toBe('Vencida');
    expect(c.estado.detalle).toMatch(/^venció el \d{2}\/\d{2}$/);
  });

  it('suspendida y cancelada: alerta', () => {
    expect(armar({ status: 'SUSPENDIDA' }).estado).toEqual({
      tono: 'alerta',
      texto: 'Suspendida',
      detalle: null,
    });
    expect(armar({ status: 'CANCELADA' }).estado.texto).toBe('Cancelada');
  });

  it('débito con problema: franja en alerta y el renglón 1 da el dato', () => {
    const c = armar(
      {
        status: 'ACTIVA',
        pagadoHasta: dias(10),
        debitoAutomatico: 'AUTORIZADO',
        debitoConProblema: true,
      },
      { cargosPendientes: 2 },
    );
    expect(c.estado).toEqual({ tono: 'alerta', texto: 'Débito con problema', detalle: null });
    expect(c.renglones).toEqual(['problema con el débito', '2 cargos pendientes']);
  });

  it('último cobro rechazado, con y sin fecha', () => {
    const con = armar(
      { status: 'ACTIVA', debitoAutomatico: 'AUTORIZADO' },
      {
        debito: {
          ultimoCobroRechazado: true,
          ultimosCobros: [
            { estado: 'APROBADO', fecha: '2026-10-23T15:00:00Z' },
            { estado: 'RECHAZADO', fecha: '2026-11-23T15:00:00Z' },
          ],
        },
      },
    );
    expect(con.estado.texto).toBe('Cobro rechazado');
    expect(con.renglones[0]).toBe('último cobro rechazado el 23/11');
    const sin = armar(
      { status: 'ACTIVA', debitoAutomatico: 'AUTORIZADO' },
      { debito: { ultimoCobroRechazado: true } },
    );
    expect(sin.renglones[0]).toBe('último cobro rechazado');
  });

  it('cargos pendientes: 1 y varios llevan la franja a alerta', () => {
    const uno = armar({ status: 'ACTIVA', pagadoHasta: dias(5) }, { cargosPendientes: 1 });
    expect(uno.estado).toEqual({ tono: 'alerta', texto: 'Cargos pendientes', detalle: null });
    expect(uno.renglones[0]).toBe('1 cargo pendiente');
    expect(armar({ status: 'ACTIVA' }, { cargosPendientes: 3 }).renglones[0]).toBe(
      '3 cargos pendientes',
    );
  });

  it('si la franja ya es alerta por vencimiento, no la pisa el problema pero el renglón sí va', () => {
    const c = armar(
      { status: 'ACTIVA', situacionDeCobro: 'SOLO_LECTURA' },
      { cargosPendientes: 2 },
    );
    expect(c.estado.texto).toBe('Solo lectura');
    expect(c.renglones[0]).toBe('2 cargos pendientes');
  });

  it('débito autorizado sin monto, pausado, por autorizar y sin débito', () => {
    const r = (debitoAutomatico: string) =>
      armar({ status: 'ACTIVA', debitoAutomatico }, { debito: {} }).renglones[0];
    expect(r('AUTORIZADO')).toBe('débito autorizado');
    expect(r('PAUSADO')).toBe('débito pausado');
    expect(r('PENDIENTE')).toBe('débito por autorizar');
    expect(r('NINGUNO')).toBe('sin débito');
  });

  it('débito autorizado con monto pero sin fecha de cobro', () => {
    const c = armar(
      { status: 'ACTIVA', debitoAutomatico: 'AUTORIZADO' },
      { debito: { montoArs: 9500.5 } },
    );
    expect(c.renglones[0]).toMatch(/^débito \$ 9\.500,50$/);
  });

  it('sin débito solo si se leyó; si no se pudo leer, no se dice', () => {
    expect(armar({ status: 'ACTIVA' }, { debito: {} }).renglones).toEqual(['sin débito']);
    expect(armar({ status: 'ACTIVA' }).renglones).toEqual([]);
  });

  it('sin débito, el último cobro ocupa su lugar', () => {
    const c = armar(
      { status: 'ACTIVA', createdAt: '2026-03-10T15:00:00Z' },
      {
        debito: {},
        ultimoCobro: { total: 18000, registradoEn: '2026-11-23T15:00:00Z' },
      },
    );
    expect(c.renglones).toEqual(['último cobro $ 18.000 el 23/11', 'cliente desde mar. 2026']);
  });

  it('con débito, el último cobro no va; sin importe, tampoco', () => {
    const c = armar(
      { status: 'ACTIVA', debitoAutomatico: 'PAUSADO' },
      { ultimoCobro: { total: 1000, registradoEn: '2026-11-23T15:00:00Z' } },
    );
    expect(c.renglones).toEqual(['débito pausado']);
    const sin = armar(
      { status: 'ACTIVA' },
      { ultimoCobro: { total: null, registradoEn: '2026-11-23T15:00:00Z' } },
    );
    expect(sin.renglones).toEqual([]);
  });

  it('cargos en 0 o sin leer no agregan texto', () => {
    expect(armar({ status: 'ACTIVA' }, { cargosPendientes: 0 }).renglones).toEqual([]);
    expect(armar({ status: 'ACTIVA' }).estado.tono).toBe('ok');
  });

  it('como mucho dos renglones, y nunca raya, undefined ni NaN', () => {
    const c = armar(
      {
        status: 'ACTIVA',
        pagadoHasta: dias(5),
        debitoAutomatico: 'AUTORIZADO',
        debitoConProblema: true,
        createdAt: '2026-03-10T15:00:00Z',
      },
      { debito: { ultimoCobroRechazado: true }, cargosPendientes: 2 },
    );
    expect(c.renglones).toHaveLength(2);
    const todo = [c.estado.texto, c.estado.detalle ?? '', ...c.renglones].join(' ');
    expect(todo).not.toMatch(/—|undefined|NaN|null/);
  });
});
