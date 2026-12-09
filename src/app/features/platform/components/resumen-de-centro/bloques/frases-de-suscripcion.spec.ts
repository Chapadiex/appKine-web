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

const textos = (c: ReturnType<typeof armar>): string[] => c.frases.map((f) => f.texto);

describe('contenidoDeSuscripcion', () => {
  it('activa con período: vence en N días, con la fecha y los meses en la bajada', () => {
    const c = armar({
      status: 'ACTIVA',
      situacionDeCobro: 'AL_DIA',
      pagadoHasta: dias(18),
      mesesDelPeriodo: 1,
    });
    expect(c.titular).toBe('Vence en 18 días');
    expect(c.bajada).toMatch(/^el \d{2}\/\d{2}\/2026 · período de 1 mes$/);
    expect(c.estado).toEqual({ texto: 'Al día', tono: 'activa' });
    expect(c.frases).toEqual([]);
  });

  it('período de varios meses va en plural', () => {
    const c = armar({ status: 'ACTIVA', pagadoHasta: dias(40), mesesDelPeriodo: 3 });
    expect(c.bajada).toContain('período de 3 meses');
  });

  it('vence hoy, mañana y venció', () => {
    expect(armar({ status: 'ACTIVA', pagadoHasta: dias(0) }).titular).toBe('Vence hoy');
    expect(armar({ status: 'ACTIVA', pagadoHasta: dias(1) }).titular).toBe('Vence mañana');
    expect(armar({ status: 'ACTIVA', pagadoHasta: dias(-5) }).titular).toMatch(
      /^Venció el \d{2}\/\d{2}$/,
    );
  });

  it('por vencer usa la marca de cobro', () => {
    const c = armar({ status: 'ACTIVA', situacionDeCobro: 'POR_VENCER', pagadoHasta: dias(3) });
    expect(c.estado).toEqual({ texto: 'Por vencer', tono: 'info' });
  });

  it('en prueba: quedan N días', () => {
    const c = armar({ status: 'PRUEBA', pruebaHasta: dias(12) });
    expect(c.titular).toBe('Prueba: quedan 12 días');
    expect(c.bajada).toMatch(/^hasta el /);
    expect(c.estado).toEqual({ texto: 'En prueba', tono: 'info' });
  });

  it('en prueba que termina mañana y sin fecha', () => {
    expect(armar({ status: 'PRUEBA', pruebaHasta: dias(1) }).titular).toBe(
      'Prueba: termina mañana',
    );
    expect(armar({ status: 'PRUEBA' }).titular).toBe('En prueba');
  });

  it('prueba vencida: lo dice con fecha y en tono suspendida', () => {
    const c = armar({ status: 'PRUEBA', pruebaHasta: dias(-2) });
    expect(c.titular).toMatch(/^La prueba venció el \d{2}\/\d{2}\/2026$/);
    expect(c.estado).toEqual({ texto: 'Prueba vencida', tono: 'suspendida' });
    expect(c.bajada).toBeNull();
  });

  it('en gracia con cierre: avisa cuándo pasa a solo lectura, primero', () => {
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
    expect(c.estado?.tono).toBe('suspendida');
    expect(c.frases[0]).toEqual({
      texto: expect.stringMatching(/^Pasa a solo lectura el \d{2}\/\d{2}\.$/),
      aviso: true,
    });
  });

  it('solo lectura y sin acceso por falta de pago', () => {
    const sl = armar({
      status: 'ACTIVA',
      situacionDeCobro: 'SOLO_LECTURA',
      pagadoHasta: dias(-40),
    });
    expect(textos(sl)).toEqual(['Está en solo lectura por falta de pago.']);
    const sa = armar({ status: 'ACTIVA', situacionDeCobro: 'SIN_ACCESO', pagadoHasta: dias(-90) });
    expect(sa.estado?.tono).toBe('revocada');
    expect(textos(sa)).toEqual(['No puede entrar por falta de pago.']);
  });

  it('en deuda sin fecha de período usa el texto de la marca', () => {
    const c = armar({ status: 'ACTIVA', situacionDeCobro: 'EN_GRACIA' });
    expect(c.titular).toBe('Vencida, en gracia');
  });

  it('suspendida y cancelada usan el texto de la marca', () => {
    expect(armar({ status: 'SUSPENDIDA' }).titular).toBe('Suspendida');
    const c = armar({ status: 'CANCELADA' });
    expect(c.titular).toBe('Cancelada');
    expect(c.estado?.tono).toBe('revocada');
  });

  it('activa sin período ni control de cobro no inventa plazo', () => {
    const c = armar({ status: 'ACTIVA', situacionDeCobro: 'SIN_CONTROL' });
    expect(c.titular).toBe('Activa');
    expect(c.bajada).toBeNull();
  });

  it('débito con problema va primero como aviso y reemplaza a "Paga con débito"', () => {
    const c = armar(
      {
        status: 'ACTIVA',
        pagadoHasta: dias(10),
        debitoAutomatico: 'AUTORIZADO',
        debitoConProblema: true,
      },
      { cargosPendientes: 2 },
    );
    expect(c.frases[0]).toEqual({
      texto: 'El débito automático tiene un problema en Mercado Pago.',
      aviso: true,
    });
    expect(textos(c)).not.toContain('Paga con débito automático.');
  });

  it('último cobro del débito rechazado', () => {
    const c = armar(
      { status: 'ACTIVA', debitoAutomatico: 'AUTORIZADO' },
      { debito: { ultimoCobroRechazado: true } },
    );
    expect(textos(c)).toEqual(['El último cobro del débito automático fue rechazado.']);
  });

  it('débito autorizado, pausado y pendiente', () => {
    expect(textos(armar({ status: 'ACTIVA', debitoAutomatico: 'AUTORIZADO' }))).toEqual([
      'Paga con débito automático.',
    ]);
    expect(armar({ status: 'ACTIVA', debitoAutomatico: 'PAUSADO' }).frases[0].aviso).toBe(true);
    expect(textos(armar({ status: 'ACTIVA', debitoAutomatico: 'PENDIENTE' }))).toEqual([
      'El débito automático espera su autorización.',
    ]);
    expect(armar({ status: 'ACTIVA', debitoAutomatico: 'NINGUNO' }).frases).toEqual([]);
  });

  it('último cobro con importe y fecha; sin importe, solo la fecha', () => {
    const con = armar(
      { status: 'ACTIVA' },
      { ultimoCobro: { total: 45000, registradoEn: '2026-12-01T15:00:00Z' } },
    );
    expect(textos(con)).toEqual(['Último cobro: $ 45.000,00 el 01/12.']);
    const sin = armar(
      { status: 'ACTIVA' },
      { ultimoCobro: { total: null, registradoEn: '2026-12-01T15:00:00Z' } },
    );
    expect(textos(sin)).toEqual(['Último cobro el 01/12.']);
    expect(armar({ status: 'ACTIVA' }, { ultimoCobro: {} }).frases).toEqual([]);
  });

  it('cargos: 0, 1 y varios; si no se pudo leer, no hay frase', () => {
    expect(textos(armar({ status: 'ACTIVA' }, { cargosPendientes: 0 }))).toEqual([
      'No tiene cargos pendientes.',
    ]);
    expect(armar({ status: 'ACTIVA' }, { cargosPendientes: 1 }).frases).toEqual([
      { texto: 'Tiene 1 cargo pendiente.', aviso: true },
    ]);
    expect(textos(armar({ status: 'ACTIVA' }, { cargosPendientes: 3 }))).toEqual([
      'Tiene 3 cargos pendientes.',
    ]);
    expect(armar({ status: 'ACTIVA' }).frases).toEqual([]);
  });

  it('como mucho tres frases, los avisos primero', () => {
    const c = armar(
      { status: 'ACTIVA', pagadoHasta: dias(5), debitoAutomatico: 'AUTORIZADO' },
      {
        ultimoCobro: { total: 1000, registradoEn: '2026-12-01T15:00:00Z' },
        cargosPendientes: 2,
      },
    );
    expect(c.frases).toHaveLength(3);
    expect(c.frases[0].texto).toBe('Tiene 2 cargos pendientes.');
    expect(textos(c)).toEqual([
      'Tiene 2 cargos pendientes.',
      'Paga con débito automático.',
      'Último cobro: $ 1.000,00 el 01/12.',
    ]);
  });

  it('nunca muestra raya, undefined ni NaN', () => {
    const c = armar({ status: 'ACTIVA', situacionDeCobro: 'AL_DIA' });
    const todo = [c.titular, c.bajada ?? '', ...textos(c)].join(' ');
    expect(todo).not.toMatch(/—|undefined|NaN|null/);
  });

  it('sin cobros registrados lo dice; si no se pudo leer el historial, no', () => {
    expect(textos(armar({ status: 'ACTIVA' }, { sinCobros: true }))).toContain(
      'Todavía no tiene cobros registrados.',
    );
    expect(textos(armar({ status: 'ACTIVA' }))).not.toContain(
      'Todavía no tiene cobros registrados.',
    );
  });
});
