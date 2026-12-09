import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { provideApi } from '../../../api/generated/provide-api';
import { PersonaResponse } from '../../../api/generated/model/persona-response';
import { errorInterceptor } from '../../../core/interceptors/error.interceptor';
import { AltaDePaciente } from './alta-de-paciente';

const PERSONAS = '/api/v1/personas';
const ANA: PersonaResponse = { id: 12, nombre: 'Ana', apellido: 'Perez', esPaciente: true };

/**
 * El alta compartida por el padrón y la reserva de un turno. Lo que decide: con obra social se
 * crea la persona, se activa y se le agrega la cobertura; un posible duplicado se confirma a mano.
 */
describe('AltaDePaciente', () => {
  let httpMock: HttpTestingController;
  let creadas: PersonaResponse[];
  let existentes: PersonaResponse[];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AltaDePaciente],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
    creadas = [];
    existentes = [];
  });

  afterEach(() => httpMock.verify());

  it('con obra social: crea la persona, la activa y le agrega la cobertura principal', async () => {
    const fixture = await montar([{ id: 5, nombre: 'OSDE' }]);
    completar(fixture, '#alta-persona-apellido', 'Perez');
    completar(fixture, '#alta-persona-nombre', 'Ana');

    elegir(fixture, '#alta-persona-financiador', '5');
    httpMock
      .expectOne((r) => r.url === '/api/v1/financiadores/5/planes')
      .flush([{ id: 9, nombre: '210' }]);
    await asentar(fixture);
    // Un solo plan: viene elegido.
    expect(valor(fixture, '#alta-persona-plan')).toBe('9');
    completar(fixture, '#alta-persona-afiliado', ' 123 ');

    enviar(fixture);
    httpMock
      .expectOne((r) => r.url === PERSONAS && r.method === 'POST')
      .flush({ ...ANA, esPaciente: false });
    const activacion = httpMock.expectOne(`${PERSONAS}/12/perfil-paciente`);
    expect(activacion.request.body).toEqual({ motivo: 'Alta con obra social o prepaga' });
    activacion.flush(ANA);
    const cobertura = httpMock.expectOne(`${PERSONAS}/12/coberturas`);
    expect(cobertura.request.body).toEqual(
      expect.objectContaining({ planId: 9, numeroAfiliado: '123', principal: true }),
    );
    cobertura.flush({ id: 1 });
    expect(creadas).toEqual([ANA]);
  });

  it('sin plan elegido o con fechas invertidas no manda nada', async () => {
    const fixture = await montar([{ id: 5, nombre: 'OSDE' }]);
    completar(fixture, '#alta-persona-apellido', 'Perez');
    completar(fixture, '#alta-persona-nombre', 'Ana');
    elegir(fixture, '#alta-persona-financiador', '5');
    httpMock.expectOne((r) => r.url === '/api/v1/financiadores/5/planes').flush([]);
    await asentar(fixture);

    enviar(fixture);
    await asentar(fixture);
    expect(raiz(fixture).textContent).toContain('Elegí el plan.');

    completar(fixture, '#alta-persona-desde', '2026-12-10');
    completar(fixture, '#alta-persona-hasta', '2026-12-01');
    await asentar(fixture);
    expect(raiz(fixture).textContent).toContain('No puede ser anterior');
    httpMock.expectNone((r) => r.url === PERSONAS && r.method === 'POST');
  });

  it('posible duplicado: muestra las fichas y "darla de alta igual" lo declara', async () => {
    const fixture = await montar([]);
    fixture.componentRef.setInput('elegirExistente', true);
    completar(fixture, '#alta-persona-apellido', 'Perez');
    completar(fixture, '#alta-persona-nombre', 'Ana');
    enviar(fixture);

    httpMock
      .expectOne((r) => r.url === PERSONAS && r.method === 'POST')
      .flush(
        {
          type: 'https://akine.app/problems/persona-posible-duplicado',
          status: 409,
          candidatos: [77],
        },
        { status: 409, statusText: 'Conflict' },
      );
    httpMock.expectOne(`${PERSONAS}/77`).flush({ ...ANA, id: 77 });
    await asentar(fixture);
    expect(raiz(fixture).textContent).toContain('Ya hay personas parecidas registradas');

    boton(fixture, 'Usar esta persona')?.click();
    expect(existentes).toEqual([{ ...ANA, id: 77 }]);

    boton(fixture, 'Es otra persona: darla de alta igual')?.click();
    const reintento = httpMock.expectOne((r) => r.url === PERSONAS && r.method === 'POST');
    expect(reintento.request.body.confirmaPosibleDuplicado).toBe(true);
    reintento.flush({ status: 400, detail: 'Algo salió mal' }, { status: 400, statusText: 'B' });
    await asentar(fixture);
    expect(raiz(fixture).textContent).toContain('Algo salió mal');
  });

  it('"Volver a revisar los datos" cierra el aviso de duplicados', async () => {
    const fixture = await montar([]);
    completar(fixture, '#alta-persona-apellido', 'Perez');
    completar(fixture, '#alta-persona-nombre', 'Ana');
    enviar(fixture);
    httpMock
      .expectOne((r) => r.url === PERSONAS && r.method === 'POST')
      .flush(
        { type: 'https://akine.app/problems/persona-posible-duplicado', status: 409 },
        { status: 409, statusText: 'Conflict' },
      );
    await asentar(fixture);

    boton(fixture, 'Volver a revisar los datos')?.click();
    await asentar(fixture);
    expect(raiz(fixture).textContent).not.toContain('Ya hay personas parecidas');
  });

  // -------------------------------------------------------------------------------------

  async function montar(
    financiadores: readonly { id: number; nombre: string }[],
  ): Promise<ComponentFixture<AltaDePaciente>> {
    const fixture = TestBed.createComponent(AltaDePaciente);
    fixture.componentInstance.creada.subscribe((p) => creadas.push(p));
    fixture.componentInstance.existente.subscribe((p) => existentes.push(p));
    fixture.detectChanges();
    httpMock.expectOne((r) => r.url === '/api/v1/financiadores').flush(financiadores);
    await asentar(fixture);
    return fixture;
  }

  function raiz(fixture: ComponentFixture<AltaDePaciente>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function valor(fixture: ComponentFixture<AltaDePaciente>, selector: string): string {
    return (raiz(fixture).querySelector(selector) as HTMLInputElement).value;
  }

  function completar(fixture: ComponentFixture<AltaDePaciente>, selector: string, texto: string) {
    const campo = raiz(fixture).querySelector(selector) as HTMLInputElement;
    campo.value = texto;
    campo.dispatchEvent(new Event('input'));
  }

  function elegir(fixture: ComponentFixture<AltaDePaciente>, selector: string, opcion: string) {
    const campo = raiz(fixture).querySelector(selector) as HTMLSelectElement;
    campo.value = opcion;
    campo.dispatchEvent(new Event('change'));
  }

  function boton(fixture: ComponentFixture<AltaDePaciente>, texto: string) {
    return Array.from(raiz(fixture).querySelectorAll('button')).find(
      (b) => (b.textContent ?? '').trim() === texto,
    );
  }

  function enviar(fixture: ComponentFixture<AltaDePaciente>): void {
    (raiz(fixture).querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
  }

  async function asentar(fixture: ComponentFixture<AltaDePaciente>): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }
});
