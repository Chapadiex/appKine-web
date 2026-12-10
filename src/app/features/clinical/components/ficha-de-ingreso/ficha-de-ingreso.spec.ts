import { TestBed } from '@angular/core/testing';

import { FichaDeIngresoRequest } from '../../../../api/generated/model/ficha-de-ingreso-request';
import { FichaDeIngresoResponse } from '../../../../api/generated/model/ficha-de-ingreso-response';
import { FichaDeIngreso, partesDelDictado, partirDetalle } from './ficha-de-ingreso';

const FICHA = { version: 2, pesoKg: 73.5, alturaCm: 175 } as FichaDeIngresoResponse;

describe('FichaDeIngreso', () => {
  it('dos cambios en el mismo instante salen uno detrás del otro, no juntos con la misma versión', async () => {
    const fixture = TestBed.createComponent(FichaDeIngreso);
    fixture.componentRef.setInput('ficha', FICHA);
    fixture.componentRef.setInput('guardando', false);
    await fixture.whenStable();
    const emitidos: FichaDeIngresoRequest[] = [];
    fixture.componentInstance.guardar.subscribe((ficha) => emitidos.push(ficha));
    const raiz = fixture.nativeElement as HTMLElement;

    // Salir de la altura y elegir la actividad antes de que la página avise que está guardando.
    const altura = raiz.querySelector<HTMLInputElement>('#ficha-altura')!;
    altura.value = '176';
    altura.dispatchEvent(new Event('input'));
    altura.dispatchEvent(new Event('blur'));
    raiz.querySelector<HTMLInputElement>('app-segmentado input[value="OCASIONAL"]')!.click();
    expect(emitidos.length).toBe(1);

    // La página guarda y devuelve la versión nueva: recién ahí sale lo que quedó en cola.
    fixture.componentRef.setInput('guardando', true);
    await fixture.whenStable();
    fixture.componentRef.setInput('ficha', { ...FICHA, version: 3, alturaCm: 176 });
    fixture.componentRef.setInput('guardando', false);
    await fixture.whenStable();

    expect(emitidos.length).toBe(2);
    expect(emitidos[1].version).toBe(3);
    expect(emitidos[1].actividad).toBe('OCASIONAL');
  });

  it('lo dictado se marca en su turno y el IMC cuenta hasta su valor', async () => {
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const fixture = TestBed.createComponent(FichaDeIngreso);
    fixture.componentRef.setInput('ficha', FICHA);
    await fixture.whenStable();
    const raiz = fixture.nativeElement as HTMLElement;
    const imc = () => raiz.querySelector('.ficha__imc-valor')?.textContent?.trim();
    expect(imc()).toBe('24,0');

    vi.useFakeTimers({
      toFake: [
        'setTimeout',
        'clearTimeout',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'performance',
      ],
    });
    fixture.componentRef.setInput('resaltados', ['ocupacion', 'peso', 'altura']);
    fixture.detectChanges();

    const campos = Array.from(raiz.querySelectorAll<HTMLElement>('.recien-dictado'));
    expect(campos.map((c) => c.style.getPropertyValue('--orden'))).toEqual(['0', '1', '2']);
    expect(imc()).toBe('0,0');

    // Reloj falso con requestAnimationFrame y performance: con tiempo real, la cuenta del IMC
    // dependía de cuántos cuadros alcanzaba a dibujar jsdom bajo la carga del CI y no llegaba.
    vi.advanceTimersByTime(1600);
    fixture.detectChanges();
    expect(imc()).toBe('24,0');

    // Sin dictado, nada queda marcado.
    fixture.componentRef.setInput('resaltados', []);
    fixture.detectChanges();
    expect(raiz.querySelectorAll('.recien-dictado')).toHaveLength(0);
  });

  it('«¿Qué hace?» se guarda solo al dejar de escribir, sin salir del campo', async () => {
    vi.useFakeTimers();
    try {
      const fixture = TestBed.createComponent(FichaDeIngreso);
      fixture.componentRef.setInput('ficha', FICHA);
      fixture.componentRef.setInput('guardando', false);
      fixture.detectChanges();
      const emitidos: FichaDeIngresoRequest[] = [];
      fixture.componentInstance.guardar.subscribe((ficha) => emitidos.push(ficha));
      const campo = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
        '#ficha-detalle',
      )!;

      campo.value = 'Natación';
      campo.dispatchEvent(new Event('input'));
      vi.advanceTimersByTime(900);
      expect(emitidos).toHaveLength(0);
      campo.value = 'Natación y yoga';
      campo.dispatchEvent(new Event('input'));
      vi.advanceTimersByTime(1000);

      expect(emitidos).toHaveLength(1);
      expect(emitidos[0].detalle).toBe('Natación y yoga');
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['Juega al tenis 2 veces por semana', 'Juega al tenis', 2],
    ['Juega al tenis 2 veces por semana, camina', 'Juega al tenis, camina', 2],
    ['Fútbol · 3 veces por semana', 'Fútbol', 3],
    ['Natación', 'Natación', null],
    ['sale a caminar 3 veces por semana', 'Sale a caminar', 3],
    ['sale a caminar tres veces por semana', 'Sale a caminar', 3],
    ['Juega al fútbol dos veces a la semana', 'Juega al fútbol', 2],
    ['Hace yoga una vez por semana', 'Yoga', 1],
    ['Nada cinco veces x semana', 'Nada', 5],
    ['Entrena dos o tres veces por semana', 'Entrena', 2],
    ['Toma clases de tres horas', 'Toma clases de tres horas', null],
  ])('partirDetalle(«%s») → «%s» y %s', (detalle, queHace, veces) => {
    expect(partirDetalle(detalle)).toEqual({ queHace, veces });
  });
  it('partesDelDictado: con las veces de la IA, el texto es qué hace y no pasa por el patrón', () => {
    expect(partesDelDictado({ detalle: 'sale a caminar', vecesPorSemana: 3 })).toEqual({
      queHace: 'Sale a caminar',
      veces: 3,
    });
    // El patrón leería «dos veces por semana» de adentro: con las veces aparte, el texto queda entero.
    expect(
      partesDelDictado({ detalle: 'Corre dos veces por semana con amigos', vecesPorSemana: 4 }),
    ).toEqual({ queHace: 'Corre dos veces por semana con amigos', veces: 4 });
  });

  it('partesDelDictado: sin veces aparte (reglas o IA sin frecuencia) se parte con el patrón', () => {
    expect(partesDelDictado({ detalle: 'sale a caminar tres veces por semana' })).toEqual({
      queHace: 'Sale a caminar',
      veces: 3,
    });
    expect(partesDelDictado({ detalle: 'Natación' })).toEqual({ queHace: 'Natación', veces: null });
  });

  it('el dictado con las veces de la IA llena «¿Qué hace?» y «Veces por semana»', async () => {
    const fixture = TestBed.createComponent(FichaDeIngreso);
    fixture.componentRef.setInput('ficha', FICHA);
    fixture.componentRef.setInput('guardando', false);
    await fixture.whenStable();
    const emitidos: FichaDeIngresoRequest[] = [];
    fixture.componentInstance.guardar.subscribe((ficha) => emitidos.push(ficha));

    fixture.componentInstance.aplicarDictado({ detalle: 'sale a caminar', vecesPorSemana: 3 });
    fixture.detectChanges();

    expect(emitidos.at(-1)?.detalle).toBe('Sale a caminar · 3 veces por semana');
  });

  it('lo por confirmar lleva una marca junto al rótulo y el valor no se carga', async () => {
    const fixture = TestBed.createComponent(FichaDeIngreso);
    fixture.componentRef.setInput('ficha', FICHA);
    fixture.componentRef.setInput('conOtraCondicion', true);
    await fixture.whenStable();
    const raiz = fixture.nativeElement as HTMLElement;
    expect(raiz.querySelectorAll('.ficha__marca')).toHaveLength(0);

    fixture.componentRef.setInput(
      'porConfirmar',
      new Set(['actividad', 'peso', 'cond:HIPERTENSION', 'tip:artrosis']),
    );
    fixture.detectChanges();

    const marcadas = Array.from(raiz.querySelectorAll('.ficha__marca')).map((m) =>
      m.parentElement?.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(marcadas).toEqual([
      'Peso (kg) Por confirmar',
      'Actividad físicaPor confirmar',
      'Hipertensión Por confirmar',
      'Artrosis Por confirmar',
    ]);
    // El campo sigue como estaba: la marca no escribe nada.
    expect(raiz.querySelector<HTMLInputElement>('app-segmentado input:checked')).toBeNull();
    const hipertension = Array.from(raiz.querySelectorAll('.ficha__tilde')).find((t) =>
      t.textContent?.includes('Hipertensión'),
    );
    expect(hipertension?.querySelector<HTMLInputElement>('input')?.checked).toBe(false);
  });
});
