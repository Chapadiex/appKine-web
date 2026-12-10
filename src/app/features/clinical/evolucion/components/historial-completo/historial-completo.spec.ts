import { TestBed } from '@angular/core/testing';

import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../../core/testing/axe';
import { problemasDelPaciente } from '../../modelos/evolucion-vista';
import { HOY, PERSONA_LUCAS, PERSONA_MARTA } from '../../pruebas/datos-de-prueba';
import { HistorialCompleto } from './historial-completo';

describe('HistorialCompleto', () => {
  function montar(persona: typeof PERSONA_MARTA) {
    const fixture = TestBed.createComponent(HistorialCompleto);
    fixture.componentRef.setInput('casos', persona.casos);
    fixture.componentRef.setInput('problemas', problemasDelPaciente(persona.casos!, HOY));
    fixture.componentRef.setInput('hoy', HOY);
    fixture.detectChanges();
    return fixture;
  }

  it('Marta: resumen, una fila por problema y una barra por caso', () => {
    const html = montar(PERSONA_MARTA).nativeElement as HTMLElement;
    expect(html.querySelector('.historial__resumen')?.textContent?.trim()).toBe(
      '4 casos entre 2023 y 2026 · 81 sesiones · 1 caso abierto. Un clic en un caso abre ese problema.',
    );
    expect(
      Array.from(html.querySelectorAll('.historial__problema')).map((t) => t.textContent?.trim()),
    ).toEqual(['Rodilla derecha', 'Hombro izquierdo', 'Columna lumbar']);
    expect(html.querySelectorAll('.historial__caso')).toHaveLength(4);
    expect(html.querySelectorAll('.historial__barra--abierta')).toHaveLength(1);
    expect(html.querySelectorAll('tbody tr')).toHaveLength(4);
  });

  it('el período deja afuera los casos que terminaron antes', () => {
    const fixture = montar(PERSONA_MARTA);
    const html = fixture.nativeElement as HTMLElement;
    const seisMeses = html.querySelectorAll<HTMLInputElement>('input[type=radio]')[0];
    seisMeses.click();
    fixture.detectChanges();
    expect(html.querySelectorAll('.historial__caso')).toHaveLength(1);
    expect(html.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(html.textContent).toContain('Sin casos en el período');
  });

  it('un clic o Enter en un caso abre su problema', () => {
    const fixture = montar(PERSONA_MARTA);
    const html = fixture.nativeElement as HTMLElement;
    const abiertos: string[] = [];
    fixture.componentInstance.abrir.subscribe((clave) => abiertos.push(clave));
    (html.querySelectorAll('.historial__caso')[1] as SVGGElement).dispatchEvent(
      new MouseEvent('click', { bubbles: true }),
    );
    html
      .querySelectorAll('.historial__caso')[0]
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    html.querySelector<HTMLButtonElement>('tbody tr:last-child button')!.click();
    expect(abiertos).toEqual(['p:rodilla derecha', 'p:rodilla derecha', 'p:columna lumbar']);
  });

  it('Lucas: un caso en el año', () => {
    const html = montar(PERSONA_LUCAS).nativeElement as HTMLElement;
    expect(html.querySelector('.historial__resumen')?.textContent).toContain(
      '1 caso en 2026 · 3 sesiones · 1 caso abierto.',
    );
  });

  it(
    'no tiene violaciones de accesibilidad',
    async () => {
      await esperarSinViolaciones(montar(PERSONA_MARTA).nativeElement);
    },
    TIMEOUT_AXE,
  );
});
