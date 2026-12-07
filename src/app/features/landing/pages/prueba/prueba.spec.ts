import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { Prueba } from './prueba';

const PRECIOS = {
  precios: [
    { concepto: 'PLAN', codigo: 'BASE', servicios: 'KINESIOLOGIA', montoMensual: 15 },
    { concepto: 'PLAN', codigo: 'CRECIMIENTO', servicios: 'AMBOS', montoMensual: 65 },
    { concepto: 'ADICIONAL', codigo: 'IA', montoMensual: 15 },
  ],
  escalones: [],
  tipoDeCambio: { arsPorUsd: 1000 },
};

describe('Prueba', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'prueba', component: Prueba }]),
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideApi(''),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => http.verify());

  async function abrir(direccion: string, precios: object | null = PRECIOS): Promise<HTMLElement> {
    await harness.navigateByUrl(direccion);
    const pedido = http.expectOne('/api/v1/public/precios');
    if (precios === null) {
      pedido.flush(null, { status: 503, statusText: 'Service Unavailable' });
    } else {
      pedido.flush(precios);
    }
    http
      .expectOne('/api/v1/terms')
      .flush({ aceptacionObligatoria: true, versionVigente: '2026-11-28', url: '/terminos' });
    harness.detectChanges();
    return harness.routeNativeElement!;
  }

  const elegidas = (raiz: HTMLElement): string[] =>
    [...raiz.querySelectorAll<HTMLInputElement>('.opcion__radio:checked')].map(
      (radio) => `${radio.name}=${radio.value}`,
    );

  const texto = (elemento: Element | null): string =>
    (elemento?.textContent ?? '').replace(/\u00a0/g, ' ').trim();

  it('arranca con lo que trae la dirección y dice cuánto cuesta después', async () => {
    const raiz = await abrir('/prueba?sedes=hasta-tres&servicios=ambos&ia=si');

    expect(elegidas(raiz)).toEqual([
      'prueba-sedes=hasta-tres',
      'prueba-servicios=ambos',
      'prueba-ia=integrada',
    ]);
    expect(texto(raiz.querySelector('.elegir__nota'))).toContain('Plan Consultorio');
    // El número grande es lo que se paga por mes al terminar: 65 del plan con los dos servicios + 15 de la IA.
    expect(texto(raiz.querySelector('.compra-total__rotulo'))).toBe('Después de la prueba');
    expect(texto(raiz.querySelector('.compra-total__usd'))).toBe('US$ 80');
    expect(texto(raiz.querySelector('.compra-total__notas'))).toContain('Hoy no pagás nada');
    // El plan se arma en la tarjeta: el formulario no lo vuelve a preguntar.
    expect(raiz.querySelector('#pedido-sedes')).toBeNull();
    expect(raiz.querySelector('#pedido-nombre')).not.toBeNull();
  });

  it('sin nada en la dirección arranca con una sede, kinesiología y sin IA', async () => {
    const raiz = await abrir('/prueba?sedes=doce&ia=quizas');

    expect(elegidas(raiz)).toEqual([
      'prueba-sedes=una',
      'prueba-servicios=kinesiologia',
      'prueba-ia=no',
    ]);
    expect(texto(raiz.querySelector('.elegir__nota'))).toContain('Plan Inicial');
    expect(texto(raiz.querySelector('.compra-total__usd'))).toBe('US$ 15');
  });

  it('cambiar una opción actualiza el plan y la dirección', async () => {
    const raiz = await abrir('/prueba');

    raiz
      .querySelector<HTMLInputElement>('input[name="prueba-sedes"][value="mas-de-tres"]')!
      .click();
    raiz.querySelector<HTMLInputElement>('input[name="prueba-servicios"][value="ambos"]')!.click();
    raiz.querySelector<HTMLInputElement>('input[name="prueba-ia"][value="propia"]')!.click();
    harness.detectChanges();
    await harness.fixture.whenStable();

    expect(texto(raiz.querySelector('.elegir__nota'))).toContain('Plan Centro');
    const url = TestBed.inject(Router).url;
    expect(url).toContain('sedes=mas-de-tres');
    expect(url).toContain('servicios=ambos');
    expect(url).toContain('ia=propia');
  });

  it('sin precios no promete un monto para después', async () => {
    const raiz = await abrir('/prueba', null);

    expect(texto(raiz.querySelector('.compra-total__usd'))).toBe('US$ 0');
    const notas = texto(raiz.querySelector('.compra-total__notas'));
    expect(notas).not.toContain('US$');
    expect(notas).toContain('elegís si seguís');
  });
});
