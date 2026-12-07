import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { provideApi } from '../../api/generated/provide-api';

import { LandingPage } from './landing-page';
import { recomendarPlan } from './models/armador-de-plan';

const URL_PRECIOS = '/api/v1/public/precios';

/** La matriz de prueba: tres planes por tres combinaciones de servicios, más la IA. */
const PRECIOS = {
  precios: [
    { concepto: 'PLAN', codigo: 'BASE', servicios: 'ACTIVIDADES', montoMensual: 10 },
    { concepto: 'PLAN', codigo: 'BASE', servicios: 'KINESIOLOGIA', montoMensual: 15 },
    { concepto: 'PLAN', codigo: 'BASE', servicios: 'AMBOS', montoMensual: 20 },
    { concepto: 'PLAN', codigo: 'CRECIMIENTO', servicios: 'ACTIVIDADES', montoMensual: 30 },
    { concepto: 'PLAN', codigo: 'CRECIMIENTO', servicios: 'KINESIOLOGIA', montoMensual: 50 },
    { concepto: 'PLAN', codigo: 'CRECIMIENTO', servicios: 'AMBOS', montoMensual: 65 },
    { concepto: 'PLAN', codigo: 'RED', servicios: 'ACTIVIDADES', montoMensual: 60 },
    { concepto: 'PLAN', codigo: 'RED', servicios: 'KINESIOLOGIA', montoMensual: 100 },
    { concepto: 'PLAN', codigo: 'RED', servicios: 'AMBOS', montoMensual: 120 },
    { concepto: 'ADICIONAL', codigo: 'IA', montoMensual: 15 },
    { concepto: 'ADICIONAL', codigo: 'IA_PROPIA', montoMensual: 5 },
  ],
  escalones: [
    { mesesDesde: 3, porcentaje: 5 },
    { mesesDesde: 12, porcentaje: 17 },
  ],
  tipoDeCambio: { arsPorUsd: 1000 },
  pagoEnLinea: true,
};

describe('LandingPage', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideApi(''),
      ],
    });
  });

  function abrir(precios: object | null = PRECIOS) {
    const fixture = TestBed.createComponent(LandingPage);
    fixture.detectChanges();
    const pedido = TestBed.inject(HttpTestingController).expectOne(URL_PRECIOS);
    if (precios === null) {
      pedido.flush(null, { status: 503, statusText: 'Service Unavailable' });
    } else {
      pedido.flush(precios);
    }
    fixture.detectChanges();
    return { fixture, raiz: fixture.nativeElement as HTMLElement };
  }

  /** El texto de un elemento sin espacios duros: los montos se formatean con \u00a0. */
  const texto = (elemento: Element | null | undefined): string =>
    (elemento?.textContent ?? '').replace(/\u00a0/g, ' ').trim();

  const precioDe = (raiz: HTMLElement): string[] =>
    [...raiz.querySelectorAll('.plan__precio b')].map((b) => texto(b));

  const elegir = (raiz: HTMLElement, nombre: string, valor: string): void =>
    raiz.querySelector<HTMLInputElement>(`input[name="${nombre}"][value="${valor}"]`)!.click();

  it('tiene un solo título, las secciones con ancla y los CTA a la prueba', () => {
    const { raiz } = abrir();

    expect(raiz.querySelectorAll('h1').length).toBe(1);
    expect(raiz.querySelector('h1')?.textContent).toContain('Tu centro de kinesiología');
    for (const id of ['producto', 'ia', 'planes', 'faq']) {
      expect(raiz.querySelector(`#${id}`), id).not.toBeNull();
    }
    expect(raiz.querySelector('.cab a[href="/prueba"]')?.textContent).toContain('Probar gratis');
    expect(raiz.querySelector('.hero a[href="/prueba"]')?.textContent).toContain('30 días');
    // Sin autoregistro: los centros los crea la plataforma.
    expect(raiz.textContent).not.toContain('Crear una cuenta');
    // Los mocks son decorativos: no se leen.
    expect(raiz.querySelector('.hero__mock')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('sin precios los planes no muestran montos ni ofrecen comprar', () => {
    const { raiz } = abrir(null);

    expect(raiz.querySelectorAll('.plan').length).toBe(3);
    expect(raiz.querySelectorAll('.plan__consulta').length).toBe(3);
    expect(raiz.querySelector('.btn--comprar')).toBeNull();
    expect(raiz.querySelector('.cierre__comprar')).toBeNull();
    // Sin precios el plazo no cambiaria nada a la vista: no se ofrece.
    expect(raiz.querySelector('input[name="lp-meses"]')).toBeNull();
    // La prueba se puede pedir igual, con las sedes del plan.
    expect(raiz.querySelectorAll('.plan a[href^="/prueba?"]').length).toBe(3);
  });

  it('el precio de cada plan sigue a los servicios, la IA y los meses', () => {
    const { fixture, raiz } = abrir();
    expect(precioDe(raiz)).toEqual(['US$ 15', 'US$ 50', 'US$ 100']);
    expect(raiz.querySelector('.plan--destacado h3')?.textContent).toContain('Consultorio');

    elegir(raiz, 'lp-servicios', 'ambos');
    fixture.detectChanges();
    expect(precioDe(raiz)).toEqual(['US$ 20', 'US$ 65', 'US$ 120']);
    expect(raiz.querySelector('.plan__incluye')?.textContent).toContain('Clases, pases y abonos');

    expect(texto(raiz.querySelector('.armador__grupo--ia'))).toContain('Tu key +US$ 5');
    elegir(raiz, 'lp-ia', 'propia');
    fixture.detectChanges();
    expect(precioDe(raiz)).toEqual(['US$ 25', 'US$ 70', 'US$ 125']);
    expect(raiz.querySelector('#lp-ia-ayuda')?.textContent).toContain('API key de tu proveedor');

    elegir(raiz, 'lp-ia', 'integrada');
    fixture.detectChanges();
    expect(precioDe(raiz)).toEqual(['US$ 35', 'US$ 80', 'US$ 135']);
    expect(texto(raiz.querySelector('.armador__grupo--ia'))).toContain('Integrada +US$ 15');
    expect(raiz.querySelector('.plan__incluye')?.textContent).toContain('Asistente de IA');

    elegir(raiz, 'lp-meses', '12');
    fixture.detectChanges();
    // (20 + 15) × 12 × 0,83 = 348,60, y en pesos al tipo de cambio.
    const inicial = texto(raiz.querySelector('.plan__precio'));
    expect(inicial).toContain('348,60');
    expect(inicial).toContain('17 % de descuento');
    expect(inicial).toContain('348.600');
  });

  it('"Comprar ahora" lleva la selección y "Probar gratis" las sedes del plan', () => {
    const { fixture, raiz } = abrir();
    elegir(raiz, 'lp-meses', '3');
    fixture.detectChanges();

    const planes = [...raiz.querySelectorAll('.plan')];
    expect(planes[0].querySelector('.btn--comprar')?.getAttribute('href')).toBe(
      '/comprar?plan=base&servicios=kinesiologia&ia=no&meses=3',
    );
    expect(planes[2].querySelector('.btn--comprar')?.getAttribute('href')).toContain('plan=red');
    expect(planes[1].querySelector('a[href^="/prueba"]')?.getAttribute('href')).toBe(
      '/prueba?sedes=hasta-tres&servicios=kinesiologia&ia=no',
    );
    expect(raiz.querySelector('.cierre__comprar')).not.toBeNull();
  });

  it('con el pago en línea apagado o sin tipo de cambio no ofrece comprar', () => {
    expect(
      abrir({ ...PRECIOS, pagoEnLinea: false }).raiz.querySelector('.btn--comprar'),
    ).toBeNull();

    const sinCambio = abrir({ ...PRECIOS, tipoDeCambio: undefined }).raiz;
    expect(sinCambio.querySelector('.btn--comprar')).toBeNull();
    // El precio en dólares sí se muestra.
    expect(precioDe(sinCambio)).toEqual(['US$ 15', 'US$ 50', 'US$ 100']);
  });

  it('las preguntas se abren de a una', () => {
    const { fixture, raiz } = abrir();
    const botones = [...raiz.querySelectorAll<HTMLButtonElement>('.faq__item button')];
    const abiertas = (): string[] => botones.map((b) => b.getAttribute('aria-expanded') ?? '');

    expect(botones.length).toBeGreaterThan(5);
    expect(abiertas().filter((a) => a === 'true').length).toBe(1);

    botones[2].click();
    fixture.detectChanges();
    expect(abiertas()[0]).toBe('false');
    expect(abiertas()[2]).toBe('true');
    expect(raiz.querySelector<HTMLElement>('#faq-panel-2')?.hidden).toBe(false);

    botones[2].click();
    fixture.detectChanges();
    expect(abiertas().every((a) => a === 'false')).toBe(true);
  });

  it('el menú del teléfono se abre, y elegir una sección lo cierra y va a ella', () => {
    const { fixture, raiz } = abrir();
    const irA = vi.fn();
    raiz.querySelector<HTMLElement>('#planes')!.scrollIntoView = irA;
    const menu = raiz.querySelector<HTMLButtonElement>('.cab__menu')!;

    expect(raiz.querySelector('#menu-movil')).toBeNull();
    menu.click();
    fixture.detectChanges();
    expect(menu.getAttribute('aria-expanded')).toBe('true');

    raiz.querySelector<HTMLAnchorElement>('#menu-movil a[href="/#planes"]')!.click();
    fixture.detectChanges();
    expect(irA).toHaveBeenCalled();
    expect(raiz.querySelector('#menu-movil')).toBeNull();
    expect(document.activeElement?.id).toBe('planes-titulo');

    // Escape también lo cierra.
    menu.click();
    fixture.detectChanges();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(raiz.querySelector('#menu-movil')).toBeNull();
  });
});

describe('recomendarPlan', () => {
  it('una sede y sólo kinesiología, sin IA: Inicial, sin actividades ni IA', () => {
    const { plan, incluye } = recomendarPlan({ sedes: 'una', servicios: 'kinesiologia', ia: 'no' });

    expect(plan.codigo).toBe('base');
    expect(incluye.map((g) => g.titulo)).toEqual(['1 sede', 'Kinesiología y rehabilitación']);
  });

  it('dos o tres sedes con los dos servicios e IA: Consultorio con toda la IA', () => {
    const { plan, incluye } = recomendarPlan({
      sedes: 'hasta-tres',
      servicios: 'ambos',
      ia: 'integrada',
    });

    expect(plan.codigo).toBe('crecimiento');
    const ia = incluye.find((g) => g.titulo === 'Adicional de IA');
    expect(ia?.items).toContain('Analizador de evolución del caso');
  });

  it('más de tres sedes con sólo actividades e IA: Red, y la IA sin las funciones clínicas', () => {
    const { plan, incluye } = recomendarPlan({
      sedes: 'mas-de-tres',
      servicios: 'actividades',
      ia: 'integrada',
    });

    expect(plan.codigo).toBe('red');
    const ia = incluye.find((g) => g.titulo === 'Adicional de IA');
    expect(ia?.items).toEqual(['Asistente de datos', 'Dictado por voz']);
  });

  it('con la key propia: las mismas funciones y la key del proveedor', () => {
    const { incluye } = recomendarPlan({ sedes: 'una', servicios: 'actividades', ia: 'propia' });

    const ia = incluye.find((g) => g.titulo === 'IA con tu key');
    expect(ia?.items).toEqual([
      'Con la API key de tu proveedor',
      'Asistente de datos',
      'Dictado por voz',
    ]);
  });
});
