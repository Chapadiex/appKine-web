import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { provideApi } from '../../../../api/generated/provide-api';
import { RegistroDePagos } from './registro-de-pagos';

const URL = '/api/v1/platform/movimientos';

describe('RegistroDePagos', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RegistroDePagos],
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

  it('muestra totales, cobros y cargos, y filtra por origen desde la primera página', async () => {
    const fixture = TestBed.createComponent(RegistroDePagos);
    fixture.detectChanges();
    httpMock
      .expectOne((r) => r.url === URL)
      .flush({
        content: [
          {
            tipo: 'COBRO',
            id: 1,
            organizationId: 7,
            centro: 'Centro Norte',
            fecha: '2026-12-01T15:00:00Z',
            origen: 'MANUAL',
            meses: 3,
            periodoDesde: '2026-12-01T03:00:00Z',
            periodoHasta: '2027-03-01T03:00:00Z',
            importeUsd: 185.25,
            descuentoPorcentaje: 5,
            estado: 'VIGENTE',
          },
          {
            tipo: 'CARGO',
            id: 2,
            organizationId: 7,
            centro: 'Centro Norte',
            fecha: '2026-12-01T16:00:00Z',
            origen: 'MANUAL',
            importeUsd: 20,
            estado: 'PENDIENTE',
            detalle: 'Cambio de contratación: Inicial → Centro',
          },
        ],
        page: 0,
        size: 20,
        totalElements: 2,
        totalPages: 1,
        cobradoUsd: 185.25,
        cobradoArs: 0,
        pendienteUsd: 20,
      });
    await fixture.whenStable();
    fixture.detectChanges();

    const texto = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(texto).toContain('Cobro de 3 meses');
    expect(texto).toContain('Cambio de contratación: Inicial → Centro');
    expect(texto).toContain('Pendiente');
    expect(texto).toContain('(−5 %)');

    const origen = fixture.nativeElement.querySelector('#registro-origen') as HTMLSelectElement;
    origen.value = 'MERCADO_PAGO';
    origen.dispatchEvent(new Event('change'));
    const filtrado = httpMock.expectOne((r) => r.url === URL);
    expect(filtrado.request.params.get('origen')).toBe('MERCADO_PAGO');
    expect(filtrado.request.params.get('page')).toBe('0');
    filtrado.flush({ content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 });
  });
});
