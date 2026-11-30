import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';

import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { ResultadoDeCompra } from './resultado-de-compra';

const URL_ESTADO = '/api/v1/public/compras/ref-1';

function crear(query: Record<string, string>) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(withInterceptors([errorInterceptor])),
      provideHttpClientTesting(),
      provideApi(''),
      provideRouter([]),
      {
        provide: ActivatedRoute,
        useValue: { snapshot: { queryParamMap: convertToParamMap(query) } },
      },
    ],
  });
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(ResultadoDeCompra);
  fixture.detectChanges();
  return { http, fixture };
}

const texto = (f: { nativeElement: HTMLElement }): string => f.nativeElement.textContent ?? '';

describe('ResultadoDeCompra', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('LISTA muestra el correo enmascarado y deja de consultar, sin leer el status de la URL', () => {
    // Mercado Pago agrega `status`: la pantalla no lo mira, manda el estado del servidor.
    const { http, fixture } = crear({
      ref: 'ref-1',
      status: 'rejected',
      collection_status: 'null',
    });
    const region = fixture.nativeElement.querySelector('[aria-live]') as HTMLElement;
    expect(region.textContent).toContain('Confirmando tu pago');

    vi.advanceTimersByTime(0);
    http
      .expectOne(URL_ESTADO)
      .flush({ estado: 'PROVISIONANDO', emailEnmascarado: 'a•••@centro.test' });
    fixture.detectChanges();
    expect(texto(fixture)).toContain('Confirmando tu pago');
    expect(texto(fixture)).not.toContain('rechazado');

    vi.advanceTimersByTime(3000);
    http.expectOne(URL_ESTADO).flush({ estado: 'LISTA', emailEnmascarado: 'a•••@centro.test' });
    fixture.detectChanges();

    // La misma región viva de antes anuncia el desenlace.
    expect(fixture.nativeElement.querySelector('[aria-live]')).toBe(region);
    expect(region.textContent).toContain(
      'Te mandamos un correo a a•••@centro.test para que fijes tu contraseña y entres',
    );
    vi.advanceTimersByTime(10_000);
    http.expectNone(URL_ESTADO);
    fixture.destroy();
  });

  it('RECHAZADO ofrece reintentar volviendo a /comprar', () => {
    const { http, fixture } = crear({ ref: 'ref-1' });
    vi.advanceTimersByTime(0);
    http.expectOne(URL_ESTADO).flush({ estado: 'RECHAZADO', emailEnmascarado: 'a•••@centro.test' });
    fixture.detectChanges();

    expect(texto(fixture)).toContain('El pago fue rechazado');
    const reintentar = fixture.nativeElement.querySelector('a.resultado-compra__accion');
    expect(reintentar?.textContent).toContain('Reintentar');
    expect(reintentar?.getAttribute('href')).toMatch(/^\/comprar/);
    vi.advanceTimersByTime(10_000);
    http.expectNone(URL_ESTADO);
    fixture.destroy();
  });

  it('404: el enlace venció', () => {
    const { http, fixture } = crear({ ref: 'ref-1' });
    vi.advanceTimersByTime(0);
    http
      .expectOne(URL_ESTADO)
      .flush({ status: 404, title: 'No encontrado' }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();

    expect(texto(fixture)).toContain('Este enlace venció');
    vi.advanceTimersByTime(10_000);
    http.expectNone(URL_ESTADO);
    fixture.destroy();
  });

  function unMinuto(http: HttpTestingController, estado: string): void {
    for (let t = 0; t < 60_000; t += 3000) {
      vi.advanceTimersByTime(t === 0 ? 0 : 3000);
      http.expectOne(URL_ESTADO).flush({ estado });
    }
    vi.advanceTimersByTime(3000);
    http.match(URL_ESTADO).forEach((r) => r.flush({ estado }));
  }

  it('al minuto todavía creando el centro dice que sigue confirmando', () => {
    const { http, fixture } = crear({ ref: 'ref-1' });
    unMinuto(http, 'PROVISIONANDO');
    fixture.detectChanges();

    expect(texto(fixture)).toContain('Seguimos confirmando');
    expect(texto(fixture)).toContain('Te vamos a avisar por correo');
    fixture.destroy();
  });

  it('al minuto esperando el pago ofrece volver a comprar con lo elegido', () => {
    window.sessionStorage.setItem(
      'akine.compra.seleccion',
      JSON.stringify({ plan: 'red', servicios: 'ambos', ia: 'si', meses: '6' }),
    );
    const { http, fixture } = crear({ ref: 'ref-1' });
    unMinuto(http, 'ESPERANDO_PAGO');
    fixture.detectChanges();

    expect(texto(fixture)).toContain('No vimos tu pago');
    const volver = fixture.nativeElement.querySelector('a.resultado-compra__accion');
    expect(volver?.textContent).toContain('Volver a comprar');
    expect(volver?.getAttribute('href')).toContain('plan=red');
    window.sessionStorage.clear();
    fixture.destroy();
  });

  it('LISTA borra la selección recordada', () => {
    window.sessionStorage.setItem('akine.compra.seleccion', JSON.stringify({ plan: 'red' }));
    const { http, fixture } = crear({ ref: 'ref-1' });
    vi.advanceTimersByTime(0);
    http.expectOne(URL_ESTADO).flush({ estado: 'LISTA' });
    fixture.detectChanges();

    expect(texto(fixture)).toContain('Te mandamos un correo para que fijes');
    expect(window.sessionStorage.getItem('akine.compra.seleccion')).toBeNull();
    fixture.destroy();
  });

  it('400 (referencia mal formada) se trata como un enlace vencido', () => {
    const { http, fixture } = crear({ ref: 'ref-1' });
    vi.advanceTimersByTime(0);
    http
      .expectOne(URL_ESTADO)
      .flush({ status: 400, title: 'Mal' }, { status: 400, statusText: 'Bad Request' });
    fixture.detectChanges();

    expect(texto(fixture)).toContain('Este enlace venció');
    vi.advanceTimersByTime(10_000);
    http.expectNone(URL_ESTADO);
    fixture.destroy();
  });

  it('sin referencia: el enlace venció', () => {
    const { http, fixture } = crear({});
    expect(texto(fixture)).toContain('Este enlace venció');
    http.expectNone(URL_ESTADO);
  });

  it.each([
    ['PAGO_PENDIENTE', 'Pago pendiente de acreditación'],
    ['A_REVISAR', 'Recibimos tu pago'],
    ['VENCIDA', 'Este enlace venció'],
    ['DEVUELTA', 'Tu pago fue devuelto en Mercado Pago; no se creó el centro.'],
  ])('%s muestra «%s»', (estado, esperado) => {
    const { http, fixture } = crear({ ref: 'ref-1' });
    vi.advanceTimersByTime(0);
    http.expectOne(URL_ESTADO).flush({ estado });
    fixture.detectChanges();
    expect(texto(fixture)).toContain(esperado);
    fixture.destroy();
  });
});
