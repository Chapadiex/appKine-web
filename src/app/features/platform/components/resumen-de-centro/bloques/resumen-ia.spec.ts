import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { PlatformOrganizationResponse } from '../../../../../api/generated/model/platform-organization-response';
import { provideApi } from '../../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../../core/interceptors/error.interceptor';
import { ResumenIa } from './resumen-ia';

const URL = '/api/v1/platform/organizations/4/ia';

describe('ResumenIa', () => {
  let fixture: ComponentFixture<ResumenIa>;
  let http: HttpTestingController;
  const html = (): HTMLElement => fixture.nativeElement as HTMLElement;

  async function abrir(centro: Partial<PlatformOrganizationResponse>): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideApi(''),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ResumenIa);
    fixture.componentRef.setInput('centro', { id: 4, ...centro });
    fixture.componentRef.setInput('idDelBloque', 'resumen-4-ia');
    await fixture.whenStable();
  }

  it('integrada: lee la ficha y muestra titular, barra y datos', async () => {
    await abrir({ ia: true });
    http.expectOne(URL).flush({
      adminConfigurada: false,
      nivelIa: 'INTEGRADA',
      estado: 'ACTIVA',
      modelo: 'claude-sonnet-5-5',
      consumo: {
        mes: '2026-12',
        consultas: 3,
        costoEstimadoUsd: 3.42,
        cupoUsd: 10,
        porcentajeDelCupo: 34,
      },
    });
    await fixture.whenStable();
    const texto = html().textContent ?? '';
    expect(texto).toContain('US$ 3,42 de 10');
    expect(texto).toContain('Sonnet 5.5');
    expect(html().querySelector('app-barra-de-uso')).not.toBeNull();
  });

  it('con su propia clave no pide nada y no hay barra', async () => {
    await abrir({ ia: true, iaPropia: true });
    http.expectNone(URL);
    expect(html().textContent).toContain('IA con su propia clave');
    expect(html().querySelector('app-barra-de-uso')).toBeNull();
  });

  it('sin IA no pide nada y el atajo cambia la contratación', async () => {
    await abrir({ ia: false });
    http.expectNone(URL);
    expect(html().textContent).toContain('No contrató IA');
    expect(html().textContent).toContain('Cambiar');
  });

  it('el atajo emite la sección', async () => {
    await abrir({ ia: false });
    const emitidas: string[] = [];
    fixture.componentInstance.irA.subscribe((s) => emitidas.push(s));
    html().querySelector<HTMLButtonElement>('.bloque__atajo')?.click();
    expect(emitidas).toEqual(['suscripcion']);
  });

  it('si la lectura falla muestra el error y reintentar vuelve a leer', async () => {
    await abrir({ ia: true });
    http.expectOne(URL).flush({}, { status: 500, statusText: 'Error' });
    await fixture.whenStable();
    expect(html().querySelector('[role="alert"]')).not.toBeNull();
    html().querySelector<HTMLButtonElement>('.bloque__reintentar')?.click();
    await fixture.whenStable();
    http
      .expectOne(URL)
      .flush({ adminConfigurada: false, nivelIa: 'INTEGRADA', estado: 'FALTA_CLAVE' });
    await fixture.whenStable();
    expect(html().textContent).toContain('Falta la clave');
    expect(html().textContent).toContain('falta cargar la clave');
    expect(html().textContent).toContain('Cargar clave');
  });
});
