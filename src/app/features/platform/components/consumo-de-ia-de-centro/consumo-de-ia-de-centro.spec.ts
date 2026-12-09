import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';
import { ConsumoDeIaDeCentro } from './consumo-de-ia-de-centro';

describe('ConsumoDeIaDeCentro', () => {
  let fixture: ComponentFixture<ConsumoDeIaDeCentro>;
  const html = (): HTMLElement => fixture.nativeElement as HTMLElement;

  async function abrir(respuesta: object): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideApi(''),
      ],
    });
    fixture = TestBed.createComponent(ConsumoDeIaDeCentro);
    fixture.componentRef.setInput('orgId', 4);
    await fixture.whenStable();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/v1/platform/organizations/4/ia')
      .flush(respuesta);
    await fixture.whenStable();
  }

  it(
    'IA integrada: muestra el consumo real del mes contra el cupo',
    async () => {
      await abrir({
        nivelIa: 'INTEGRADA',
        estado: 'ACTIVA',
        modelo: 'claude-sonnet-5-5',
        adminConfigurada: false,
        consumo: {
          mes: '2026-12',
          consultas: 180,
          costoEstimadoUsd: 12.4,
          cupoUsd: 20,
          porcentajeDelCupo: 62,
        },
      });
      expect(html().textContent).toContain('Sonnet 5.5');
      expect(html().textContent).toContain('180');
      expect(html().textContent).toContain('62 %');
      await esperarSinViolaciones(html());
    },
    TIMEOUT_AXE,
  );

  it('con la key del centro no muestra consumo', async () => {
    await abrir({ nivelIa: 'PROPIA', adminConfigurada: false });
    expect(html().textContent).toContain('AKINE no ve su consumo');
    expect(html().querySelector('table')).toBeNull();
  });

  it('IA integrada que no funciona y sin consumo lo dice', async () => {
    await abrir({ nivelIa: 'INTEGRADA', estado: 'NO_FUNCIONA', adminConfigurada: false });
    expect(html().textContent).toContain('no está funcionando');
    expect(html().textContent).not.toContain('Todavía no hay consumo');
  });
});
