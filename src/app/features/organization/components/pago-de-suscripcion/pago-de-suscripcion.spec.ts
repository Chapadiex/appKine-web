import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';

import { PagoDeSuscripcion } from './pago-de-suscripcion';
import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { ContratacionStore } from '../../../../core/services/contratacion.store';

const BASE = '/api/v1/organizations/1/subscription';

function crear(query: Record<string, string> = {}) {
  TestBed.configureTestingModule({
    imports: [PagoDeSuscripcion],
    providers: [
      provideHttpClient(withInterceptors([errorInterceptor])),
      provideHttpClientTesting(),
      provideApi(''),
      {
        provide: ActivatedRoute,
        useValue: { snapshot: { queryParamMap: convertToParamMap(query) } },
      },
      { provide: ContratacionStore, useValue: { contratacion: signal(null), recargar: () => {} } },
    ],
  });
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(PagoDeSuscripcion);
  fixture.componentRef.setInput('orgId', 1);
  fixture.detectChanges();
  return { http, fixture };
}

const texto = (f: { nativeElement: HTMLElement }) => f.nativeElement.textContent ?? '';

describe('PagoDeSuscripcion', () => {
  it('sinPreciosMuestraNoDisponible', async () => {
    const { http, fixture } = crear();
    http.expectOne((r) => r.url === `${BASE}/pagos`).flush([]);
    http
      .expectOne((r) => r.url === `${BASE}/cotizacion`)
      .flush(
        { type: 'https://akine.app/problems/precio-no-definido', status: 409 },
        {
          status: 409,
          statusText: 'Conflict',
          headers: { 'Content-Type': 'application/problem+json' },
        },
      );
    fixture.detectChanges();

    expect(texto(fixture)).toContain('El pago en línea no está disponible; comunicate con AKINE');
    expect(fixture.nativeElement.querySelector('button.boton:not(.boton--secundario)')).toBeNull();
    http.verify();
  });

  it('retornoIgnoraStatusDeLaUrl', async () => {
    const { http, fixture } = crear({
      pago: 'ref-1',
      status: 'approved',
      collection_status: 'approved',
    });
    await new Promise((r) => setTimeout(r, 20));
    http.expectOne((r) => r.url === `${BASE}/pagos`).flush([]);
    http.expectOne((r) => r.url === `${BASE}/cotizacion`).flush({ meses: 1, total: 1000 });
    http
      .expectOne((r) => r.url === `${BASE}/pagos/ref-1`)
      .flush({ intentoId: 'ref-1', estado: 'PENDIENTE', meses: 1 });
    fixture.detectChanges();

    const t = texto(fixture);
    expect(t).toContain('Pendiente de acreditación');
    expect(t).not.toContain('Pago aprobado');
    fixture.destroy();
  });
});
