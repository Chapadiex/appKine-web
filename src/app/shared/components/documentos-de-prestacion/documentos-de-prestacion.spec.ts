import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { provideApi } from '../../../api/generated/provide-api';
import { errorInterceptor } from '../../../core/interceptors/error.interceptor';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../core/testing/axe';
import { DocumentosDePrestacion } from './documentos-de-prestacion';

const LISTA = '/api/v1/personas/7/documentos-de-prestacion';
const ORDEN = {
  id: 31,
  tipo: 'ORDEN',
  nombreArchivo: 'orden.pdf',
  contentType: 'application/pdf',
  turnoId: 304,
  version: 2,
};

describe('DocumentosDePrestacion', () => {
  let fixture: ComponentFixture<DocumentosDePrestacion>;
  let httpMock: HttpTestingController;

  const raiz = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const boton = (texto: string): HTMLButtonElement =>
    Array.from(raiz().querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      (b.textContent ?? '').trim().startsWith(texto),
    )!;

  async function montar(
    entradas: Record<string, unknown>,
    documentos: readonly unknown[],
  ): Promise<void> {
    fixture = TestBed.createComponent(DocumentosDePrestacion);
    fixture.componentRef.setInput('personaId', 7);
    for (const [clave, valor] of Object.entries(entradas)) {
      fixture.componentRef.setInput(clave, valor);
    }
    await fixture.whenStable();
    httpMock.expectOne((r) => r.method === 'GET' && r.url === LISTA).flush(documentos);
    await fixture.whenStable();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DocumentosDePrestacion],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideApi(''),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it(
    'con cobertura y sin documentos avisa, sin bloquear, y ofrece adjuntar',
    async () => {
      await montar({ turnoId: 304, conCobertura: true, puedeEditar: true }, []);

      expect(raiz().textContent).toContain(
        'Esta prestación no tiene el documento de la obra social. Podés atender y presentar igual.',
      );
      expect(raiz().querySelector<HTMLSelectElement>('select')?.value).toBe('ORDEN');
      expect(boton('Adjuntar').disabled).toBe(true);
      await esperarSinViolaciones(raiz());
    },
    TIMEOUT_AXE,
  );

  it('sin cobertura no avisa, y quien no edita solo puede abrir', async () => {
    await montar({ sesionId: 88 }, [ORDEN]);

    expect(raiz().textContent).not.toContain('no tiene el documento');
    expect(raiz().textContent).toContain('Orden médica');
    expect(raiz().textContent).toContain('orden.pdf');
    expect(boton('Abrir')).toBeTruthy();
    expect(boton('Quitar')).toBeUndefined();
    expect(raiz().querySelector('form')).toBeNull();
  });

  it('adjunta en un paso con el tipo, el archivo y el turno, y vuelve a listar', async () => {
    await montar({ turnoId: 304, sesionId: 88, puedeEditar: true }, []);

    const selector = raiz().querySelector<HTMLInputElement>('input[type="file"]')!;
    const archivo = new File(['%PDF'], 'bono.pdf', { type: 'application/pdf' });
    Object.defineProperty(selector, 'files', { value: [archivo], configurable: true });
    selector.dispatchEvent(new Event('change'));
    const tipo = raiz().querySelector<HTMLSelectElement>('select')!;
    tipo.value = 'BONO';
    tipo.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    boton('Adjuntar').click();

    const alta = httpMock.expectOne((r) => r.method === 'POST' && r.url === LISTA);
    const cuerpo = alta.request.body as FormData;
    expect(alta.request.params.get('tipo')).toBe('BONO');
    expect(alta.request.params.get('turnoId')).toBe('304');
    expect(alta.request.params.get('sesionId')).toBe('88');
    expect((cuerpo.get('archivo') as File).name).toBe('bono.pdf');
    alta.flush({ ...ORDEN, id: 32, tipo: 'BONO', nombreArchivo: 'bono.pdf' });
    await fixture.whenStable();

    const relectura = httpMock.expectOne((r) => r.method === 'GET' && r.url === LISTA);
    expect(relectura.request.params.get('turnoId')).toBe('304');
    relectura.flush([{ ...ORDEN, id: 32, tipo: 'BONO', nombreArchivo: 'bono.pdf' }]);
    await fixture.whenStable();
    expect(raiz().textContent).toContain('Bono');
  });

  it('un archivo demasiado grande se explica con palabras simples', async () => {
    await montar({ turnoId: 304, puedeEditar: true }, []);

    const selector = raiz().querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(selector, 'files', {
      value: [new File(['x'], 'foto.jpg', { type: 'image/jpeg' })],
      configurable: true,
    });
    selector.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    boton('Adjuntar').click();
    httpMock
      .expectOne((r) => r.method === 'POST' && r.url === LISTA)
      .flush(
        {
          type: 'https://akine.app/problems/archivo-no-aceptado',
          status: 400,
          motivo: 'DEMASIADO_GRANDE',
        },
        { status: 400, statusText: 'Bad Request' },
      );
    await fixture.whenStable();

    expect(raiz().textContent).toContain('pesa más de lo que se admite');
  });

  it('quitar pide un motivo y manda la versión', async () => {
    await montar({ turnoId: 304, puedeEditar: true }, [ORDEN]);

    boton('Quitar').click();
    await fixture.whenStable();
    const motivo = raiz().querySelector<HTMLInputElement>('input[type="text"]')!;
    motivo.value = 'Era de otro paciente';
    motivo.dispatchEvent(new Event('input'));
    boton('Quitar el documento').click();
    await fixture.whenStable();

    const baja = httpMock.expectOne({ method: 'DELETE', url: `${LISTA}/31` });
    expect(baja.request.body).toEqual({ motivo: 'Era de otro paciente', expectedVersion: 2 });
    baja.flush({ ...ORDEN, version: 3 });
    await fixture.whenStable();
    httpMock.expectOne((r) => r.method === 'GET' && r.url === LISTA).flush([]);
    await fixture.whenStable();

    expect(raiz().textContent).toContain('Todavía no hay ningún documento adjunto.');
  });
});
