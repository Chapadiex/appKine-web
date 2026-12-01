import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { SesionesDeLaHistoria } from './sesiones-de-la-historia';
import { provideApi } from '../../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../../core/interceptors/error.interceptor';

const HC = 88;
const TIMELINE = `/api/v1/historias-clinicas/${HC}/timeline`;
const AHORA = new Date('2026-11-27T15:00:00Z');
const DIA_MS = 86_400_000;

function sesion(
  referencia: number,
  diasAtras: number,
  titulo: string | undefined = 'Kinesiología',
) {
  return {
    ocurrioEn: new Date(AHORA.getTime() - diasAtras * DIA_MS).toISOString(),
    origen: 'SESION',
    referencia,
    titulo,
  };
}

/**
 * Las sesiones del paciente en la historia clínica (27/11/2026): la columna compacta que quedó en
 * lugar del timeline. Cada una dice hace cuánto fue y abre su atención; la lista se pide de a
 * páginas con el cursor que trajo la anterior.
 */
describe('SesionesDeLaHistoria', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    // Sólo el reloj: «hace cuánto» se calcula contra la hora en que llega la página.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(AHORA);
    await TestBed.configureTestingModule({
      imports: [SesionesDeLaHistoria],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideApi(''),
        provideRouter([]),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    vi.useRealTimers();
  });

  it('pide sólo sesiones y cada una dice hace cuánto fue, con la hora en 24 h', async () => {
    const fixture = await montar();
    const pedido = httpMock.expectOne((r) => r.url === TIMELINE);
    expect(pedido.request.params.getAll('origen')).toEqual(['SESION']);
    expect(pedido.request.params.has('cursor')).toBe(false);

    pedido.flush({
      eventos: [
        // Una fecha apenas adelantada (reloj del servidor) no es «hace -1 días».
        sesion(1, -0.01),
        sesion(2, 1),
        sesion(3, 5),
        sesion(4, 35),
        sesion(5, 95),
        sesion(6, 400),
        sesion(7, 800, '  '),
        // Lo que no se puede abrir o fechar no se lista.
        { origen: 'SESION', ocurrioEn: AHORA.toISOString(), titulo: 'Sin referencia' },
        { origen: 'SESION', referencia: 8, titulo: 'Sin fecha' },
        { origen: 'SESION', referencia: 9, ocurrioEn: 'no-es-una-fecha', titulo: 'Fecha rota' },
      ],
    });
    await estabilizar(fixture);

    expect(textos(fixture, '.sesiones__hace')).toEqual([
      'hoy',
      'ayer',
      'hace 5 días',
      'hace un mes',
      'hace 3 meses',
      'hace un año',
      'hace 2 años',
    ]);
    // Sin título, «Sesión»: la fila nunca queda en blanco.
    expect(textos(fixture, '.sesiones__titulo').at(-1)).toBe('Sesión');
    for (const meta of textos(fixture, '.sesiones__meta')) {
      expect(meta).toMatch(/· \d{2}:\d{2}$/);
    }
    expect(texto(fixture, '.sesiones__cuenta')).toContain('7');
    expect(enlaces(fixture)).toContain('/atencion/sesiones/3');
  });

  it('con más páginas la cuenta lleva un «+» y «Ver sesiones anteriores» trae la que sigue', async () => {
    const fixture = await montar();
    httpMock
      .expectOne((r) => r.url === TIMELINE)
      .flush({ eventos: [sesion(1, 1), sesion(2, 2)], proximoCursor: 'c-1' });
    await estabilizar(fixture);
    expect(texto(fixture, '.sesiones__cuenta')).toContain('2+');

    boton(fixture, 'Ver sesiones anteriores').click();
    await estabilizar(fixture);
    const segunda = httpMock.expectOne((r) => r.url === TIMELINE);
    expect(segunda.request.params.get('cursor')).toBe('c-1');
    // Mientras llega, el botón lo dice y no se puede volver a tocar.
    expect(boton(fixture, 'Cargando').disabled).toBe(true);

    segunda.flush({ eventos: [sesion(3, 3)] });
    await estabilizar(fixture);

    expect(textos(fixture, '.sesiones__hace')).toHaveLength(3);
    expect(texto(fixture, '.sesiones__cuenta')).toContain('3');
    expect(texto(fixture, '.sesiones__cuenta')).not.toContain('+');
    expect(botones(fixture)).not.toContain('Ver sesiones anteriores');
  });

  it('mientras busca lo dice, y sin sesiones también', async () => {
    const fixture = await montar();
    expect(texto(fixture, '[role="status"]')).toContain('Buscando las sesiones');

    httpMock.expectOne((r) => r.url === TIMELINE).flush({});
    await estabilizar(fixture);

    expect(pagina(fixture).textContent).toContain('Todavía no tiene sesiones');
    expect(texto(fixture, '.sesiones__cuenta')).toContain('0');
  });

  it('un error se muestra y «Reintentar» vuelve a pedir desde el principio', async () => {
    const fixture = await montar();
    httpMock
      .expectOne((r) => r.url === TIMELINE)
      .flush({ status: 500 }, { status: 500, statusText: 'Server Error' });
    await estabilizar(fixture);
    expect(texto(fixture, '[role="alert"]').length).toBeGreaterThan(0);

    boton(fixture, 'Reintentar').click();
    await estabilizar(fixture);
    const otro = httpMock.expectOne((r) => r.url === TIMELINE);
    expect(otro.request.params.has('cursor')).toBe(false);
    otro.flush({ eventos: [sesion(1, 1)] });
    await estabilizar(fixture);

    expect(pagina(fixture).querySelector('[role="alert"]')).toBeNull();
    expect(textos(fixture, '.sesiones__hace')).toEqual(['ayer']);
  });

  it('una recarga pide de nuevo y descarta el pedido que estaba en vuelo', async () => {
    const fixture = await montar();
    const primero = httpMock.expectOne((r) => r.url === TIMELINE);

    fixture.componentRef.setInput('recargas', 1);
    await estabilizar(fixture);

    expect(primero.cancelled).toBe(true);
    httpMock.expectOne((r) => r.url === TIMELINE).flush({ eventos: [sesion(1, 0)] });
    await estabilizar(fixture);
    expect(textos(fixture, '.sesiones__hace')).toEqual(['hoy']);
  });
});

async function montar(): Promise<ComponentFixture<SesionesDeLaHistoria>> {
  const fixture = TestBed.createComponent(SesionesDeLaHistoria);
  fixture.componentRef.setInput('historiaClinicaId', HC);
  await estabilizar(fixture);
  return fixture;
}

async function estabilizar(fixture: ComponentFixture<SesionesDeLaHistoria>): Promise<void> {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

function pagina(fixture: ComponentFixture<SesionesDeLaHistoria>): HTMLElement {
  return fixture.nativeElement as HTMLElement;
}

function limpio(elemento: Element): string {
  return (elemento.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function texto(fixture: ComponentFixture<SesionesDeLaHistoria>, selector: string): string {
  const elemento = pagina(fixture).querySelector(selector);
  return elemento === null ? '' : limpio(elemento);
}

function textos(fixture: ComponentFixture<SesionesDeLaHistoria>, selector: string): string[] {
  return Array.from(pagina(fixture).querySelectorAll(selector)).map(limpio);
}

function botones(fixture: ComponentFixture<SesionesDeLaHistoria>): string[] {
  return textos(fixture, 'button');
}

function boton(fixture: ComponentFixture<SesionesDeLaHistoria>, rotulo: string): HTMLButtonElement {
  const encontrado = Array.from(pagina(fixture).querySelectorAll('button')).find((b) =>
    limpio(b).includes(rotulo),
  );
  if (encontrado === undefined) {
    throw new Error(`No hay un botón «${rotulo}». Hay: ${botones(fixture).join(' | ')}`);
  }
  return encontrado;
}

function enlaces(fixture: ComponentFixture<SesionesDeLaHistoria>): (string | null)[] {
  return Array.from(pagina(fixture).querySelectorAll('a')).map((a) => a.getAttribute('href'));
}
