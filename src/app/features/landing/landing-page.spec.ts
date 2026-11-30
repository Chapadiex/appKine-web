import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { provideApi } from '../../api/generated/provide-api';

import { LandingPage } from './landing-page';
import { recomendarPlan } from './models/armador-de-plan';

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

  it('muestra todas las secciones de la landing y el CTA a la prueba', () => {
    const fixture = TestBed.createComponent(LandingPage);
    fixture.detectChanges();
    const raiz = fixture.nativeElement as HTMLElement;

    for (const id of ['portada', 'servicios', 'sedes', 'ia', 'prueba', 'preguntas']) {
      expect(raiz.querySelector(`#${id}`), id).not.toBeNull();
    }
    expect(raiz.querySelector('h1')?.textContent).toContain('El día entero de tu centro');
    // El plan se arma acá y los datos se piden en /prueba.
    expect(raiz.querySelector('#prueba a[href^="/prueba"]')).not.toBeNull();
    expect(raiz.querySelector('app-pedido-de-prueba')).toBeNull();
    // Sin autoregistro: los centros los crea la plataforma.
    expect(raiz.textContent).not.toContain('Crear una cuenta');
    expect(raiz.querySelectorAll('#preguntas details').length).toBeGreaterThan(3);
  });

  it('el armador recomienda el plan y lleva lo elegido a /prueba', () => {
    const fixture = TestBed.createComponent(LandingPage);
    fixture.detectChanges();
    const raiz = fixture.nativeElement as HTMLElement;
    const plan = (): string => raiz.querySelector('.resultado__nombre')?.textContent?.trim() ?? '';

    expect(plan()).toBe('Inicial');

    const opcion = [...raiz.querySelectorAll<HTMLInputElement>('app-armador-de-plan input')].find(
      (input) => input.value === 'mas-de-tres',
    );
    opcion!.click();
    fixture.detectChanges();

    expect(plan()).toBe('Centro');
    expect(raiz.querySelector('.plan--elegido')?.textContent).toContain('Centro');
    // Lo elegido viaja en la dirección: el pedido no lo vuelve a preguntar.
    const enlace = raiz.querySelector<HTMLAnchorElement>('.resultado__accion');
    expect(enlace?.getAttribute('href')).toContain('sedes=mas-de-tres');
  });

  it('"Comprar ahora" aparece sólo con el pago en línea prendido, y lleva la selección', () => {
    const fixture = TestBed.createComponent(LandingPage);
    fixture.detectChanges();
    const raiz = fixture.nativeElement as HTMLElement;
    const comprar = (): HTMLAnchorElement | null => raiz.querySelector('.resultado__comprar');
    const precios = {
      precios: [{ concepto: 'PLAN', codigo: 'BASE', servicios: 'KINESIOLOGIA', montoMensual: 15 }],
      escalones: [],
      pagoEnLinea: true,
    };

    // Precios sin tipo de cambio: no hay qué cobrar en pesos.
    TestBed.inject(HttpTestingController).expectOne('/api/v1/public/precios').flush(precios);
    fixture.detectChanges();
    expect(comprar()).toBeNull();
    expect(raiz.querySelector('.resultado__accion')?.textContent).toContain('Probalo gratis');

    // Con tipo de cambio pero el pago en línea apagado: tampoco.
    const apagado = TestBed.createComponent(LandingPage);
    apagado.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/v1/public/precios')
      .flush({ ...precios, pagoEnLinea: false, tipoDeCambio: { arsPorUsd: 1000 } });
    apagado.detectChanges();
    expect((apagado.nativeElement as HTMLElement).querySelector('.resultado__comprar')).toBeNull();

    const otra = TestBed.createComponent(LandingPage);
    otra.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/v1/public/precios')
      .flush({ ...precios, tipoDeCambio: { arsPorUsd: 1000 } });
    otra.detectChanges();
    const enlace = (otra.nativeElement as HTMLElement).querySelector('.resultado__comprar');
    expect(enlace?.textContent).toContain('Comprar ahora');
    expect(enlace?.getAttribute('href')).toBe(
      '/comprar?plan=base&servicios=kinesiologia&ia=no&meses=1',
    );
  });
});

describe('recomendarPlan', () => {
  it('una sede y sólo kinesiología, sin IA: Inicial, sin actividades ni IA', () => {
    const r = recomendarPlan({ sedes: 'una', servicios: 'kinesiologia', ia: 'no' });

    expect(r.plan.codigo).toBe('base');
    expect(r.incluye.map((g) => g.titulo)).toEqual(['1 sede', 'Kinesiología y rehabilitación']);
  });

  it('dos o tres sedes con los dos servicios e IA: Consultorio con toda la IA', () => {
    const r = recomendarPlan({ sedes: 'hasta-tres', servicios: 'ambos', ia: 'si' });

    expect(r.plan.codigo).toBe('crecimiento');
    const ia = r.incluye.find((g) => g.titulo === 'Adicional de IA');
    expect(ia?.items).toContain('Biblioteca del centro');
    expect(r.incluye.some((g) => g.titulo === 'Actividades')).toBe(true);
  });

  it('más de tres sedes con sólo actividades e IA: Red, y la IA sin las funciones clínicas', () => {
    const r = recomendarPlan({ sedes: 'mas-de-tres', servicios: 'actividades', ia: 'si' });

    expect(r.plan.codigo).toBe('red');
    const ia = r.incluye.find((g) => g.titulo === 'Adicional de IA');
    expect(ia?.items).toEqual(['Asistente de datos', 'Dictado por voz']);
    expect(r.incluye.some((g) => g.titulo === 'Kinesiología y rehabilitación')).toBe(false);
  });
});
