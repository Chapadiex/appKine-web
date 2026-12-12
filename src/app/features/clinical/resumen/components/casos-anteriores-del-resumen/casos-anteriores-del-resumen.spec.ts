import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../../core/testing/axe';
import { CasoAnteriorDelResumen } from '../../modelos-del-resumen';
import { CasosAnterioresDelResumen } from './casos-anteriores-del-resumen';

const caso = (n: number): CasoAnteriorDelResumen => ({
  casoId: n,
  zona: `Zona ${n}`,
  desde: '03/2025',
  hasta: '06/2025',
  sesiones: 10 + n,
  cierre: 'alta',
  ruta: ['/historia-clinica', 'personas', 7, 'casos', n],
});

describe('CasosAnterioresDelResumen', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', children: [] }])] });
  });

  function montar(cantidad: number): HTMLElement {
    const fixture = TestBed.createComponent(CasosAnterioresDelResumen);
    fixture.componentRef.setInput(
      'casos',
      Array.from({ length: cantidad }, (_, i) => caso(i + 1)),
    );
    fixture.componentRef.setInput('rutaDeLaHistoria', ['/historia-clinica', 'personas', 7]);
    fixture.componentRef.setInput('urlDelResumen', '/pacientes/7/resumen');
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('sin casos anteriores la tarjeta no se pinta', () => {
    expect(montar(0).querySelector('section')).toBeNull();
  });

  it('un caso: renglón en dos líneas, sin chip', () => {
    const html = montar(1);
    expect(html.querySelector('h2')?.textContent).toBe('Casos anteriores');
    expect(html.querySelectorAll('li').length).toBe(1);
    expect(html.querySelector('.casos__mas')).toBeNull();
    expect(html.querySelector('li b')?.textContent).toBe('Zona 1');
    expect(html.querySelector('.casos__detalle')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      '03/2025 → 06/2025 · 11 sesiones · alta',
    );
    expect(html.querySelector('li a')?.getAttribute('href')).toBe(
      '/historia-clinica/personas/7/casos/1',
    );
  });

  it('dos casos: dos renglones, sin chip', () => {
    const html = montar(2);
    expect(html.querySelectorAll('li').length).toBe(2);
    expect(html.querySelector('.casos__mas')).toBeNull();
  });

  it('seis casos: muestra 2 y el chip «+4» con su nombre accesible', () => {
    const html = montar(6);
    expect(html.querySelectorAll('li').length).toBe(2);
    const chip = html.querySelector('.casos__mas')!;
    expect(chip.textContent?.trim()).toBe('+4');
    expect(chip.getAttribute('aria-label')).toBe(
      'Ver 4 casos anteriores más en la historia clínica',
    );
    expect(chip.getAttribute('href')).toBe('/historia-clinica/personas/7');
  });

  it('tres casos: «+1»', () => {
    expect(montar(3).querySelector('.casos__mas')?.textContent?.trim()).toBe('+1');
  });

  it('los enlaces se alcanzan con teclado y navegan con origen', async () => {
    const html = montar(6);
    document.body.append(html);
    const enlaces = Array.from(html.querySelectorAll('a'));
    expect(enlaces.length).toBe(3);
    for (const a of enlaces) {
      a.focus();
      expect(document.activeElement).toBe(a);
    }
    enlaces[1].click();
    expect(TestBed.inject(Router).currentNavigation()?.extras.state).toEqual({
      origen: { texto: 'Volver al Resumen', url: '/pacientes/7/resumen' },
    });
    await new Promise((r) => setTimeout(r));
    html.remove();
  });

  it(
    'no tiene violaciones de accesibilidad',
    async () => {
      await esperarSinViolaciones(montar(6));
    },
    TIMEOUT_AXE,
  );
});
