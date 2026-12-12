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

  const comun = { precaucion: false, esAlergia: false, declarado: false };
  const DOS: AntecedenteDelResumen[] = [
    { ...comun, tipo: 'Quirúrgico', texto: 'apendicectomía (2012)' },
    { ...comun, tipo: 'Familiar', texto: 'hermano con hernia de disco' },
  ];
  const NUEVE: AntecedenteDelResumen[] = [
    { ...comun, tipo: 'Quirúrgico', texto: 'artroscopía de rodilla derecha (2019)' },
    { ...comun, tipo: 'Médico', texto: 'diabetes tipo 2' },
    { ...comun, tipo: 'Alergia', texto: 'penicilina', precaucion: true, esAlergia: true },
    { ...comun, tipo: 'Médico', texto: 'marcapasos desde 2021', precaucion: true },
    { ...comun, tipo: 'Medicación', texto: 'enalapril 10 mg' },
    { ...comun, tipo: 'Médico', texto: 'anticoagulado', precaucion: true },
    { ...comun, tipo: 'Familiar', texto: 'madre con artritis reumatoidea' },
    { ...comun, tipo: 'Hábito', texto: 'fuma 10 cigarrillos por día', declarado: true },
    { ...comun, tipo: 'Quirúrgico', texto: 'apendicectomía (2012)' },
  ];
  const renglones = (html: HTMLElement, selector = 'li') =>
    [...html.querySelectorAll(selector)].map((li) => li.textContent?.replace(/\s+/g, ' ').trim());

  it('un antecedente: «Tipo: texto» con el tipo en negrita, y avisa que no hay alergias', () => {
    const html = montar([DOS[0]]);
    const li = html.querySelector('li')!;
    expect(li.querySelector('b')?.textContent).toBe('Quirúrgico:');
    expect(li.textContent?.replace(/\s+/g, ' ').trim()).toBe('Quirúrgico: apendicectomía (2012)');
    expect(html.textContent).toContain('Sin alergias registradas');
  });

  it('sin precauciones: los renglones sin subtítulos', () => {
    const html = montar(DOS);
    expect(html.querySelector('h2')?.textContent?.trim()).toBe('Antecedentes');
    expect(html.querySelectorAll('li').length).toBe(2);
    expect(html.querySelector('h3')).toBeNull();
  });

  it('con precauciones: van primero todas, el resto completa 4 renglones y el «+N» dice cuántos faltan', () => {
    const html = montar(NUEVE);
    expect(renglones(html, '.antecedentes__lista--precauciones li')).toEqual([
      'Alergia: penicilina',
      'Médico: marcapasos desde 2021',
      'Médico: anticoagulado',
    ]);
    expect(renglones(html)).toHaveLength(4);
    expect(renglones(html).at(-1)).toBe('Quirúrgico: artroscopía de rodilla derecha (2019)');
    expect([...html.querySelectorAll('h3')].map((h) => h.textContent?.trim())).toEqual([
      'Precauciones',
      'Otros',
    ]);
    const mas = html.querySelector<HTMLAnchorElement>('.antecedentes__mas')!;
    expect(mas.textContent?.trim()).toBe('+5');
    expect(mas.getAttribute('aria-label')).toBe('Ver 5 antecedentes más en la historia clínica');
    expect(html.textContent).not.toContain('Sin alergias registradas');
  });

  it('lo que declaró el paciente lo dice', () => {
    const html = montar([NUEVE[7]]);
    expect(renglones(html)[0]).toBe('Hábito: fuma 10 cigarrillos por día · lo declaró el paciente');
  });

  it('«Ver todos» se alcanza con teclado y lleva a la historia con origen', async () => {
    const html = montar(DOS);
    const a = [...html.querySelectorAll('a')].find((x) => x.textContent?.trim() === 'Ver todos')!;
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
