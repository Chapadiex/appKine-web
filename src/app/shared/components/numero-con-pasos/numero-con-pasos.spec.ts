import { TestBed } from '@angular/core/testing';

import { ESPERA_DE_CONFIRMACION_MS, NumeroConPasos } from './numero-con-pasos';

async function montar(opciones: { valor?: number | null; max?: number; decimales?: number } = {}) {
  const fixture = TestBed.createComponent(NumeroConPasos);
  fixture.componentRef.setInput('idCampo', 'peso');
  fixture.componentRef.setInput('etiqueta', 'Peso');
  fixture.componentRef.setInput('decimales', opciones.decimales ?? 1);
  if (opciones.max !== undefined) {
    fixture.componentRef.setInput('max', opciones.max);
  }
  fixture.componentInstance.valor.set(opciones.valor ?? null);
  await fixture.whenStable();
  const raiz = fixture.nativeElement as HTMLElement;
  const campo = raiz.querySelector('input')!;
  const [menos, mas] = [...raiz.querySelectorAll<HTMLButtonElement>('button')];
  const escribir = (texto: string): void => {
    campo.value = texto;
    campo.dispatchEvent(new Event('input'));
  };
  return { fixture, campo, menos, mas, escribir };
}

describe('NumeroConPasos', () => {
  it('coma y punto valen lo mismo', async () => {
    const { fixture, escribir } = await montar();
    escribir('72,5');
    expect(fixture.componentInstance.valor()).toBe(72.5);
    escribir('72.5');
    expect(fixture.componentInstance.valor()).toBe(72.5);
  });

  it('texto que no es número no cambia el valor y marca el campo', async () => {
    const { fixture, campo, escribir } = await montar({ valor: 70 });
    escribir('70 kg');
    await fixture.whenStable();
    expect(fixture.componentInstance.valor()).toBe(70);
    expect(campo.getAttribute('aria-invalid')).toBe('true');
  });

  it('vacío es null', async () => {
    const { fixture, escribir } = await montar({ valor: 70 });
    escribir('');
    expect(fixture.componentInstance.valor()).toBeNull();
  });

  it('+ se apaga en el máximo', async () => {
    const { mas } = await montar({ valor: 400, max: 400 });
    expect(mas.disabled).toBe(true);
  });

  it('una ráfaga de + confirma una sola vez con el valor final', async () => {
    // Se monta antes de congelar el reloj: `whenStable` espera timers reales.
    const { fixture, mas } = await montar({ valor: 70, decimales: 0 });
    vi.useFakeTimers();
    try {
      const confirmados: (number | null)[] = [];
      fixture.componentInstance.confirmado.subscribe((v) => confirmados.push(v));
      mas.click();
      mas.click();
      mas.click();
      vi.advanceTimersByTime(ESPERA_DE_CONFIRMACION_MS - 1);
      expect(confirmados).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(confirmados).toEqual([73]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('si el padre limpia el valor, el campo deja de mostrar lo escrito', async () => {
    const { fixture, campo, escribir } = await montar();
    escribir('45');
    await fixture.whenStable();
    fixture.componentInstance.valor.set(null);
    await fixture.whenStable();
    expect(campo.value).toBe('');
  });

  it('más decimales de los admitidos o por encima del máximo es inválido y no se emite', async () => {
    const { fixture, campo, escribir } = await montar({ valor: 170, max: 250, decimales: 0 });
    escribir('175,5');
    await fixture.whenStable();
    expect(fixture.componentInstance.valor()).toBe(170);
    expect(campo.getAttribute('aria-invalid')).toBe('true');
    escribir('300');
    expect(fixture.componentInstance.valor()).toBe(170);
  });

  it('apoyar el dedo no cambia el valor; un scroll cancelado no se come el próximo paso', async () => {
    const { fixture, mas } = await montar({ valor: 70, decimales: 0 });
    mas.dispatchEvent(new PointerEvent('pointerdown', { button: 0 }));
    expect(fixture.componentInstance.valor()).toBe(70);
    mas.dispatchEvent(new PointerEvent('pointercancel'));
    mas.click();
    expect(fixture.componentInstance.valor()).toBe(71);
  });

  it('sin valor, + arranca donde se pidió (el año actual) y no en el mínimo', async () => {
    const { fixture, mas } = await montar({ decimales: 0 });
    fixture.componentRef.setInput('min', 1900);
    fixture.componentRef.setInput('desdeVacio', 2026);
    await fixture.whenStable();
    mas.click();
    expect(fixture.componentInstance.valor()).toBe(2026);
  });

  it('sin valor arranca en cero, o en el paso cuando es mayor a 1 (minutos de a 5)', async () => {
    const simple = await montar({ decimales: 0 });
    simple.mas.click();
    expect(simple.fixture.componentInstance.valor()).toBe(0);

    const deACinco = await montar({ decimales: 0 });
    deACinco.fixture.componentRef.setInput('paso', 5);
    deACinco.fixture.componentRef.setInput('min', 1);
    await deACinco.fixture.whenStable();
    deACinco.mas.click();
    deACinco.mas.click();
    // 5 y 10, no 1 y 6: los toques siguientes caen en múltiplos redondos.
    expect(deACinco.fixture.componentInstance.valor()).toBe(10);
  });

  it('un número por debajo del mínimo no se emite a medio escribir y se marca al salir', async () => {
    const { fixture, campo, escribir } = await montar({ valor: 170, decimales: 0 });
    fixture.componentRef.setInput('min', 100);
    await fixture.whenStable();
    const invalidos: boolean[] = [];
    fixture.componentInstance.invalido.subscribe((v) => invalidos.push(v));

    // «17» puede ser el comienzo de «175»: todavía no es un error.
    escribir('17');
    await fixture.whenStable();
    expect(fixture.componentInstance.valor()).toBe(170);
    expect(campo.getAttribute('aria-invalid')).toBeNull();

    campo.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(campo.getAttribute('aria-invalid')).toBe('true');
    expect(invalidos).toEqual([true]);
    // Sigue a la vista lo que se escribió, para poder corregirlo.
    expect(campo.value).toBe('17');
  });

  it('− se apaga en el mínimo y ningún paso se sale del rango', async () => {
    const { fixture, menos, mas } = await montar({ valor: 1, max: 3, decimales: 0 });
    fixture.componentRef.setInput('min', 0);
    await fixture.whenStable();

    menos.click();
    await fixture.whenStable();
    expect(fixture.componentInstance.valor()).toBe(0);
    expect(menos.disabled).toBe(true);

    fixture.componentRef.setInput('paso', 5);
    await fixture.whenStable();
    mas.click();
    expect(fixture.componentInstance.valor()).toBe(3);
  });

  it('mantener apretado repite el paso, frena en el tope y el click de soltar no suma otro', async () => {
    const { fixture, mas } = await montar({ valor: 5, max: 10, decimales: 0 });
    const valor = (): number | null => fixture.componentInstance.valor();
    vi.useFakeTimers();
    try {
      // El botón secundario del mouse no hace nada.
      mas.dispatchEvent(new PointerEvent('pointerdown', { button: 2 }));
      vi.advanceTimersByTime(2000);
      expect(valor()).toBe(5);

      mas.dispatchEvent(new PointerEvent('pointerdown', { button: 0 }));
      vi.advanceTimersByTime(450);
      expect(valor()).toBe(6);
      vi.advanceTimersByTime(120);
      expect(valor()).toBe(7);
      mas.dispatchEvent(new PointerEvent('pointerup'));
      // El click que el navegador manda al soltar: la repetición ya sumó, no cuenta de nuevo.
      mas.click();
      expect(valor()).toBe(7);
      mas.click();
      expect(valor()).toBe(8);

      mas.dispatchEvent(new PointerEvent('pointerdown', { button: 0 }));
      vi.advanceTimersByTime(5000);
      expect(valor()).toBe(10);
      mas.dispatchEvent(new PointerEvent('pointerleave'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('dentro de un formulario recibe el valor, avisa cambios y toque, y se deshabilita', async () => {
    const { fixture, campo, menos, mas, escribir } = await montar({ decimales: 1 });
    const componente = fixture.componentInstance;
    const cambios: (number | null)[] = [];
    let toques = 0;
    componente.registerOnChange((v) => cambios.push(v));
    componente.registerOnTouched(() => toques++);

    componente.writeValue(72.5);
    await fixture.whenStable();
    expect(campo.value).toBe('72,5');
    // Lo que escribe el formulario no es un cambio de la persona.
    expect(cambios).toEqual([]);

    escribir('73');
    campo.dispatchEvent(new Event('blur'));
    expect(cambios).toEqual([73]);
    expect(toques).toBe(1);

    componente.setDisabledState(true);
    await fixture.whenStable();
    expect([campo.disabled, menos.disabled, mas.disabled]).toEqual([true, true, true]);

    componente.writeValue(null);
    await fixture.whenStable();
    expect(campo.value).toBe('');
  });
});
