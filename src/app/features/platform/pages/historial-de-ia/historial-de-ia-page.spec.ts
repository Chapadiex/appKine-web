import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';
import { HistorialDeIaPage } from './historial-de-ia-page';

const URL = '/api/v1/platform/organizations/7/ia/historial';

const mes = (m: string, extra: object = {}): object => ({
  mes: m,
  consultas: 300,
  costoEstimadoUsd: 9,
  costoOficialUsd: 8.7,
  cupoUsd: 20,
  porcentajeDelCupo: 45,
  modelos: [
    { modelo: 'claude-sonnet-5-5', consultas: 200, costoEstimadoUsd: 8 },
    { modelo: 'claude-haiku-5-5', consultas: 100, costoEstimadoUsd: 1 },
  ],
  ...extra,
});

describe('HistorialDeIaPage', () => {
  let fixture: ComponentFixture<HistorialDeIaPage>;
  let httpMock: HttpTestingController;
  const html = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const pedido = (pagina: number, tam = 10) =>
    httpMock.expectOne(
      (r) =>
        r.url === URL &&
        r.params.get('page') === String(pagina) &&
        r.params.get('size') === String(tam),
    );

  const abrir = async (respuesta: object): Promise<void> => {
    fixture = TestBed.createComponent(HistorialDeIaPage);
    fixture.componentRef.setInput('orgId', '7');
    fixture.componentRef.setInput('nombre', 'Kine Centro');
    await fixture.whenStable();
    pedido(0).flush(respuesta);
    await fixture.whenStable();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HistorialDeIaPage],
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
    'un renglón por mes con detalle por modelo, cupo de entonces y enlace de vuelta a la IA del centro',
    async () => {
      await abrir({
        content: [mes('2026-12'), mes('2026-11', { cupoUsd: 15, costoOficialUsd: undefined })],
        page: 0,
        size: 10,
        totalElements: 2,
      });
      const filas = html().querySelectorAll('tbody tr');
      expect(filas.length).toBe(2);
      expect(filas[0].textContent).toContain('diciembre de 2026');
      expect(filas[0].textContent).toContain('claude-haiku-5-5: 100 consultas');
      expect(filas[1].textContent).toContain('US$ 15');
      expect(filas[1].textContent).toContain('—');
      expect(html().querySelector('h1, .cabecera-de-pagina__titulo')?.textContent).toContain(
        'Kine Centro',
      );
      expect(html().querySelector<HTMLAnchorElement>('a.boton')!.getAttribute('href')).toBe(
        '/plataforma/centros/7/inteligencia-artificial?nombre=Kine%20Centro',
      );
      expect(html().querySelector('a.boton')!.textContent).toContain('Volver a la IA del centro');
      await esperarSinViolaciones(html());
    },
    TIMEOUT_AXE,
  );

  it('pagina en el servidor', async () => {
    const treinta = Array.from({ length: 10 }, (_, i) =>
      mes(`2025-${String(i + 1).padStart(2, '0')}`),
    );
    await abrir({ content: treinta, page: 0, size: 10, totalElements: 25 });
    const siguiente = html().querySelector<HTMLButtonElement>('[aria-label="Página siguiente"]')!;
    siguiente.click();
    pedido(1).flush({ content: [mes('2024-12')], page: 1, size: 10, totalElements: 25 });
    await fixture.whenStable();
    expect(html().querySelectorAll('tbody tr').length).toBe(1);
  });

  it('paginar rápido cancela el pedido anterior: gana el último', async () => {
    await abrir({ content: [mes('2026-12')], page: 0, size: 10, totalElements: 25 });
    html().querySelector<HTMLButtonElement>('[aria-label="Página siguiente"]')!.click();
    await fixture.whenStable();
    const anterior = pedido(1);
    fixture.componentInstance['irA'](2);
    expect(anterior.cancelled).toBe(true);
    pedido(2).flush({ content: [mes('2024-01')], page: 2, size: 10, totalElements: 25 });
    await fixture.whenStable();
    expect(html().querySelector('tbody')?.textContent).toContain('enero de 2024');
  });

  it('sin consumo registrado muestra el estado vacío', async () => {
    await abrir({ content: [], page: 0, size: 10, totalElements: 0 });
    expect(html().querySelector('table')).toBeNull();
    expect(html().textContent).toContain('Todavía no hay consumo registrado');
  });

  it('un centro sin IA integrada (409) dice el motivo del backend', async () => {
    fixture = TestBed.createComponent(HistorialDeIaPage);
    fixture.componentRef.setInput('orgId', '7');
    await fixture.whenStable();
    pedido(0).flush(
      {
        status: 409,
        type: 'https://akine.app/problems/ia-no-incluida',
        detail: 'El centro no tiene IA integrada',
      },
      { status: 409, statusText: 'Conflict' },
    );
    await fixture.whenStable();
    expect(html().textContent).toContain('No pudimos leer el historial de IA');
    expect(html().textContent).toContain('El centro no tiene IA integrada');
  });

  it('muestra el porcentaje redondeado como la barra', async () => {
    await abrir({
      content: [mes('2026-12', { porcentajeDelCupo: 1234.567 })],
      page: 0,
      size: 10,
      totalElements: 1,
    });
    expect(html().querySelector('.historial__uso')?.textContent).toContain('1.235 %');
  });

  it.each(['abc', '0', '-3', '1.5'])('el centro "%s" de la ruta no sale a la red', async (id) => {
    fixture = TestBed.createComponent(HistorialDeIaPage);
    fixture.componentRef.setInput('orgId', id);
    await fixture.whenStable();
    expect(html().textContent).toContain('Ese centro no existe');
  });
});
