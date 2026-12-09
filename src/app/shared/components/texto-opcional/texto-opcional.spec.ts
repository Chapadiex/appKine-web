import { TestBed } from '@angular/core/testing';

import { DictadoStore } from '../../dictado/dictado.store';
import { TextoOpcional } from './texto-opcional';

async function montar() {
  const fixture = TestBed.createComponent(TextoOpcional);
  fixture.componentRef.setInput('idCampo', 'nota');
  fixture.componentRef.setInput('etiqueta', 'Nota');
  await fixture.whenStable();
  return fixture;
}

describe('TextoOpcional', () => {
  it('el rótulo dice opcional y el campo no es obligatorio', async () => {
    const fixture = await montar();
    const raiz = fixture.nativeElement as HTMLElement;
    expect(raiz.querySelector('label')?.textContent).toContain('(opcional)');
    expect(raiz.querySelector('input')?.required).toBe(false);
  });

  it('al salir del campo confirma lo escrito', async () => {
    const fixture = await montar();
    const confirmados: string[] = [];
    fixture.componentInstance.confirmado.subscribe((v) => confirmados.push(v));
    const campo = (fixture.nativeElement as HTMLElement).querySelector('input')!;
    campo.value = 'dolor al subir escaleras';
    campo.dispatchEvent(new Event('input'));
    campo.dispatchEvent(new Event('blur'));
    expect(confirmados).toEqual(['dolor al subir escaleras']);
  });

  it('Enter deja el campo y confirma lo escrito', async () => {
    const fixture = await montar();
    const confirmados: string[] = [];
    fixture.componentInstance.confirmado.subscribe((v) => confirmados.push(v));
    const raiz = fixture.nativeElement as HTMLElement;
    document.body.appendChild(raiz);
    const campo = raiz.querySelector('input')!;
    campo.focus();
    campo.value = 'natación';
    campo.dispatchEvent(new Event('input'));
    campo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(document.activeElement).not.toBe(campo);
    expect(confirmados).toEqual(['natación']);
    raiz.remove();
  });

  it('lleva micrófono salvo que la pantalla lo apague', async () => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: DictadoStore,
          useValue: {
            disponible: () => true,
            grabando: () => false,
            cancelar: () => undefined,
          } as unknown as DictadoStore,
        },
      ],
    });
    const fixture = await montar();
    const raiz = fixture.nativeElement as HTMLElement;
    expect(raiz.querySelector('.dictado app-boton-de-dictado')).not.toBeNull();

    fixture.componentRef.setInput('conMicrofono', false);
    await fixture.whenStable();
    expect(raiz.querySelector('app-boton-de-dictado')).toBeNull();
    expect(raiz.querySelector('.dictado')).toBeNull();
  });
});
