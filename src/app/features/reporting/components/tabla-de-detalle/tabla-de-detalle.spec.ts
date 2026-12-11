import { ComponentFixture, TestBed } from '@angular/core/testing';

import { TablaDeDetalle } from './tabla-de-detalle';

/**
 * Tabla de detalle de una seccion del reporte (UX-14): ordena por cualquier columna -los importes
 * como numero- y pagina de a 10 con el pie estandar.
 */
describe('TablaDeDetalle', () => {
  async function montar(
    filas: readonly (readonly string[])[],
    columnas: readonly string[] = ['Servicio', 'Cobrado'],
  ) {
    await TestBed.configureTestingModule({ imports: [TablaDeDetalle] }).compileComponents();
    const fixture = TestBed.createComponent(TablaDeDetalle);
    fixture.componentRef.setInput('columnas', columnas);
    fixture.componentRef.setInput('filas', filas);
    fixture.componentRef.setInput('etiqueta', 'Detalle de Cobros');
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  }

  function primeraColumna(fixture: ComponentFixture<TablaDeDetalle>): string[] {
    return [...(fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr')].map(
      (fila) => fila.querySelector('td')?.textContent?.trim() ?? '',
    );
  }

  function ordenarPor(fixture: ComponentFixture<TablaDeDetalle>, columna: string): void {
    const botones = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
      'th button',
    );
    [...botones].find((b) => b.textContent?.includes(columna))?.click();
    fixture.detectChanges();
  }

  it('una columna de plata se lee entera en pesos, los ceros incluidos, y se alinea', async () => {
    const fixture = await montar(
      [
        ['Kinesiología', '1250000.00', '0', '40'],
        ['Pilates', '0', '0', '0'],
      ],
      ['Servicio', 'Total', 'Otro medio', 'Créditos vendidos'],
    );
    const filas = [...(fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr')].map(
      (fila) => [...fila.querySelectorAll('td')].map((td) => td.textContent?.trim()),
    );
    expect(filas).toEqual([
      ['Kinesiología', '1.250.000,00', '0,00', '40'],
      ['Pilates', '0,00', '0,00', '0'],
    ]);
    const alineadas = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr:first-child td'),
    ].map((td) => td.classList.contains('importe'));
    expect(alineadas).toEqual([false, true, true, false]);
  });

  it('oculta la columna que es "-", "—" o vacía en todas las filas y escribe el porcentaje', async () => {
    await TestBed.configureTestingModule({ imports: [TablaDeDetalle] }).compileComponents();
    const fixture = TestBed.createComponent(TablaDeDetalle);
    fixture.componentRef.setInput('columnas', ['Clase', 'Espacio', 'Notas', 'Ocupacion %']);
    fixture.componentRef.setInput('encabezados', ['Clase', 'Espacio', 'Notas', 'Ocupación']);
    fixture.componentRef.setInput('filas', [
      ['Pilates', '-', '', '75.00'],
      ['Yoga', '—', '-', '50.00'],
    ]);
    fixture.componentRef.setInput('etiqueta', 'Detalle de Clases');
    fixture.detectChanges();
    await fixture.whenStable();
    const html = fixture.nativeElement as HTMLElement;
    const encabezados = [...html.querySelectorAll('th')].map((th) => th.textContent?.trim());
    expect(encabezados).toEqual(['Clase', 'Ocupación']);
    const primera = [...html.querySelectorAll('tbody tr:first-child td')].map((td) =>
      td.textContent?.trim(),
    );
    expect(primera).toEqual(['Pilates', '75 %']);
  });

  it('una columna con algún valor se muestra aunque las demás filas digan "-"', async () => {
    await TestBed.configureTestingModule({ imports: [TablaDeDetalle] }).compileComponents();
    const fixture = TestBed.createComponent(TablaDeDetalle);
    fixture.componentRef.setInput('columnas', ['Clase', 'Espacio']);
    fixture.componentRef.setInput('filas', [
      ['Pilates', '-'],
      ['Yoga', 'Sala 1'],
    ]);
    fixture.componentRef.setInput('etiqueta', 'Detalle de Clases');
    fixture.detectChanges();
    await fixture.whenStable();
    const html = fixture.nativeElement as HTMLElement;
    expect(html.querySelectorAll('th')).toHaveLength(2);
  });

  it('ordena un importe como número y no como texto', async () => {
    const fixture = await montar([
      ['Pilates', '900.00'],
      ['Kinesiología', '10000.00'],
      ['Yoga', '50.00'],
    ]);

    ordenarPor(fixture, 'Cobrado');
    expect(primeraColumna(fixture)).toEqual(['Yoga', 'Pilates', 'Kinesiología']);
    const th = (fixture.nativeElement as HTMLElement).querySelectorAll('th')[1];
    expect(th.getAttribute('aria-sort')).toBe('ascending');

    ordenarPor(fixture, 'Cobrado');
    expect(primeraColumna(fixture)).toEqual(['Kinesiología', 'Pilates', 'Yoga']);
  });

  it('pagina de a 10 con el pie estándar', async () => {
    const filas = Array.from({ length: 23 }, (_, i) => [`Servicio ${i + 1}`, `${i + 1}.00`]);
    const fixture = await montar(filas);
    const raiz = fixture.nativeElement as HTMLElement;

    expect(raiz.querySelectorAll('tbody tr')).toHaveLength(10);
    expect(raiz.querySelector('.paginacion-pie__resumen')?.textContent).toContain(
      'Mostrando 1–10 de 23',
    );
    expect(raiz.querySelector('nav')?.getAttribute('aria-label')).toBe(
      'Páginas de Detalle de Cobros',
    );
    expect(raiz.querySelector('[role="region"]')?.getAttribute('aria-label')).toBe(
      'Detalle de Cobros',
    );
    // El importe se ve con separadores de es-AR y alineado a la derecha.
    expect(raiz.querySelector('td.importe')).not.toBeNull();
  });
});
