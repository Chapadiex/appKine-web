import { ComponentFixture, TestBed } from '@angular/core/testing';

import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../../../core/testing/axe';
import { CasoDeLaMaqueta, lucas, marta } from '../datos-de-la-maqueta';
import { SesionDelGrafico, TratamientoDelGrafico } from '../modelos-de-graficos';
import { SesionPorSesion } from './sesion-por-sesion';

/**
 * «Sesión por sesión» con los dos pacientes de la maqueta: Marta (13 sesiones, un hueco de 3
 * semanas y dos versiones del plan) y Lucas (3 sesiones).
 */
describe('SesionPorSesion', () => {
  function montar(caso: CasoDeLaMaqueta, extra: Record<string, unknown> = {}) {
    const fixture = TestBed.createComponent(SesionPorSesion);
    fixture.componentRef.setInput('sesiones', caso.sesiones);
    fixture.componentRef.setInput('tratamientos', caso.tratamientos);
    fixture.componentRef.setInput('huecos', caso.huecos);
    fixture.componentRef.setInput('eventosDelPlan', caso.eventosDelPlan);
    for (const [clave, valor] of Object.entries(extra)) {
      fixture.componentRef.setInput(clave, valor);
    }
    fixture.detectChanges();
    return { fixture, html: fixture.nativeElement as HTMLElement };
  }

  const textos = (html: HTMLElement, selector: string) =>
    [...html.querySelectorAll(selector)].map((n) => n.textContent?.trim());

  function fechas(fixture: ComponentFixture<SesionPorSesion>, desde: string, hasta: string): void {
    const html = fixture.nativeElement as HTMLElement;
    const [campoDesde, campoHasta] = [
      ...html.querySelectorAll<HTMLInputElement>('.sesiones__fecha-control'),
    ];
    campoDesde.value = desde;
    campoDesde.dispatchEvent(new Event('change'));
    campoHasta.value = hasta;
    campoHasta.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  const periodo = (html: HTMLElement) =>
    html.querySelector('.sesiones__periodo-texto')?.textContent?.trim();
  const botonTodo = (html: HTMLElement) =>
    [...html.querySelectorAll<HTMLButtonElement>('.sesiones__herramientas button')].find(
      (b) => b.textContent?.trim() === 'Todo el caso',
    )!;

  it('Marta: una vertical y una fecha por sesión, el hueco rayado y la línea cortada en dos', () => {
    const { html } = montar(marta());
    expect(html.querySelectorAll('.sesiones__vertical')).toHaveLength(13);
    expect(textos(html, '.sesiones__fecha')[0]).toBe('05/10');
    expect(textos(html, '.sesiones__fecha').at(-1)).toBe('07/12');
    expect(textos(html, '.sesiones__hueco-texto')).toEqual(['Sin sesiones: 3 semanas']);
    expect(html.querySelector('.sesiones__hueco-rayas')?.getAttribute('d')).toMatch(/^M/);
    // 9 sesiones antes del hueco y 4 después: dos tramos.
    expect(html.querySelectorAll('.sesiones__linea')).toHaveLength(2);
    expect(html.querySelectorAll('.sesiones__punto-dibujo')).toHaveLength(13);
  });

  it('Marta: escala del dolor, referencias y los dos cambios de plan con su rótulo', () => {
    const { html } = montar(marta());
    const todo = html.querySelector('svg')!.textContent!;
    for (const rotulo of ['Dolor', '↓ Más abajo es mejor', 'Peor imaginable', 'Sin dolor']) {
      expect(todo).toContain(rotulo);
    }
    expect(textos(html, '.sesiones__referencia-texto')).toEqual([
      'Al empezar: 7',
      'Referencia −2 puntos: 5',
    ]);
    expect(textos(html, '.sesiones__plan-texto')).toEqual([
      'Plan v1: 2 por semana, 8 semanas',
      'Plan v2: se suma magnetoterapia',
    ]);
    expect(html.querySelectorAll('.sesiones__plan')).toHaveLength(2);
  });

  it('Marta: «Refiere el paciente» escribe la palabra de cada sesión y solo resalta «peor»', () => {
    const { html } = montar(marta());
    const palabras = textos(html, '.sesiones__refiere');
    // La primera sesión no tiene anterior: 12 palabras.
    expect(palabras).toHaveLength(12);
    expect(palabras.slice(0, 3)).toEqual(['mejor', 'igual', 'igual']);
    expect(textos(html, '.sesiones__refiere--peor')).toEqual(['peor']);
  });

  it('Marta: las palabras de sesiones juntas alternan renglón para no pisarse (24/11 y 26/11)', () => {
    const { html } = montar(marta());
    const palabras = [...html.querySelectorAll<SVGTextElement>('.sesiones__refiere')].map((t) => ({
      x: Number(t.getAttribute('x')),
      y: Number(t.getAttribute('y')),
    }));
    // Dos palabras seguidas a menos de 44 (el mismo criterio que las fechas) nunca comparten renglón.
    const juntas = palabras.filter((p, i) => i > 0 && p.x - palabras[i - 1].x < 44);
    expect(juntas.length).toBeGreaterThan(0);
    for (let i = 1; i < palabras.length; i++) {
      if (palabras[i].x - palabras[i - 1].x < 44) {
        expect(palabras[i].y).not.toBe(palabras[i - 1].y);
      }
    }
    const renglones = new Set(palabras.map((p) => p.y));
    expect(renglones.size).toBe(2);
    // El segundo renglón queda por encima del bloque de tratamientos.
    const titulo = [...html.querySelectorAll<SVGTextElement>('.sesiones__titulo')].find(
      (t) => t.textContent?.trim() === 'Tratamientos aplicados',
    )!;
    expect(Math.max(...renglones)).toBeLessThan(Number(titulo.getAttribute('y')) - 10);
  });

  it('Marta: tratamientos con forma, total al lado del nombre y aclaración de causa', () => {
    const { html } = montar(marta());
    expect(textos(html, '.sesiones__rotulo').slice(1)).toEqual([
      'Ejercicios terapéuticos · 13',
      'Crioterapia · 4',
      'TENS · 6',
      'Magnetoterapia · 7',
    ]);
    // 13 + 4 + 6 + 7 marcas, más las 4 muestras al lado de los nombres.
    expect(html.querySelectorAll('.sesiones__forma')).toHaveLength(30 + 4);
    expect(html.textContent).toContain('no prueba qué causó el cambio');
    expect(textos(html, '.sesiones__clave')).toEqual([
      'Dolor en cada sesión',
      'Valor al empezar',
      'Referencia: 2 puntos menos que al empezar',
      'Cambio de plan',
      'Sin sesiones',
    ]);
  });

  it('con más de cuatro tratamientos, los que sobran van juntos en «Otros»', () => {
    const base = marta();
    const extra: TratamientoDelGrafico[] = [
      { id: 'laser', nombre: 'Láser', total: 2 },
      { id: 'masoterapia', nombre: 'Masoterapia', total: 1 },
    ];
    const sesiones: SesionDelGrafico[] = base.sesiones.map((s, i) => ({
      ...s,
      practicas: [...s.practicas, ...(i < 2 ? ['laser'] : []), ...(i === 1 ? ['masoterapia'] : [])],
    }));
    const { html } = montar({
      ...base,
      sesiones,
      tratamientos: [...base.tratamientos, ...extra],
    });
    const filas = textos(html, '.sesiones__rotulo').slice(1);
    expect(filas).toHaveLength(5);
    // Láser en las sesiones 1 y 2, Masoterapia en la 2: «Otros» en 2 sesiones.
    expect(filas.at(-1)).toBe('Otros · 2');
    expect(html.querySelectorAll('.sesiones__forma-otros')).toHaveLength(1 + 2);
    expect(html.querySelectorAll('.sesiones__tratamiento title')[4]?.textContent).toBe(
      'Otros: Láser, Masoterapia',
    );
  });

  it('abre en todo el caso, aunque el caso sea largo, con el período escrito', () => {
    const base = marta();
    // Un caso de 13 semanas: se agrega una sesión el 07/09. Ya no se recorta a las últimas 4.
    const temprana: SesionDelGrafico = {
      sesionId: 's0',
      fecha: '2026-09-07',
      numero: 0,
      dolor: 8,
      refiere: null,
      practicas: [],
    };
    const { html } = montar({ ...base, sesiones: [temprana, ...base.sesiones] });
    expect(html.querySelectorAll('.sesiones__vertical')).toHaveLength(14);
    const [desde, hasta] = [...html.querySelectorAll<HTMLInputElement>('.sesiones__fecha-control')];
    expect([desde.value, hasta.value]).toEqual(['2026-09-07', '2026-12-07']);
    expect([desde.min, desde.max]).toEqual(['2026-09-07', '2026-12-07']);
    expect(periodo(html)).toBe('Todo el caso: 14 sesiones, del 07/09 al 07/12.');
    expect(botonTodo(html).disabled).toBe(true);
    expect(html.querySelectorAll('.sesiones__fuera')).toHaveLength(0);
  });

  it('un período entre fechas atenúa lo de afuera sin cambiar la escala, y «Todo el caso» vuelve', () => {
    const { fixture, html } = montar(marta());
    const xAntes = html.querySelector('.sesiones__vertical')?.getAttribute('x1');
    fechas(fixture, '2026-10-20', '2026-11-05');
    expect(periodo(html)).toBe(
      '4 sesiones entre el 20/10 y el 05/11; lo de afuera queda atenuado.',
    );
    // Mismas sesiones y mismas posiciones: no hay zoom.
    expect(html.querySelectorAll('.sesiones__vertical')).toHaveLength(13);
    expect(html.querySelector('.sesiones__vertical')?.getAttribute('x1')).toBe(xAntes);
    expect(html.querySelectorAll('.sesiones__fuera')).toHaveLength(2);
    expect(botonTodo(html).disabled).toBe(false);

    botonTodo(html).click();
    fixture.detectChanges();
    expect(periodo(html)).toBe('Todo el caso: 13 sesiones, del 05/10 al 07/12.');
    expect(html.querySelectorAll('.sesiones__fuera')).toHaveLength(0);
  });

  it('una sola fecha abre esa sesión; si ese día no hubo, ofrece las más cercanas', () => {
    const { fixture, html } = montar(marta());
    fechas(fixture, '2026-10-12', '2026-10-12');
    expect(periodo(html)).toBe('Una sola fecha: la sesión del 12/10.');
    const detalle = () => html.querySelector('.sesiones__detalle');
    expect(detalle()?.textContent).toContain('Sesión 3 · 12/10');
    // Con una sola fecha el detalle es el período: no se cierra.
    expect(detalle()?.querySelector('button')).toBeNull();

    fechas(fixture, '2026-10-06', '2026-10-06');
    expect(periodo(html)).toBe('No hubo sesión el 06/10.');
    const cercanas = [...detalle()!.querySelectorAll<HTMLButtonElement>('button')];
    expect(cercanas.map((b) => b.textContent?.trim())).toEqual(['05/10', '08/10']);
    cercanas[0].click();
    fixture.detectChanges();
    expect(detalle()?.textContent).toContain('Sesión 1 · 05/10');
    expect(detalle()?.textContent).toContain('Primera sesión');
  });

  it('si «Desde» queda después de «Hasta» lo dice y no atenúa nada', () => {
    const { fixture, html } = montar(marta());
    fechas(fixture, '2026-11-10', '2026-11-01');
    expect(periodo(html)).toBe('«Desde» es posterior a «Hasta».');
    expect(html.querySelector('.sesiones__periodo-texto--error')).not.toBeNull();
    expect(html.querySelectorAll('.sesiones__fuera')).toHaveLength(0);
  });

  it('tocar una fecha abre el detalle de esa sesión y «Cerrar» lo oculta', () => {
    const { fixture, html } = montar(lucas());
    const botones = [...html.querySelectorAll<HTMLButtonElement>('.sesiones__boton-fecha')];
    expect(botones).toHaveLength(3);
    botones[1].click();
    fixture.detectChanges();
    const detalle = html.querySelector('.sesiones__detalle');
    expect(detalle?.textContent).toContain('Sesión 2');
    expect(detalle?.textContent).toContain('Mejor que la sesión anterior');
    expect(botones[1].getAttribute('aria-pressed')).toBe('true');

    detalle!.querySelector<HTMLButtonElement>('button')!.click();
    fixture.detectChanges();
    expect(html.querySelector('.sesiones__detalle')).toBeNull();
  });

  it('Lucas: 3 sesiones, lo que refirió en palabras y sin hueco', () => {
    const deLucas = montar(lucas());
    expect(deLucas.html.querySelectorAll('.sesiones__vertical')).toHaveLength(3);
    expect(textos(deLucas.html, '.sesiones__refiere')).toEqual(['mejor', 'igual']);
    expect(deLucas.html.querySelectorAll('.sesiones__clave--hueco')).toHaveLength(0);
  });

  it('el globo se abre con el foco del teclado y las flechas recorren las sesiones', () => {
    const { fixture, html } = montar(lucas());
    const botones = [...html.querySelectorAll<HTMLButtonElement>('.sesiones__punto')];
    expect(botones).toHaveLength(3);
    // Una sola parada de tabulación: la sesión más reciente.
    expect(botones.map((b) => b.getAttribute('tabindex'))).toEqual(['-1', '-1', '0']);
    expect(botones[2].getAttribute('aria-label')).toBe(
      '09/12 · sesión 3 · dolor 5 · refiere: igual que la sesión anterior',
    );

    botones[2].dispatchEvent(new FocusEvent('focus'));
    fixture.detectChanges();
    expect(html.querySelector('.sesiones__globo')?.textContent?.trim()).toBe(
      '09/12 · sesión 3 · dolor 5 · refiere: igual que la sesión anterior',
    );

    botones[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' }));
    fixture.detectChanges();
    expect(html.querySelector('.sesiones__globo')?.textContent?.trim()).toBe(
      '01/12 · sesión 1 · dolor 6',
    );
    expect(botones[0].getAttribute('tabindex')).toBe('0');

    botones[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(html.querySelector('.sesiones__globo')).toBeNull();
  });

  it('el globo también se abre con el puntero', () => {
    const { fixture, html } = montar(marta());
    const boton = html.querySelectorAll<HTMLButtonElement>('.sesiones__punto')[9];
    boton.dispatchEvent(new Event('pointerenter'));
    fixture.detectChanges();
    expect(html.querySelector('.sesiones__globo')?.textContent?.trim()).toBe(
      '26/11 · sesión 10 · dolor 5 · refiere: peor que la sesión anterior',
    );
    boton.dispatchEvent(new Event('pointerleave'));
    fixture.detectChanges();
    expect(html.querySelector('.sesiones__globo')).toBeNull();
  });

  it('es una imagen con resumen y una tabla equivalente para el lector de pantalla', () => {
    const { html } = montar(marta());
    const svg = html.querySelector('svg')!;
    expect(svg.getAttribute('role')).toBe('img');
    expect(svg.getAttribute('aria-label')).toBe(
      'Dolor y tratamientos en cada sesión, del 05/10 al 07/12: 13 sesiones, dolor de 7 a 3. ' +
        'Los datos están en la tabla que sigue.',
    );
    const filas = html.querySelectorAll('.visualmente-oculto table tbody tr');
    expect(filas).toHaveLength(13);
    expect(filas[6].textContent).toContain('Ejercicios terapéuticos, Magnetoterapia');
  });

  it('sin sesiones lo dice en vez de dibujar', () => {
    const { html } = montar({ ...lucas(), sesiones: [] });
    expect(html.textContent).toContain('Todavía no hay sesiones cerradas en el caso.');
    expect(html.querySelector('svg')).toBeNull();
  });

  it('si empezó con dolor bajo no dibuja la referencia de −2 puntos', () => {
    const base = lucas();
    const { html } = montar(base, { alEmpezar: 2 });
    expect(textos(html, '.sesiones__referencia-texto')).toEqual(['Al empezar: 2']);
    expect(html.querySelector('.sesiones__clave--referencia')).toBeNull();
  });

  it(
    'pasa axe con Marta',
    async () => {
      const { html } = montar(marta());
      await esperarSinViolaciones(html);
    },
    TIMEOUT_AXE,
  );
});
