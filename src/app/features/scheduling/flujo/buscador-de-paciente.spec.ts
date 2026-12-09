import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { provideApi } from '../../../api/generated/provide-api';
import {
  PersonaResponse,
  PersonaResponseTipoDocumentoEnum,
} from '../../../api/generated/model/persona-response';
import { errorInterceptor } from '../../../core/interceptors/error.interceptor';
import { PERMISO_PACIENTE_MANAGE } from '../../../core/models/permisos';
import { PermissionsStore } from '../../../core/services/permissions.store';
import { TenantContextStore } from '../../../core/services/tenant-context.store';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../core/testing/axe';
import { RUTA_PERMISOS_EFECTIVOS } from '../../../core/testing/rutas-api';
import { BuscadorDePaciente } from './buscador-de-paciente';

const PERSONAS = '/api/v1/personas';
const perfil = (id: number) => `${PERSONAS}/${id}/perfil-paciente`;

const ANA: PersonaResponse = {
  id: 12,
  nombre: 'Ana',
  apellido: 'Perez',
  tipoDocumento: PersonaResponseTipoDocumentoEnum.DNI,
  numeroDocumento: '30111222',
  telefono: '3514000000',
  esPaciente: true,
};

/** La búsqueda espera 300 ms de teclado antes de salir: lo que se prueba es esa espera real. */
const esperarBusqueda = (): Promise<void> => new Promise((listo) => setTimeout(listo, 350));

/**
 * Buscar a quién se le da el turno y darlo de alta sin salir del flujo. Lo que decide: una respuesta
 * vieja no pisa a la nueva, y el alta es la misma del padrón (`app-alta-de-paciente`).
 */
describe('BuscadorDePaciente', () => {
  let httpMock: HttpTestingController;
  let elegidas: PersonaResponse[];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BuscadorDePaciente],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
    elegidas = [];
  });

  afterEach(() => httpMock.verify());

  it(
    'busca por teclazo, la respuesta vieja no pisa a la nueva y al elegir avisa',
    async () => {
      const fixture = await montar();

      escribir(fixture, 'Per');
      await esperarBusqueda();
      const vieja = buscando('Per');

      escribir(fixture, 'Perez');
      await esperarBusqueda();
      expect(vieja.cancelled).toBe(true);
      const nueva = buscando('Perez');
      expect(nueva.request.params.get('perfil')).toBe('TODOS');
      nueva.flush({ content: [ANA] });
      await asentar(fixture);

      const candidato = raiz(fixture).querySelector<HTMLButtonElement>('.candidato');
      expect(candidato?.textContent).toContain('Perez, Ana');
      expect(candidato?.textContent).toContain('DNI 30111222');
      expect(candidato?.textContent).toContain('3514000000');
      await esperarSinViolaciones(raiz(fixture));

      candidato?.click();
      expect(elegidas).toEqual([ANA]);
    },
    TIMEOUT_AXE,
  );

  it('es un combo: flechas y Enter eligen, Escape cierra y avisa cuando hay más resultados', async () => {
    const fixture = await montar();
    escribir(fixture, 'Pe');
    await esperarBusqueda();
    buscando('Pe').flush({
      content: [ANA, { ...ANA, id: 99, nombre: 'Berta' }],
      totalElements: 40,
    });
    await asentar(fixture);

    const campo = raiz(fixture).querySelector('#flujo-paciente') as HTMLInputElement;
    expect(campo.getAttribute('aria-expanded')).toBe('true');
    expect(raiz(fixture).textContent).toContain('Se muestran 2 de 40');

    const tecla = (key: string) => campo.dispatchEvent(new KeyboardEvent('keydown', { key }));
    tecla('ArrowDown');
    tecla('ArrowDown');
    await asentar(fixture);
    expect(campo.getAttribute('aria-activedescendant')).toBe('flujo-paciente-opcion-1');

    tecla('Escape');
    await asentar(fixture);
    expect(campo.getAttribute('aria-expanded')).toBe('false');

    tecla('ArrowDown');
    tecla('Enter');
    expect(elegidas.map((p) => p.id)).toEqual([ANA.id]);
  });

  it('borrar el texto limpia la lista sin ir al servidor', async () => {
    const fixture = await montar();
    escribir(fixture, 'Perez');
    await esperarBusqueda();
    buscando('Perez').flush({ content: [ANA] });
    await asentar(fixture);

    escribir(fixture, '');
    await esperarBusqueda();
    httpMock.expectNone((r) => r.url === PERSONAS);
    await asentar(fixture);

    expect(raiz(fixture).querySelector('.candidato')).toBeNull();
    expect(raiz(fixture).textContent).not.toContain('No encontramos pacientes');
  });

  it('si la búsqueda falla lo dice con el mensaje del servidor', async () => {
    const fixture = await montar();
    escribir(fixture, 'Perez');
    await esperarBusqueda();
    buscando('Perez').flush(
      { type: 'https://akine.app/problems/forbidden', status: 403, detail: 'Sin permiso' },
      { status: 403, statusText: 'F' },
    );
    await asentar(fixture);

    expect(raiz(fixture).querySelector('[role="alert"]')?.textContent).toContain(
      'No tenés permiso',
    );
  });

  it('sin permiso de padrón no ofrece crear paciente', async () => {
    const fixture = await montar([]);
    escribir(fixture, 'Perez');
    await esperarBusqueda();
    buscando('Perez').flush({ content: [] });
    await asentar(fixture);

    expect(raiz(fixture).textContent).toContain('No encontramos pacientes');
    expect(boton(fixture, 'Crear paciente')).toBeUndefined();
  });

  it('el alta es la del padrón: precarga lo tipeado, crea la persona, la activa y la elige', async () => {
    const fixture = await abrirAlta('Perez Ana Maria');

    expect(valor(fixture, '#alta-persona-apellido')).toBe('Perez');
    expect(valor(fixture, '#alta-persona-nombre')).toBe('Ana Maria');
    // Los mismos campos que "Nueva persona": documento opcional, fecha, contacto y obra social.
    expect(raiz(fixture).querySelector('#alta-persona-fecha-nacimiento')).not.toBeNull();
    expect(raiz(fixture).querySelector('#alta-persona-financiador')).toBeNull();
    expect(raiz(fixture).textContent).toContain('No hay obras sociales para elegir');

    completar(fixture, '#alta-persona-numero-documento', ' 30111222 ');
    completar(fixture, '#alta-persona-telefono', '3514000000');
    enviar(fixture);

    const alta = httpMock.expectOne((r) => r.url === PERSONAS && r.method === 'POST');
    expect(alta.request.body).toEqual({
      nombre: 'Ana Maria',
      apellido: 'Perez',
      tipoDocumento: 'DNI',
      numeroDocumento: '30111222',
      telefono: '3514000000',
    });
    alta.flush({ ...ANA, esPaciente: false });

    const activacion = httpMock.expectOne(perfil(12));
    expect(activacion.request.body).toEqual({ motivo: 'Alta desde la reserva de un turno' });
    activacion.flush(ANA);
    expect(elegidas).toEqual([ANA]);
  });

  it('con un número tipeado lo precarga como documento', async () => {
    const fixture = await abrirAlta('30111222');

    expect(valor(fixture, '#alta-persona-numero-documento')).toBe('30111222');
    expect(valor(fixture, '#alta-persona-apellido')).toBe('');
  });

  it('documento repetido: "Usar esta persona" la activa como paciente y la elige', async () => {
    const fixture = await abrirAlta('Perez Ana');
    completar(fixture, '#alta-persona-numero-documento', '30111222');
    enviar(fixture);

    httpMock
      .expectOne((r) => r.url === PERSONAS && r.method === 'POST')
      .flush(
        {
          type: 'https://akine.app/problems/persona-documento-taken',
          status: 409,
          personaExistenteId: 77,
        },
        { status: 409, statusText: 'Conflict' },
      );
    httpMock.expectOne(`${PERSONAS}/77`).flush({ ...ANA, id: 77, esPaciente: false });
    await asentar(fixture);

    boton(fixture, 'Usar esta persona')?.click();
    httpMock.expectOne(perfil(77)).flush({ ...ANA, id: 77 });
    expect(elegidas).toEqual([{ ...ANA, id: 77 }]);
  });

  it('"Cancelar" vuelve a la búsqueda sin mandar nada', async () => {
    const fixture = await abrirAlta('Perez');

    boton(fixture, 'Cancelar')?.click();
    await asentar(fixture);
    expect(raiz(fixture).querySelector('#flujo-paciente')).not.toBeNull();
    httpMock.expectNone((r) => r.url === PERSONAS && r.method === 'POST');
  });

  // -------------------------------------------------------------------------------------

  async function montar(
    permisos: readonly string[] = [PERMISO_PACIENTE_MANAGE],
  ): Promise<ComponentFixture<BuscadorDePaciente>> {
    TestBed.inject(TenantContextStore).select({
      organizationId: 1,
      organizationName: 'Centro',
      consultorioId: 3,
      consultorioName: 'Sede',
    });
    TestBed.inject(PermissionsStore).cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: permisos });

    const fixture = TestBed.createComponent(BuscadorDePaciente);
    fixture.componentInstance.elegida.subscribe((persona) => elegidas.push(persona));
    await asentar(fixture);
    return fixture;
  }

  async function abrirAlta(texto: string): Promise<ComponentFixture<BuscadorDePaciente>> {
    const fixture = await montar();
    escribir(fixture, texto);
    await esperarBusqueda();
    buscando(texto).flush({ content: [] });
    await asentar(fixture);
    boton(fixture, 'Crear paciente')?.click();
    await asentar(fixture);
    httpMock.expectOne((r) => r.url === '/api/v1/financiadores').flush([]);
    await asentar(fixture);
    return fixture;
  }

  function buscando(texto: string) {
    return httpMock.expectOne(
      // El cliente generado encodea los parametros: el espacio viaja como %20.
      (r) =>
        r.url === PERSONAS &&
        r.method === 'GET' &&
        decodeURIComponent(r.params.get('q') ?? '') === texto,
    );
  }

  function raiz(fixture: ComponentFixture<BuscadorDePaciente>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function boton(
    fixture: ComponentFixture<BuscadorDePaciente>,
    texto: string,
  ): HTMLButtonElement | undefined {
    return Array.from(raiz(fixture).querySelectorAll('button')).find(
      (b) => (b.textContent ?? '').trim() === texto,
    );
  }

  function escribir(fixture: ComponentFixture<BuscadorDePaciente>, texto: string): void {
    const campo = raiz(fixture).querySelector('#flujo-paciente') as HTMLInputElement;
    campo.value = texto;
    campo.dispatchEvent(new Event('input'));
  }

  function completar(
    fixture: ComponentFixture<BuscadorDePaciente>,
    selector: string,
    texto: string,
  ): void {
    const campo = raiz(fixture).querySelector(selector) as HTMLInputElement;
    campo.value = texto;
    campo.dispatchEvent(new Event('input'));
  }

  function valor(fixture: ComponentFixture<BuscadorDePaciente>, selector: string): string {
    return (raiz(fixture).querySelector(selector) as HTMLInputElement).value;
  }

  function enviar(fixture: ComponentFixture<BuscadorDePaciente>): void {
    (raiz(fixture).querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
  }

  async function asentar(fixture: ComponentFixture<BuscadorDePaciente>): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }
});
