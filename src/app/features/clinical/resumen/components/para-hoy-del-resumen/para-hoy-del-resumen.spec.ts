import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../../core/testing/axe';
import { ItemParaHoyDelResumen } from '../../modelos-del-resumen';
import { ParaHoyDelResumen } from './para-hoy-del-resumen';

const ACCION: ItemParaHoyDelResumen = {
  texto: 'Dolor igual en las últimas 3 sesiones',
  requiereAccion: true,
  ruta: ['/pacientes', 7, 'evolucion'],
  query: { seccion: 'sesiones' },
};
const NEUTRO: ItemParaHoyDelResumen = {
  texto: 'Fuerza de prensión medida hace 6 sesiones',
  requiereAccion: false,
  ruta: ['/pacientes', 7, 'evolucion'],
};

describe('ParaHoyDelResumen', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', children: [] }])] });
  });

  function montar(items: ItemParaHoyDelResumen[]): HTMLElement {
    const fixture = TestBed.createComponent(ParaHoyDelResumen);
    fixture.componentRef.setInput('items', items);
    fixture.componentRef.setInput('urlDelResumen', '/pacientes/7/resumen');
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('vacío: «Nada pendiente.» y sin lista', () => {
    const html = montar([]);
    expect(html.querySelector('h2')?.textContent).toBe('Para hoy');
    expect(html.textContent).toContain('Nada pendiente.');
    expect(html.querySelector('ul')).toBeNull();
  });

  it('un ítem de acción: punto ámbar, aviso para lector de pantalla y destino con query', () => {
    const html = montar([ACCION]);
    const a = html.querySelector('a')!;
    expect(a.getAttribute('href')).toBe('/pacientes/7/evolucion?seccion=sesiones');
    expect(a.querySelector('.para-hoy__punto--accion')).not.toBeNull();
    expect(a.querySelector('app-icono')).toBeNull();
    expect(a.querySelector('.visualmente-oculto')?.textContent).toContain('Pide hacer algo');
    expect(a.textContent).toContain('›');
  });

  it('un ítem neutro: punto gris', () => {
    const a = montar([NEUTRO]).querySelector('a')!;
    expect(a.querySelector('.para-hoy__punto')).not.toBeNull();
    expect(a.querySelector('.para-hoy__punto--accion')).toBeNull();
    expect(a.querySelector('app-icono')).toBeNull();
    expect(a.querySelector('.visualmente-oculto')).toBeNull();
  });

  it('dos ítems: un renglón-enlace cada uno', () => {
    expect(montar([ACCION, NEUTRO]).querySelectorAll('li > a').length).toBe(2);
  });

  it('el enlace es alcanzable con teclado y navega con origen «Volver al Resumen»', async () => {
    const html = montar([ACCION]);
    const a = html.querySelector('a')!;
    document.body.append(html);
    a.focus();
    expect(document.activeElement).toBe(a);
    expect(a.tabIndex).toBeGreaterThanOrEqual(0);
    a.click();
    const estado = TestBed.inject(Router).currentNavigation()?.extras.state;
    expect(estado).toEqual({
      origen: { texto: 'Volver al Resumen', url: '/pacientes/7/resumen' },
    });
    await new Promise((r) => setTimeout(r));
    html.remove();
  });

  it(
    'no tiene violaciones de accesibilidad',
    async () => {
      await esperarSinViolaciones(montar([ACCION, NEUTRO]));
    },
    TIMEOUT_AXE,
  );
});
