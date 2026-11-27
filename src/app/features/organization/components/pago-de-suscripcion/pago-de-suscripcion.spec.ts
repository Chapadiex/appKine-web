import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';

import { PagoDeSuscripcion } from './pago-de-suscripcion';
import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { ContratacionStore } from '../../../../core/services/contratacion.store';
import { SessionService } from '../../../../core/services/session.service';

const BASE = '/api/v1/organizations/1/subscription';

function crear(query: Record<string, string> = {}) {
  TestBed.configureTestingModule({
    imports: [PagoDeSuscripcion],
    providers: [
      provideHttpClient(withInterceptors([errorInterceptor])),
      provideHttpClientTesting(),
      provideApi(''),
      provideRouter([]),
      {
        provide: ActivatedRoute,
        useValue: { snapshot: { queryParamMap: convertToParamMap(query) } },
      },
      { provide: ContratacionStore, useValue: { contratacion: signal(null), recargar: () => {} } },
      { provide: SessionService, useValue: {} },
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

  it('descarta la cotizacion de una cantidad de meses que ya no es la elegida', () => {
    const { http, fixture } = crear();
    http.expectOne((r) => r.url === `${BASE}/pagos`).flush([]);
    const inicial = http.expectOne((r) => r.url === `${BASE}/cotizacion`);
    const botones = Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('button'));
    const boton = (t: string) => botones.find((b) => b.textContent?.trim() === t)!;

    boton('3 meses').click();
    boton('6 meses').click();
    const pedidas = http.match((r) => r.url === `${BASE}/cotizacion`);
    expect(pedidas.map((p) => p.request.params.get('meses'))).toEqual(['3', '6']);

    // Llegan fuera de orden: primero la de 6 meses (la vigente) y despues las viejas.
    pedidas[1].flush({ meses: 6, total: 6000 });
    pedidas[0].flush({ meses: 3, total: 3000 });
    inicial.flush({ meses: 1, total: 1000 });
    fixture.detectChanges();

    const t = texto(fixture);
    expect(t).toContain('6.000');
    expect(t).not.toContain('3.000');
    expect(t).not.toContain('1.000,00');
    http.verify();
  });
});
