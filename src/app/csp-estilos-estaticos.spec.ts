import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MockInstance, vi } from 'vitest';

import { provideApi } from './api/generated/provide-api';
import { LandingPage } from './features/landing/landing-page';
import { CabeceraDeFichaFija } from './layout/cabecera-de-ficha-fija/cabecera-de-ficha-fija';

/**
 * Chequeo de CSP en el DOM (D1, 10/12/2026).
 *
 * <p>La imagen sirve `style-src 'self' 'nonce-…'`, sin `'unsafe-inline'`. Con esa política el
 * navegador ignora todo atributo `style` que llegue por `setAttribute`, que es como Angular aplica
 * un `style="…"` estatico de plantilla y un `host: { style }`. Los `<style>` del componente llevan
 * el nonce y los `[style.x]` van por CSSOM: esos pasan. Los E2E corren contra `ng serve`, que no
 * tiene CSP, asi que ninguno lo veia: la landing salia sin las barras del grafico de EVA y la banda
 * de la ficha sin `display: contents`.
 *
 * <p>Se espia `Element.prototype.setAttribute` mientras se montan la banda (va en todas las
 * pantallas) y la landing (tenia 18): ninguna llamada puede ser con `style`.
 */
describe('CSP: sin atributos style estaticos', () => {
  let setAttribute: MockInstance<Element['setAttribute']>;

  beforeEach(() => {
    setAttribute = vi.spyOn(Element.prototype, 'setAttribute');
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideApi(''),
      ],
    });
  });

  afterEach(() => {
    setAttribute.mockRestore();
  });

  function atributosStyle(): string[] {
    return setAttribute.mock.calls
      .filter(([nombre]) => nombre.toLowerCase() === 'style')
      .map(([, valor]) => valor);
  }

  it('la banda fija de la ficha no pone style en su host', () => {
    const fixture = TestBed.createComponent(CabeceraDeFichaFija);
    fixture.detectChanges();

    expect(atributosStyle()).toEqual([]);
    expect((fixture.nativeElement as HTMLElement).getAttribute('style')).toBeNull();
  });

  it('la landing dibuja la agenda, las barras de EVA y los cupos sin style', () => {
    const fixture = TestBed.createComponent(LandingPage);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/v1/public/precios')
      .flush(null, { status: 503, statusText: 'Service Unavailable' });
    fixture.detectChanges();

    const raiz = fixture.nativeElement as HTMLElement;
    expect(atributosStyle()).toEqual([]);
    // Las piezas siguen ahi, con su clase en vez del style.
    expect(raiz.querySelectorAll('.mini-evo__barras i')).toHaveLength(5);
    expect(raiz.querySelector('.mini-evo__barra--90')).not.toBeNull();
    expect(raiz.querySelectorAll('.mini-agenda__grilla .b')).toHaveLength(10);
    expect(raiz.querySelector('.mini-cupos__lleno--100')).not.toBeNull();
  });
});
