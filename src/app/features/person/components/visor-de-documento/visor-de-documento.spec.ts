import { HttpResponse } from '@angular/common/http';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdjuntosApi } from '../../services/adjuntos-api';
import { VisorDeDocumento } from './visor-de-documento';

@Component({
  imports: [VisorDeDocumento],
  template: `
    <app-visor-de-documento
      [personaId]="7"
      [adjuntoId]="adjuntoId()"
      titulo="Orden 12"
      nombre="orden.png"
      (cerrar)="cerrado = true"
    />
  `,
})
class Anfitrion {
  readonly adjuntoId = signal(1);
  cerrado = false;
}

/**
 * El visor baja el documento con la descarga autorizada y lo muestra según su tipo; suelta la
 * URL del navegador al cambiar de documento y al cerrarse.
 */
describe('VisorDeDocumento', () => {
  let respuestas: Subject<HttpResponse<Blob>>;
  const descargar = vi.fn();
  const crear = vi.fn(() => 'blob:prueba');
  const revocar = vi.fn();

  beforeEach(() => {
    respuestas = new Subject();
    descargar.mockReset().mockImplementation(() => respuestas);
    crear.mockClear();
    revocar.mockClear();
    Object.assign(URL, { createObjectURL: crear, revokeObjectURL: revocar });
    TestBed.configureTestingModule({
      providers: [{ provide: AdjuntosApi, useValue: { descargar } }],
    });
  });

  afterEach(() => TestBed.resetTestingModule());

  async function montar() {
    const fixture = TestBed.createComponent(Anfitrion);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  }

  function contenido(fixture: { nativeElement: unknown }): HTMLElement {
    return document.body.contains(fixture.nativeElement as Node)
      ? (fixture.nativeElement as HTMLElement)
      : document.body;
  }

  it('muestra una foto como imagen, con Descargar', async () => {
    const fixture = await montar();
    expect(descargar).toHaveBeenCalledWith(7, 1);
    expect(document.body.textContent).toContain('Abriendo el documento');

    respuestas.next(new HttpResponse({ body: new Blob(['x'], { type: 'image/png' }) }));
    fixture.detectChanges();
    await fixture.whenStable();

    const raiz = contenido(fixture);
    expect(raiz.querySelector('img')?.getAttribute('src')).toBe('blob:prueba');
    expect(raiz.querySelector('a[download]')?.getAttribute('download')).toBe('orden.png');
  });

  it('un PDF va en un marco y otro tipo sólo se descarga', async () => {
    const fixture = await montar();
    respuestas.next(new HttpResponse({ body: new Blob(['x'], { type: 'application/pdf' }) }));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(contenido(fixture).querySelector('iframe')).not.toBeNull();

    fixture.componentInstance.adjuntoId.set(2);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(revocar).toHaveBeenCalledWith('blob:prueba');
    respuestas.next(new HttpResponse({ body: new Blob(['x'], { type: 'text/plain' }) }));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.body.textContent).toContain('no se puede mostrar acá');
  });

  it('un error de la descarga se avisa, y Cerrar emite', async () => {
    const fixture = await montar();
    respuestas.error(new Error('500'));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.body.textContent).toContain('No pudimos abrir el documento');

    const cerrar = [...contenido(fixture).querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Cerrar',
    );
    cerrar?.click();
    expect(fixture.componentInstance.cerrado).toBe(true);
  });

  it('suelta la URL al destruirse', async () => {
    const fixture = await montar();
    respuestas.next(new HttpResponse({ body: new Blob(['x'], { type: 'image/png' }) }));
    fixture.detectChanges();
    fixture.destroy();
    expect(revocar).toHaveBeenCalledWith('blob:prueba');
  });
});
