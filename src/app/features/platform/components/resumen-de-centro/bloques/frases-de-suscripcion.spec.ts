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

const textos = (c: ReturnType<typeof armar>): string[] => c.renglones.map((r) => r.texto);

describe('contenidoDeSuscripcion', () => {
  it('vigente y paga: titular neutro con el plazo y los renglones del débito y del cliente', () => {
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
    expect(c.titular).toBe('Vence en 14 días');
    expect(c.atencion).toBe(false);
    expect(textos(c)).toEqual(['Débito de $ 18.000 el 23/12', 'Cliente desde mar. 2026']);
    expect(c.renglones.some((r) => r.aviso)).toBe(false);
  });

  it('vence hoy y mañana; sin fecha de período, "Activa"', () => {
    expect(armar({ status: 'ACTIVA', pagadoHasta: dias(0) }).titular).toBe('Vence hoy');
    expect(armar({ status: 'ACTIVA', pagadoHasta: dias(1) }).titular).toBe('Vence mañana');
    const sin = armar({ status: 'ACTIVA', situacionDeCobro: 'SIN_CONTROL' }, { sinCobros: false });
    expect(sin.titular).toBe('Activa');
    expect(sin.atencion).toBe(false);
  });

  it('activa sin ningún cobro registrado: "Sin cobros", sin atención', () => {
    const c = armar(
      { status: 'ACTIVA', createdAt: '2026-12-01T15:00:00Z' },
      { sinCobros: true, debito: {} },
    );
    expect(c.titular).toBe('Sin cobros');
    expect(c.atencion).toBe(false);
    expect(textos(c)).toEqual(['Sin débito automático', 'Cliente desde dic. 2026']);
  });

  it('en prueba: neutro con los días que quedan como detalle', () => {
    const c = armar({ status: 'PRUEBA', pruebaHasta: dias(12) });
    expect(c.titular).toBe('En prueba');
    expect(c.detalle).toBe('Quedan 12 días');
    expect(c.atencion).toBe(false);
    expect(armar({ status: 'PRUEBA', pruebaHasta: dias(1) }).detalle).toBe('Queda 1 día');
    expect(armar({ status: 'PRUEBA' }).detalle).toBeNull();
  });

  it('prueba vencida: atención con la fecha', () => {
    const c = armar({ status: 'PRUEBA', pruebaHasta: dias(-2) });
    expect(c.atencion).toBe(true);
    expect(c.titular).toBe('Prueba vencida');
    expect(c.detalle).toMatch(/^El \d{2}\/\d{2}$/);
  });

  it('en gracia: Vencida con atención y el aviso de solo lectura', () => {
    const c = armar({
      status: 'ACTIVA',
      situacionDeCobro: 'EN_GRACIA',
      pagadoHasta: dias(-3),
      cierreEl: '2026-12-15T15:00:00Z',
    });
    expect(c.atencion).toBe(true);
    expect(c.titular).toBe('Vencida');
    expect(c.detalle).toMatch(/^El \d{2}\/\d{2}$/);
    expect(c.renglones[0]).toEqual({ texto: 'Solo lectura desde el 15/12', aviso: true });
    const sinDatos = armar({ status: 'ACTIVA', situacionDeCobro: 'EN_GRACIA' });
    expect(sinDatos.titular).toBe('Vencida');
    expect(sinDatos.detalle).toBeNull();
    expect(sinDatos.renglones).toEqual([]);
  });

  it('solo lectura y sin acceso: atención', () => {
    const sl = armar({
      status: 'ACTIVA',
      situacionDeCobro: 'SOLO_LECTURA',
      pagadoHasta: dias(-40),
    });
    expect(sl.titular).toBe('Solo lectura');
    expect(sl.atencion).toBe(true);
    const sa = armar({ status: 'ACTIVA', situacionDeCobro: 'SIN_ACCESO' });
    expect(sa.titular).toBe('Sin acceso');
    expect(sa.atencion).toBe(true);
  });

  it('período vencido sin situación de cobro: Vencida con la fecha', () => {
    const c = armar({ status: 'ACTIVA', pagadoHasta: dias(-5) });
    expect(c.atencion).toBe(true);
    expect(c.titular).toBe('Vencida');
    expect(c.detalle).toMatch(/^El \d{2}\/\d{2}$/);
  });

  it('suspendida y cancelada: atención', () => {
    const s = armar({ status: 'SUSPENDIDA' });
    expect(s.titular).toBe('Suspendida');
    expect(s.atencion).toBe(true);
    const c = armar({ status: 'CANCELADA' });
    expect(c.titular).toBe('Cancelada');
    expect(c.atencion).toBe(true);
  });

  it('débito con problema: titular neutro y los avisos van primero en ámbar', () => {
    const c = armar(
      {
        status: 'ACTIVA',
        pagadoHasta: dias(10),
        debitoAutomatico: 'AUTORIZADO',
        debitoConProblema: true,
      },
      { cargosPendientes: 2 },
    );
    expect(c.titular).toBe('Vence en 10 días');
    expect(c.atencion).toBe(false);
    expect(c.renglones).toEqual([
      { texto: 'Débito con problema', aviso: true },
      { texto: '2 cargos pendientes', aviso: true },
    ]);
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
    expect(con.renglones[0]).toEqual({ texto: 'Último cobro rechazado el 23/11', aviso: true });
    const sin = armar(
      { status: 'ACTIVA', debitoAutomatico: 'AUTORIZADO' },
      { debito: { ultimoCobroRechazado: true } },
    );
    expect(sin.renglones[0].texto).toBe('Último cobro rechazado');
  });

  it('cargos pendientes: 1 y varios, como aviso', () => {
    const uno = armar({ status: 'ACTIVA', pagadoHasta: dias(5) }, { cargosPendientes: 1 });
    expect(uno.atencion).toBe(false);
    expect(uno.renglones[0]).toEqual({ texto: '1 cargo pendiente', aviso: true });
    expect(armar({ status: 'ACTIVA' }, { cargosPendientes: 3 }).renglones[0].texto).toBe(
      '3 cargos pendientes',
    );
  });

  it('si el titular ya pide atención, el aviso del problema igual va', () => {
    const c = armar(
      { status: 'ACTIVA', situacionDeCobro: 'SOLO_LECTURA' },
      { cargosPendientes: 2 },
    );
    expect(c.titular).toBe('Solo lectura');
    expect(c.renglones[0].texto).toBe('2 cargos pendientes');
  });

  it('débito autorizado sin monto o fecha, pausado, por autorizar y sin débito', () => {
    const r = (debitoAutomatico: string) =>
      armar({ status: 'ACTIVA', debitoAutomatico }, { debito: {} }).renglones[0].texto;
    expect(r('AUTORIZADO')).toBe('Débito automático');
    expect(r('PAUSADO')).toBe('Débito pausado');
    expect(r('PENDIENTE')).toBe('Débito por autorizar');
    expect(r('NINGUNO')).toBe('Sin débito automático');
  });

  it('débito autorizado con monto pero sin fecha de cobro: solo "Débito automático"', () => {
    const c = armar(
      { status: 'ACTIVA', debitoAutomatico: 'AUTORIZADO' },
      { debito: { montoArs: 9500.5 } },
    );
    expect(textos(c)).toEqual(['Débito automático']);
  });

  it('sin débito solo si se leyó; si no se pudo leer, no se dice', () => {
    expect(textos(armar({ status: 'ACTIVA' }, { debito: {} }))).toEqual(['Sin débito automático']);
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
    expect(textos(c)).toEqual(['Último cobro $ 18.000 el 23/11', 'Cliente desde mar. 2026']);
  });

  it('con débito, el último cobro no va; sin importe, tampoco', () => {
    const c = armar(
      { status: 'ACTIVA', debitoAutomatico: 'PAUSADO' },
      { ultimoCobro: { total: 1000, registradoEn: '2026-11-23T15:00:00Z' } },
    );
    expect(textos(c)).toEqual(['Débito pausado']);
    const sin = armar(
      { status: 'ACTIVA' },
      { ultimoCobro: { total: null, registradoEn: '2026-11-23T15:00:00Z' } },
    );
    expect(sin.renglones).toEqual([]);
  });

  it('cargos en 0 o sin leer no agregan texto', () => {
    expect(armar({ status: 'ACTIVA' }, { cargosPendientes: 0 }).renglones).toEqual([]);
    expect(armar({ status: 'ACTIVA' }).atencion).toBe(false);
  });

  it('como mucho dos renglones, todo con mayúscula y nunca raya, undefined ni NaN', () => {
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
    const todos = [c.titular ?? '', c.detalle ?? '', ...textos(c)];
    expect(todos.join(' ')).not.toMatch(/—|undefined|NaN|null/);
    for (const t of todos.filter((x) => x)) expect(t[0]).toBe(t[0].toUpperCase());
  });
});
