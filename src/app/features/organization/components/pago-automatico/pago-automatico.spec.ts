import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';

import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { ContratacionStore } from '../../../../core/services/contratacion.store';
import { PerfilPropioStore } from '../../../../core/services/perfil-propio.store';
import { PagoAutomatico, TEXTO_DEBITO } from './pago-automatico';

const RUTA = '/api/v1/organizations/1/subscription/debito-automatico';

function crear(montoEstimado: number | null = 45000) {
  const recargas: number[] = [];
  TestBed.configureTestingModule({
    imports: [PagoAutomatico],
    providers: [
      provideHttpClient(withInterceptors([errorInterceptor])),
      provideHttpClientTesting(),
      provideApi(''),
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } },
      { provide: ContratacionStore, useValue: { recargar: () => recargas.push(1) } },
      {
        provide: PerfilPropioStore,
        useValue: {
          perfil: signal({ email: 'admin@centro.test' }),
          asegurarCargado: () => undefined,
        },
      },
    ],
  });
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(PagoAutomatico);
  const estados: string[] = [];
  fixture.componentInstance.estado.subscribe((e) => estados.push(e));
  fixture.componentRef.setInput('orgId', 1);
  fixture.componentRef.setInput('montoEstimado', montoEstimado);
  fixture.detectChanges();
  return { http, fixture, estados, recargas };
}

const texto = (f: { nativeElement: HTMLElement }) => f.nativeElement.textContent ?? '';

describe('PagoAutomatico', () => {
  it('sin débito ofrece activarlo con el monto estimado y el correo precargado', () => {
    const { http, fixture, estados } = crear();
    http.expectOne(RUTA).flush({ status: 404 }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();

    expect(texto(fixture)).toContain(TEXTO_DEBITO.activar);
    expect(
      fixture.nativeElement.querySelector('[data-testid="debito-estimado"]').textContent,
    ).toContain('45.000');
    expect((fixture.nativeElement.querySelector('#debito-email') as HTMLInputElement).value).toBe(
      'admin@centro.test',
    );
    expect(estados).toEqual(['NINGUNO']);
    http.verify();
  });

  it('un correo inválido deshabilita activar, y cancelar se puede deshacer antes de confirmar', () => {
    const { http, fixture } = crear();
    http.expectOne(RUTA).flush({ status: 404 }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();
    const campo = fixture.nativeElement.querySelector('#debito-email') as HTMLInputElement;
    campo.value = 'no-es-correo';
    campo.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(
      (fixture.nativeElement.querySelector('button.boton') as HTMLButtonElement).disabled,
    ).toBe(true);
    http.verify();

    TestBed.resetTestingModule();
    const otro = crear();
    otro.http
      .expectOne(RUTA)
      .flush({
        referencia: 'd-1',
        estado: 'AUTORIZADO',
        montoArs: 45000,
        emailPagador: 'p@centro.test',
      });
    otro.fixture.detectChanges();
    const boton = (texto: string) =>
      (
        Array.from(otro.fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[]
      ).find((b) => b.textContent?.includes(texto))!;
    boton(TEXTO_DEBITO.cancelar).click();
    otro.fixture.detectChanges();
    boton('No, dejarlo activo').click();
    otro.fixture.detectChanges();
    expect(boton(TEXTO_DEBITO.cancelar)).toBeTruthy();
    otro.http.verify();
  });

  it('activar manda el correo y con un pago en curso muestra el motivo del servidor', () => {
    const { http, fixture } = crear();
    http.expectOne(RUTA).flush({ status: 404 }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();

    (fixture.nativeElement.querySelector('button.boton') as HTMLButtonElement).click();
    const pedido = http.expectOne((r) => r.url === RUTA && r.method === 'POST');
    expect(pedido.request.body).toEqual({ emailPagador: 'admin@centro.test' });
    expect(pedido.request.headers.has('Idempotency-Key')).toBe(true);
    pedido.flush(
      {
        type: 'https://akine.app/problems/pago-en-curso',
        status: 409,
        detail: 'Hay un pago por período sin terminar.',
      },
      {
        status: 409,
        statusText: 'Conflict',
        headers: { 'Content-Type': 'application/problem+json' },
      },
    );
    fixture.detectChanges();

    expect(texto(fixture)).toContain('Hay un pago por período sin terminar.');
    http.verify();
  });

  it('autorizado muestra el monto, avisa un cobro rechazado y se cancela con confirmación', () => {
    const { http, fixture, estados, recargas } = crear();
    http.expectOne(RUTA).flush({
      referencia: 'd-1',
      estado: 'AUTORIZADO',
      montoArs: 45000,
      emailPagador: 'pagador@centro.test',
      ultimoCobroRechazado: true,
      ultimosCobros: [{ fecha: '2026-12-01T12:00:00Z', monto: 45000, estado: 'RECHAZADO' }],
    });
    fixture.detectChanges();

    expect(estados).toEqual(['AUTORIZADO']);
    expect(texto(fixture)).toContain('pagador@centro.test');
    expect(fixture.nativeElement.querySelector('[data-testid="debito-rechazado"]')).not.toBeNull();

    const botonCancelar = Array.from(fixture.nativeElement.querySelectorAll('button')).find((b) =>
      (b as HTMLButtonElement).textContent?.includes(TEXTO_DEBITO.cancelar),
    ) as HTMLButtonElement;
    botonCancelar.click();
    fixture.detectChanges();
    const confirmar = Array.from(fixture.nativeElement.querySelectorAll('button')).find((b) =>
      (b as HTMLButtonElement).textContent?.includes('Sí, cancelar'),
    ) as HTMLButtonElement;
    confirmar.click();
    http
      .expectOne((r) => r.url === RUTA && r.method === 'DELETE')
      .flush(null, { status: 204, statusText: 'No Content' });
    fixture.detectChanges();

    expect(estados).toEqual(['AUTORIZADO', 'NINGUNO']);
    expect(recargas.length).toBe(1);
    expect(texto(fixture)).toContain(TEXTO_DEBITO.activar);
    http.verify();
  });

  it('pendiente ofrece volver a Mercado Pago; sin precios y sin débito no muestra nada', () => {
    const { http, fixture } = crear();
    http.expectOne(RUTA).flush({
      referencia: 'd-1',
      estado: 'PENDIENTE',
      montoArs: 45000,
      initPoint: 'https://www.mercadopago.com.ar/x',
    });
    fixture.detectChanges();
    expect(texto(fixture)).toContain(TEXTO_DEBITO.esperando);
    expect(fixture.nativeElement.querySelector('a.boton')?.getAttribute('href')).toBe(
      'https://www.mercadopago.com.ar/x',
    );
    http.verify();

    TestBed.resetTestingModule();
    const otro = crear(null);
    otro.fixture.componentRef.setInput('ofrecerAlta', false);
    otro.http.expectOne(RUTA).flush({ status: 404 }, { status: 404, statusText: 'Not Found' });
    otro.fixture.detectChanges();
    expect(otro.fixture.nativeElement.querySelector('[data-testid="pago-automatico"]')).toBeNull();
    otro.http.verify();
  });
});
