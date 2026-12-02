import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { provideApi } from '../../../../api/generated/provide-api';
import { ReporteDePlataformaPage } from './reporte-de-plataforma-page';

const REPORTE = '/api/v1/platform/reporte';

const DATOS = {
  indicadores: {
    ingresoMensualUsd: 1250,
    centrosActivos: 42,
    centrosEnPrueba: 5,
    centrosPorVencer30: 3,
    porVencer30Usd: 180,
  },
  meses: [
    {
      mes: '2026-11',
      cobradoUsd: 500,
      cobradoArs: 0,
      vencidoUsd: 120,
      vencidos: 2,
      altas: 4,
      bajas: 1,
      subidas: 1,
      bajadas: 0,
    },
    {
      mes: '2026-12',
      cobradoUsd: 300,
      cobradoArs: 0,
      vencidoUsd: 0,
      vencidos: 0,
      altas: 2,
      bajas: 0,
      subidas: 0,
      bajadas: 1,
    },
  ],
  porPlan: [
    { clave: 'BASE', cantidad: 30 },
    { clave: 'RED', cantidad: 10 },
  ],
  porEstado: [{ clave: 'ACTIVA', cantidad: 40 }],
  porServicio: [{ clave: 'AMBOS', cantidad: 40 }],
  porIa: [{ clave: 'CON_IA', cantidad: 20 }],
  embudo: { pedidos: 20, aprobados: 10, enPrueba: 5, convertidos: 6 },
  vencimientos: [
    { dias: 30, centros: 3, usd: 180 },
    { dias: 60, centros: 5, usd: 300 },
    { dias: 90, centros: 8, usd: 480 },
  ],
  cargosPendientes: { cantidad: 1, usd: 106.67, masDe30Dias: 0 },
};

describe('ReporteDePlataformaPage', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ReporteDePlataformaPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('muestra indicadores, totales y repartos, y vuelve a pedir con cada filtro', async () => {
    const fixture = TestBed.createComponent(ReporteDePlataformaPage);
    fixture.detectChanges();
    httpMock.expectOne((r) => r.url.endsWith('/plans')).flush([]);
    httpMock.expectOne((r) => r.url === REPORTE).flush(DATOS);
    await fixture.whenStable();
    fixture.detectChanges();

    const texto = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(texto).toContain('US$ 1.250,00');
    expect(texto).toContain('US$ 800,00');
    expect(texto).toContain('neto 5');
    expect(texto).toContain('conversión 60 %');
    expect(texto).toContain('75 %');

    const ia = fixture.nativeElement.querySelector('#reporte-ia') as HTMLSelectElement;
    ia.value = 'si';
    ia.dispatchEvent(new Event('change'));
    const filtrado = httpMock.expectOne((r) => r.url === REPORTE);
    expect(filtrado.request.params.get('ia')).toBe('true');
    filtrado.flush(DATOS);
  });
});
