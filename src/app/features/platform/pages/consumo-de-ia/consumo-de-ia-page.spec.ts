import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';
import { ConsumoDeIaPage } from './consumo-de-ia-page';

const URL = '/api/v1/platform/ia/consumo';

const cliente = (id: number, nombre: string, extra: object = {}): object => ({
  organizationId: id,
  nombre,
  consultas: 200,
  costoEstimadoUsd: 6,
  costoOficialUsd: 5.8,
  cupoUsd: 20,
  porcentajeDelCupo: 30,
  estado: 'ACTIVO',
  ...extra,
});

const PANTALLA = {
  mes: '2026-12',
  totales: { consultas: 1200, costoEstimadoUsd: 48.5, costoOficialUsd: 46.1, cupoUsd: 80 },
  clientes: [
    cliente(1, 'Kine Centro'),
    cliente(2, 'Rehabilitar Norte', {
      porcentajeDelCupo: 91,
      costoEstimadoUsd: 18.2,
      estado: 'CERCA_DEL_CUPO',
    }),
    cliente(3, 'Movimiento Sur', {
      porcentajeDelCupo: 100,
      costoEstimadoUsd: 20.4,
      costoOficialUsd: undefined,
      estado: 'CUPO_AGOTADO',
    }),
    cliente(4, 'Ágil Salud', {
      consultas: 0,
      costoEstimadoUsd: 0,
      porcentajeDelCupo: 0,
      estado: 'FALTA_LA_CLAVE',
    }),
  ],
};

describe('ConsumoDeIaPage', () => {
  let fixture: ComponentFixture<ConsumoDeIaPage>;
  let httpMock: HttpTestingController;
  const html = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const pedido = (mes?: string) =>
    httpMock.expectOne(
      (r) =>
        r.url === URL && (mes === undefined ? !r.params.has('mes') : r.params.get('mes') === mes),
    );
  const filas = (): string[] =>
    Array.from(html().querySelectorAll('tbody tr')).map((f) =>
      f.querySelector('th')!.textContent!.trim(),
    );

  const abrir = async (respuesta: object = PANTALLA): Promise<void> => {
    fixture = TestBed.createComponent(ConsumoDeIaPage);
    await fixture.whenStable();
    pedido().flush(respuesta);
    await fixture.whenStable();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ConsumoDeIaPage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideApi(''),
        provideRouter([]),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it(
    'totales, tabla por cliente con enlace a la ficha, estados con texto y la nota de la demora',
    async () => {
      await abrir();
      const t = (id: string): string =>
        html().querySelector(`[data-testid="${id}"]`)!.textContent!.replace(/\s+/g, ' ').trim();
      expect(t('total-clientes')).toBe('4');
      expect(t('total-oficial')).toBe('US$ 46,10');
      expect(t('total-estimado')).toBe('US$ 48,50 de US$ 80 de cupo');
      expect(t('total-atencion')).toBe('1 sin clave · 1 cupo agotado · 1 cerca del cupo');
      expect(filas()).toEqual(['Kine Centro', 'Rehabilitar Norte', 'Movimiento Sur', 'Ágil Salud']);
      const enlace = html().querySelector<HTMLAnchorElement>('tbody a')!;
      expect(enlace.getAttribute('href')).toBe(
        '/plataforma/suscripciones?org=1&nombre=Kine%20Centro',
      );
      const estados = Array.from(html().querySelectorAll('tbody .marca-estado')).map((e) =>
        e.textContent!.trim(),
      );
      expect(estados).toEqual(['Funcionando', 'Cerca del cupo', 'Cupo agotado', 'Falta la clave']);
      expect(html().querySelectorAll('tbody [role="meter"]').length).toBe(4);
      expect(html().querySelector('[data-testid="consumo-nota"]')?.textContent).toContain(
        'hasta 24 h de demora',
      );
      expect(html().querySelector('[data-testid="consumo-nota"]')?.textContent).toContain(
        'con su key no figuran',
      );
      await esperarSinViolaciones(html());
    },
    TIMEOUT_AXE,
  );

  it('elegir otro mes pide ese mes', async () => {
    await abrir();
    const mes = html().querySelector<HTMLInputElement>('#consumo-mes')!;
    expect(mes.value).toBe('2026-12');
    mes.value = '2026-11';
    mes.dispatchEvent(new Event('change'));
    pedido('2026-11').flush({ ...PANTALLA, mes: '2026-11', clientes: [cliente(1, 'Kine Centro')] });
    await fixture.whenStable();
    expect(filas()).toEqual(['Kine Centro']);
    expect(html().querySelector('[data-testid="total-atencion"]')?.textContent).toContain(
      'Ninguno',
    );
    expect(html().querySelector('caption')?.textContent).toContain('noviembre de 2026');
  });

  it('cambiar de mes rápido cancela el pedido anterior: gana el último', async () => {
    await abrir();
    fixture.componentInstance['cambiarMes']('2026-11');
    const anterior = pedido('2026-11');
    fixture.componentInstance['cambiarMes']('2026-10');
    expect(anterior.cancelled).toBe(true);
    pedido('2026-10').flush({ ...PANTALLA, mes: '2026-10', clientes: [cliente(1, 'Octubre')] });
    await fixture.whenStable();
    expect(filas()).toEqual(['Octubre']);
  });

  it('busca por cliente y filtra por estado', async () => {
    await abrir();
    const buscador = html().querySelector<HTMLInputElement>('#consumo-busqueda')!;
    buscador.value = 'agil';
    buscador.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(filas()).toEqual(['Ágil Salud']);

    buscador.value = '';
    buscador.dispatchEvent(new Event('input'));
    const estado = html().querySelector<HTMLSelectElement>('#consumo-estado')!;
    estado.value = 'CUPO_AGOTADO';
    estado.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(filas()).toEqual(['Movimiento Sur']);
  });

  it('sin clientes con IA integrada dice por qué la tabla está vacía', async () => {
    await abrir({ ...PANTALLA, clientes: [] });
    expect(html().querySelector('table')).toBeNull();
    expect(html().textContent).toContain('Ningún cliente tiene IA integrada');
  });

  it('un error de lectura se dice y deja reintentar', async () => {
    fixture = TestBed.createComponent(ConsumoDeIaPage);
    await fixture.whenStable();
    pedido().flush({ status: 500, detail: 'Falló' }, { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();
    expect(html().textContent).toContain('No pudimos leer el consumo de IA');
    Array.from(html().querySelectorAll('button'))
      .find((b) => b.textContent?.includes('Reintentar'))!
      .click();
    pedido().flush(PANTALLA);
    await fixture.whenStable();
    expect(filas().length).toBe(4);
  });

  it('muestra el porcentaje redondeado como la barra', async () => {
    await abrir({ ...PANTALLA, clientes: [cliente(1, 'Kine', { porcentajeDelCupo: 62.4567 })] });
    expect(html().querySelector('.consumo__uso')?.textContent?.trim()).toBe('62 %');
  });
});
