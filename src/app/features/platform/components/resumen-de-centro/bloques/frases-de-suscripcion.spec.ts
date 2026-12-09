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
  it('activa con período: vence en N días, con el débito y el período en los datos', () => {
    const c = armar(
      {
        status: 'ACTIVA',
        situacionDeCobro: 'AL_DIA',
        pagadoHasta: dias(18),
        mesesDelPeriodo: 1,
        debitoAutomatico: 'AUTORIZADO',
      },
      { cargosPendientes: 0 },
    );
    expect(c.titular).toBe('Vence en 18 días');
    expect(c.datos).toEqual(['débito', 'sin cargos', '1 mes']);
    expect(c.avisos).toEqual([]);
  });

  it('período de varios meses va en plural y solo si entra en la línea', () => {
    expect(armar({ status: 'ACTIVA', pagadoHasta: dias(40), mesesDelPeriodo: 3 }).datos).toEqual([
      '3 meses',
    ]);
    const lleno = armar(
      { status: 'ACTIVA', pagadoHasta: dias(40), mesesDelPeriodo: 3, debitoAutomatico: 'PAUSADO' },
      { ultimoCobro: { total: 48000, registradoEn: '2026-12-01T15:00:00Z' } },
    );
    expect(lleno.datos).toEqual(['débito pausado', 'último cobro $ 48.000 el 01/12']);
  });

  it('vence hoy, mañana y venció', () => {
    expect(armar({ status: 'ACTIVA', pagadoHasta: dias(0) }).titular).toBe('Vence hoy');
    expect(armar({ status: 'ACTIVA', pagadoHasta: dias(1) }).titular).toBe('Vence mañana');
    expect(armar({ status: 'ACTIVA', pagadoHasta: dias(-5) }).titular).toMatch(
      /^Venció el \d{2}\/\d{2}$/,
    );
  });

  it('en prueba: quedan N días y hasta cuándo', () => {
    const c = armar({ status: 'PRUEBA', pruebaHasta: dias(12) });
    expect(c.titular).toBe('Prueba: quedan 12 días');
    expect(c.datos).toEqual([expect.stringMatching(/^hasta el \d{2}\/\d{2}$/)]);
  });

  it('en prueba que termina mañana y sin fecha', () => {
    expect(armar({ status: 'PRUEBA', pruebaHasta: dias(1) }).titular).toBe(
      'Prueba: termina mañana',
    );
    const sin = armar({ status: 'PRUEBA' });
    expect(sin.titular).toBe('En prueba');
    expect(sin.datos).toEqual([]);
  });

  it('prueba vencida: lo dice con la fecha corta', () => {
    const c = armar({ status: 'PRUEBA', pruebaHasta: dias(-2) });
    expect(c.titular).toMatch(/^La prueba venció el \d{2}\/\d{2}$/);
    expect(c.datos).toEqual([]);
  });

  it('en gracia con cierre: avisa cuándo pasa a solo lectura', () => {
    const c = armar(
      {
        status: 'ACTIVA',
        situacionDeCobro: 'EN_GRACIA',
        pagadoHasta: dias(-3),
        cierreEl: dias(7),
      },
      { cargosPendientes: 0 },
    );
    expect(c.titular).toMatch(/^Venció el /);
    expect(c.avisos).toEqual([expect.stringMatching(/^pasa a solo lectura el \d{2}\/\d{2}$/)]);
  });

  it('solo lectura y sin acceso por falta de pago', () => {
    const sl = armar({
      status: 'ACTIVA',
      situacionDeCobro: 'SOLO_LECTURA',
      pagadoHasta: dias(-40),
    });
    expect(sl.avisos).toEqual(['en solo lectura por falta de pago']);
    const sa = armar({ status: 'ACTIVA', situacionDeCobro: 'SIN_ACCESO', pagadoHasta: dias(-90) });
    expect(sa.avisos).toEqual(['sin acceso por falta de pago']);
  });

  it('en deuda sin fecha de período usa el texto de la marca', () => {
    expect(armar({ status: 'ACTIVA', situacionDeCobro: 'EN_GRACIA' }).titular).toBe(
      'Vencida, en gracia',
    );
  });

  it('suspendida y cancelada usan el texto de la marca', () => {
    expect(armar({ status: 'SUSPENDIDA' }).titular).toBe('Suspendida');
    expect(armar({ status: 'CANCELADA' }).titular).toBe('Cancelada');
  });

  it('activa sin período: "Activa", y "Activa, sin cobros" si el historial está vacío', () => {
    expect(armar({ status: 'ACTIVA', situacionDeCobro: 'SIN_CONTROL' }).titular).toBe('Activa');
    expect(armar({ status: 'ACTIVA' }, { sinCobros: true }).titular).toBe('Activa, sin cobros');
  });

  it('débito con problema va como aviso y reemplaza al dato "débito"', () => {
    const c = armar(
      {
        status: 'ACTIVA',
        pagadoHasta: dias(10),
        debitoAutomatico: 'AUTORIZADO',
        debitoConProblema: true,
      },
      { cargosPendientes: 2 },
    );
    expect(c.avisos).toEqual(['débito con problema en Mercado Pago', '2 cargos pendientes']);
    expect(c.datos).not.toContain('débito');
  });

  it('último cobro del débito rechazado', () => {
    const c = armar(
      { status: 'ACTIVA', debitoAutomatico: 'AUTORIZADO' },
      { debito: { ultimoCobroRechazado: true } },
    );
    expect(c.avisos).toEqual(['último cobro del débito rechazado']);
  });

  it('débito autorizado, pausado, por autorizar y sin débito', () => {
    const datos = (debitoAutomatico: string) => armar({ status: 'ACTIVA', debitoAutomatico }).datos;
    expect(datos('AUTORIZADO')).toEqual(['débito']);
    expect(datos('PAUSADO')).toEqual(['débito pausado']);
    expect(datos('PENDIENTE')).toEqual(['débito por autorizar']);
    expect(datos('NINGUNO')).toEqual(['sin débito']);
  });

  it('sin débito solo si se leyó; si no se pudo leer, no se dice', () => {
    expect(armar({ status: 'ACTIVA' }, { debito: {} }).datos).toEqual(['sin débito']);
    expect(armar({ status: 'ACTIVA' }).datos).toEqual([]);
  });

  it('último cobro con importe y fecha; sin importe, solo la fecha', () => {
    const con = armar(
      { status: 'ACTIVA' },
      { ultimoCobro: { total: 45000, registradoEn: '2026-12-01T15:00:00Z' } },
    );
    expect(con.datos).toEqual(['último cobro $ 45.000 el 01/12']);
    const sin = armar(
      { status: 'ACTIVA' },
      { ultimoCobro: { total: null, registradoEn: '2026-12-01T15:00:00Z' } },
    );
    expect(sin.datos).toEqual(['último cobro el 01/12']);
    expect(armar({ status: 'ACTIVA' }, { ultimoCobro: {} }).datos).toEqual([]);
  });

  it('cargos: 0 es un dato, 1 y varios son avisos; si no se pudo leer, nada', () => {
    expect(armar({ status: 'ACTIVA' }, { cargosPendientes: 0 }).datos).toEqual(['sin cargos']);
    const uno = armar({ status: 'ACTIVA' }, { cargosPendientes: 1 });
    expect(uno.avisos).toEqual(['1 cargo pendiente']);
    expect(uno.datos).toEqual([]);
    expect(armar({ status: 'ACTIVA' }, { cargosPendientes: 3 }).avisos).toEqual([
      '3 cargos pendientes',
    ]);
    const nada = armar({ status: 'ACTIVA' });
    expect(nada.datos).toEqual([]);
    expect(nada.avisos).toEqual([]);
  });

  it('como mucho tres datos y dos avisos', () => {
    const c = armar(
      {
        status: 'ACTIVA',
        pagadoHasta: dias(5),
        debitoAutomatico: 'AUTORIZADO',
        debitoConProblema: true,
        mesesDelPeriodo: 1,
      },
      {
        debito: { ultimoCobroRechazado: true },
        ultimoCobro: { total: 1000, registradoEn: '2026-12-01T15:00:00Z' },
        cargosPendientes: 2,
      },
    );
    expect(c.avisos).toHaveLength(2);
    expect(c.datos.length).toBeLessThanOrEqual(3);
  });

  it('nunca muestra raya, undefined ni NaN', () => {
    const c = armar({ status: 'ACTIVA', situacionDeCobro: 'AL_DIA' });
    const todo = [c.titular, ...c.datos, ...c.avisos].join(' ');
    expect(todo).not.toMatch(/—|undefined|NaN|null/);
  });
});
