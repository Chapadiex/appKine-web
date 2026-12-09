import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { provideApi } from '../../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../../core/interceptors/error.interceptor';
import { ResumenSuscripcion } from './resumen-suscripcion';

describe('ResumenSuscripcion', () => {
  let fixture: ComponentFixture<ResumenSuscripcion>;
  let http: HttpTestingController;
  const html = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const base = '/api/v1/platform/organizations/7';

  async function abrir(): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideApi(''),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ResumenSuscripcion);
    fixture.componentRef.setInput('centro', {
      id: 7,
      status: 'ACTIVA',
      situacionDeCobro: 'AL_DIA',
      pagadoHasta: new Date(Date.now() + 10 * 86_400_000).toISOString(),
      debitoAutomatico: 'AUTORIZADO',
    });
    fixture.componentRef.setInput('idDelBloque', 'resumen-7-suscripcion');
    await fixture.whenStable();
  }

  afterEach(() => http.verify());

  it('lee débito, cobros y cargos y arma el bloque', async () => {
    await abrir();
    http.expectOne(`${base}/debito-automatico`).flush({ estado: 'AUTORIZADO' });
    http
      .expectOne((r) => r.url.startsWith(`${base}/cobros`))
      .flush([
        { total: 100, registradoEn: '2026-11-01T12:00:00Z', anuladoEn: '2026-11-02T12:00:00Z' },
        { total: 200, registradoEn: '2026-10-01T12:00:00Z' },
      ]);
    http
      .expectOne((r) => r.url.includes('/contratacion/ajustes'))
      .flush({ cargos: [{ estado: 'PENDIENTE' }, { estado: 'PAGADO' }] });
    await fixture.whenStable();
    const texto = html().textContent ?? '';
    expect(texto).toContain('Vence en 10 días');
    expect(texto).toContain('Paga con débito automático.');
    expect(texto).toContain('Último cobro: $ 200,00 el 01/10.');
    expect(texto).toContain('Tiene 1 cargo pendiente.');
  });

  it('si fallan las lecturas secundarias muestra igual lo que sabe de la fila', async () => {
    await abrir();
    http
      .expectOne(`${base}/debito-automatico`)
      .flush(null, { status: 404, statusText: 'Not Found' });
    http
      .expectOne((r) => r.url.startsWith(`${base}/cobros`))
      .flush(null, { status: 500, statusText: 'Error' });
    http
      .expectOne((r) => r.url.includes('/contratacion/ajustes'))
      .flush(null, { status: 500, statusText: 'Error' });
    await fixture.whenStable();
    const texto = html().textContent ?? '';
    expect(texto).toContain('Vence en 10 días');
    expect(texto).toContain('Paga con débito automático.');
    expect(texto).not.toContain('cargos');
    expect(texto).not.toContain('Último cobro');
  });
});
