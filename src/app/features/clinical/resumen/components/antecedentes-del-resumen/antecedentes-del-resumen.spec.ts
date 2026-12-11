import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../../core/testing/axe';
import { AntecedenteDelResumen } from '../../modelos-del-resumen';
import { AntecedentesDelResumen } from './antecedentes-del-resumen';

describe('AntecedentesDelResumen', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', children: [] }])] });
  });

  function montar(antecedentes: AntecedenteDelResumen[]): HTMLElement {
    const fixture = TestBed.createComponent(AntecedentesDelResumen);
    fixture.componentRef.setInput('antecedentes', antecedentes);
    fixture.componentRef.setInput('rutaDeLaHistoria', ['/historia-clinica', 'personas', 7]);
    fixture.componentRef.setInput('urlDelResumen', '/pacientes/7/resumen');
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const DOS = [
    { tipo: 'Quirúrgico', texto: 'apendicectomía (2012)' },
    { tipo: 'Familiar', texto: 'hermano con hernia de disco' },
  ];

  it('vacío: «Sin antecedentes registrados» y sigue el enlace «Ver todos»', () => {
    const html = montar([]);
    expect(html.textContent).toContain('Sin antecedentes registrados');
    expect(html.querySelector('li')).toBeNull();
    expect(html.querySelector('a')?.textContent).toBe('Ver todos');
  });

  it('un antecedente: «Tipo: texto» con el tipo en negrita', () => {
    const li = montar([DOS[0]]).querySelector('li')!;
    expect(li.querySelector('b')?.textContent).toBe('Quirúrgico:');
    expect(li.textContent?.replace(/\s+/g, ' ').trim()).toBe('Quirúrgico: apendicectomía (2012)');
  });

  it('dos antecedentes: dos renglones', () => {
    const html = montar(DOS);
    expect(html.querySelector('h2')?.textContent).toBe('Antecedentes');
    expect(html.querySelectorAll('li').length).toBe(2);
  });

  it('«Ver todos» se alcanza con teclado y lleva a la historia con origen', async () => {
    const html = montar(DOS);
    const a = html.querySelector('a')!;
    document.body.append(html);
    a.focus();
    expect(document.activeElement).toBe(a);
    expect(a.getAttribute('href')).toBe('/historia-clinica/personas/7');
    a.click();
    expect(TestBed.inject(Router).currentNavigation()?.extras.state).toEqual({
      origen: { texto: 'Volver al Resumen', url: '/pacientes/7/resumen' },
    });
    await new Promise((r) => setTimeout(r));
    html.remove();
  });

  it(
    'no tiene violaciones de accesibilidad',
    async () => {
      await esperarSinViolaciones(montar(DOS));
    },
    TIMEOUT_AXE,
  );
});
