import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { PreciosPage } from './precios-page';
import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';

const PRECIOS = '/api/v1/platform/precios';

const VIGENTES = {
  precios: [
    { concepto: 'PLAN', codigo: 'BASE', montoMensual: 10000, vigenteDesde: '2026-11-01T00:00:00Z' },
    { concepto: 'SEGUNDO_SERVICIO', montoMensual: 4000, vigenteDesde: '2026-11-01T00:00:00Z' },
    {
      concepto: 'ADICIONAL',
      codigo: 'IA',
      montoMensual: 6000,
      vigenteDesde: '2026-11-01T00:00:00Z',
    },
  ],
  escalones: [{ mesesDesde: 3, porcentaje: 5, vigenteDesde: '2026-11-01T00:00:00Z' }],
};

/** Carga los vigentes, precarga el formulario y manda la tanda completa con montos numericos. */
describe('PreciosPage', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PreciosPage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('muestra lo vigente y envía la tanda completa del formulario precargado', async () => {
    const fixture = TestBed.createComponent(PreciosPage);
    fixture.detectChanges();
    httpMock.expectOne((r) => r.url === PRECIOS && r.method === 'GET').flush(VIGENTES);
    httpMock.expectOne(`${PRECIOS}/historial`).flush([VIGENTES]);
    httpMock
      .expectOne((r) => r.url.endsWith('/plans'))
      .flush([{ code: 'BASE', name: 'Plan Base', ofrecido: true }]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('IVA incluido');
    expect(el.textContent).toContain('Plan Base');

    const pagina = fixture.componentInstance as unknown as Record<
      string,
      (...a: unknown[]) => unknown
    >;
    pagina['abrirFormulario']();
    pagina['cambiarMonto'](0, '12.500,50');
    pagina['guardar']();

    const carga = httpMock.expectOne((r) => r.url === PRECIOS && r.method === 'POST');
    expect(carga.request.body).toEqual({
      precios: [
        { concepto: 'PLAN', codigo: 'BASE', montoMensual: 12500.5 },
        { concepto: 'SEGUNDO_SERVICIO', montoMensual: 4000 },
        { concepto: 'ADICIONAL', codigo: 'IA', montoMensual: 6000 },
      ],
      escalones: [{ mesesDesde: 3, porcentaje: 5 }],
    });
    carga.flush(VIGENTES);
    httpMock.expectOne((r) => r.url === PRECIOS && r.method === 'GET').flush(VIGENTES);
    httpMock.expectOne(`${PRECIOS}/historial`).flush([]);
    httpMock.expectOne((r) => r.url.endsWith('/plans')).flush([]);
  });
});
