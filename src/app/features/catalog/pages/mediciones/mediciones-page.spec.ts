import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { MedicionesPage } from './mediciones-page';
import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { RUTA_PERMISOS_EFECTIVOS } from '../../../../core/testing/rutas-api';

const LISTA = '/api/v1/mediciones/definiciones';

const rom = {
  id: 5,
  alcance: 'ORGANIZACION',
  codigo: 'ROM_RODILLA',
  name: 'ROM de rodilla',
  tipo: 'NUMERICO',
  unidad: 'grados',
  minimo: 0,
  maximo: 160,
  mejoraCuando: 'SUBE',
  estado: 'ACTIVO',
  version: 3,
};
const borg = {
  id: 6,
  alcance: 'GLOBAL',
  codigo: 'BORG',
  name: 'Escala de Borg',
  tipo: 'ESCALA',
  unidad: 'puntos',
  estado: 'ACTIVO',
  version: 0,
};
const marcha = {
  id: 7,
  alcance: 'ORGANIZACION',
  codigo: 'MARCHA',
  name: 'Marcha',
  tipo: 'TEXTO',
  estado: 'ACTIVO',
  version: 0,
};

/** M31 (RF-M31-003): el sentido de mejora se ve en la tabla y viaja al guardar. */
describe('MedicionesPage', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MedicionesPage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
    TestBed.inject(TenantContextStore).select({
      organizationId: 1,
      organizationName: 'Centro',
      consultorioId: 3,
      consultorioName: 'Sede',
    });
  });

  afterEach(() => {
    httpMock
      .match(RUTA_PERMISOS_EFECTIVOS)
      .forEach((r) => r.flush({ permissions: ['consultorio:manage'] }));
    httpMock.verify();
  });

  it('muestra el sentido de mejora, "No aplica" en texto y no ofrece editar lo de la plataforma', async () => {
    const fixture = await montar();
    const el = fixture.nativeElement as HTMLElement;
    const filas = Array.from(el.querySelectorAll('tbody tr')).map((tr) => tr.textContent ?? '');

    expect(filas.find((f) => f.includes('ROM de rodilla'))).toContain('Mejora cuando sube');
    expect(filas.find((f) => f.includes('Marcha'))).toContain('No aplica');
    expect(filas.find((f) => f.includes('Borg'))).toContain('La mantiene AKINE');
  });

  it('la busqueda recorre tipo, unidad, sentido y de quien es, sin mayusculas ni tildes', async () => {
    const fixture = await montar();
    const el = fixture.nativeElement as HTMLElement;
    const buscar = (valor: string): string[] => {
      const campo = el.querySelector('#busqueda-mediciones') as HTMLInputElement;
      campo.value = valor;
      campo.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      return Array.from(el.querySelectorAll('tbody tr')).map((tr) => tr.textContent ?? '');
    };

    // Tipo en palabras, y "No aplica" de los que no tienen sentido de mejora.
    expect(buscar('ESCALA').length).toBeGreaterThan(0);
    expect(buscar('ESCALA').every((f) => f.includes('Escala de Borg'))).toBe(true);
    expect(buscar('no aplica').every((f) => f.includes('Marcha'))).toBe(true);
    expect(buscar('grados').every((f) => f.includes('grados'))).toBe(true);
    // Palabras sueltas en cualquier orden: Y entre todos los datos.
    expect(buscar('centro marcha').length).toBe(1);
    expect(buscar('plataforma marcha')).toHaveLength(0);
  });

  it('el alta manda el sentido de mejora elegido', async () => {
    const fixture = await montar();
    const pagina = fixture.componentInstance as unknown as {
      abrirAlta(): void;
      guardar(): void;
      formulario: { setValue(v: unknown): void };
    };
    pagina.abrirAlta();
    pagina.formulario.setValue({
      codigo: 'EVA',
      name: 'Dolor EVA',
      descripcion: '',
      tipo: 'ESCALA',
      unidad: 'puntos',
      minimo: '0',
      maximo: '10',
      mejoraCuando: 'BAJA',
      grupo: 'OTRO',
      cambioImportante: '',
    });
    pagina.guardar();

    const alta = httpMock.expectOne((r) => r.method === 'POST' && r.url === LISTA);
    expect(alta.request.body).toMatchObject({
      codigo: 'EVA',
      tipo: 'ESCALA',
      mejoraCuando: 'BAJA',
      minimo: 0,
      maximo: 10,
    });
    alta.flush({ ...rom, id: 9, name: 'Dolor EVA' });
  });

  it('dejar "Sin definir" en una medida que lo tenia manda clearMejoraCuando', async () => {
    const fixture = await montar();
    const pagina = fixture.componentInstance as unknown as {
      abrirEdicion(d: unknown): void;
      guardar(): void;
      formulario: { patchValue(v: unknown): void };
    };
    pagina.abrirEdicion(rom);
    pagina.formulario.patchValue({ mejoraCuando: '' });
    pagina.guardar();

    const edicion = httpMock.expectOne((r) => r.method === 'PATCH' && r.url === `${LISTA}/5`);
    expect(edicion.request.body).toMatchObject({ clearMejoraCuando: true, version: 3 });
    expect(edicion.request.body.mejoraCuando).toBeUndefined();
    edicion.flush({ ...rom, mejoraCuando: undefined });
  });

  it('vaciar el minimo y el maximo de una medida con rango manda clearRango', async () => {
    const fixture = await montar();
    const pagina = fixture.componentInstance as unknown as {
      abrirEdicion(d: unknown): void;
      guardar(): void;
      formulario: { patchValue(v: unknown): void };
    };
    pagina.abrirEdicion(rom);
    pagina.formulario.patchValue({ minimo: '', maximo: '' });
    pagina.guardar();

    const edicion = httpMock.expectOne((r) => r.method === 'PATCH');
    expect(edicion.request.body).toMatchObject({ clearRango: true });
    edicion.flush(rom);
  });

  it('un alta sin codigo o con un rango que no es numero no sale y dice por que', async () => {
    const fixture = await montar();
    const pagina = fixture.componentInstance as unknown as {
      abrirAlta(): void;
      guardar(): void;
      formulario: { patchValue(v: unknown): void };
    };
    pagina.abrirAlta();
    pagina.formulario.patchValue({ name: 'Fuerza', unidad: 'kg' });
    pagina.guardar();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Completá el código');

    pagina.formulario.patchValue({ codigo: 'FZA', maximo: '1O' });
    pagina.guardar();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('tienen que ser números');
    httpMock.expectNone((r) => r.method === 'POST');
  });

  it('muestra el grupo y el cambio importante con su unidad', async () => {
    const fixture = await montar([
      { ...rom, grupo: 'MOVILIDAD', cambioImportante: 10 },
      { ...borg, grupo: 'FUNCION' },
    ]);
    const filas = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr'),
    ).map((tr) => (tr.textContent ?? '').replace(/\s+/g, ' '));
    expect(filas.find((f) => f.includes('ROM de rodilla'))).toContain('Movilidad');
    expect(filas.find((f) => f.includes('ROM de rodilla'))).toContain(
      'Cambio importante: 10 grados',
    );
    expect(filas.find((f) => f.includes('Borg'))).toContain('Función');
  });

  it('el alta y la edición mandan el grupo y el cambio importante; vaciarlo lo borra', async () => {
    const fixture = await montar();
    const pagina = fixture.componentInstance as unknown as {
      abrirAlta(): void;
      abrirEdicion(d: unknown): void;
      guardar(): void;
      formulario: { patchValue(v: unknown): void };
    };
    pagina.abrirAlta();
    pagina.formulario.patchValue({
      codigo: 'LEFS_C',
      name: 'LEFS del centro',
      tipo: 'ESCALA',
      unidad: 'puntos',
      grupo: 'FUNCION',
      cambioImportante: '9,5',
    });
    pagina.guardar();
    const alta = httpMock.expectOne((r) => r.method === 'POST' && r.url === LISTA);
    expect(alta.request.body).toMatchObject({ grupo: 'FUNCION', cambioImportante: 9.5 });
    alta.flush({ ...rom, id: 10, name: 'LEFS del centro' });
    await fixture.whenStable();

    pagina.abrirEdicion({ ...rom, grupo: 'MOVILIDAD', cambioImportante: 10 });
    pagina.formulario.patchValue({ cambioImportante: '' });
    pagina.guardar();
    const edicion = httpMock.expectOne((r) => r.method === 'PATCH' && r.url === `${LISTA}/5`);
    expect(edicion.request.body).toMatchObject({
      grupo: 'MOVILIDAD',
      clearCambioImportante: true,
    });
    expect(edicion.request.body.cambioImportante).toBeUndefined();
    edicion.flush(rom);
  });

  it('un cambio importante de cero o que no es número no sale y dice por que', async () => {
    const fixture = await montar();
    const pagina = fixture.componentInstance as unknown as {
      abrirEdicion(d: unknown): void;
      guardar(): void;
      formulario: { patchValue(v: unknown): void };
    };
    pagina.abrirEdicion(rom);
    pagina.formulario.patchValue({ cambioImportante: '0' });
    pagina.guardar();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'El cambio importante tiene que ser un número mayor que cero',
    );
    httpMock.expectNone((r) => r.method === 'PATCH');
  });

  it('un 400 del servidor por el cambio importante se muestra con su mensaje', async () => {
    const fixture = await montar();
    const pagina = fixture.componentInstance as unknown as {
      abrirEdicion(d: unknown): void;
      guardar(): void;
      formulario: { patchValue(v: unknown): void };
    };
    pagina.abrirEdicion(rom);
    pagina.formulario.patchValue({ cambioImportante: '5' });
    pagina.guardar();
    httpMock
      .expectOne((r) => r.method === 'PATCH')
      .flush(
        {
          type: 'https://akine.app/problems/validation-error',
          status: 400,
          detail: 'El cambio importante solo se admite en medidas numéricas',
        },
        { status: 400, statusText: 'B' },
      );
    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'No pudimos guardar la medida',
    );
  });

  it('trae todas las paginas del servidor', async () => {
    const fixture = TestBed.createComponent(MedicionesPage);
    fixture.detectChanges();
    httpMock
      .expectOne((r) => r.url === LISTA && r.params.get('page') === '0')
      .flush({ content: [rom], totalPages: 2 });
    httpMock
      .expectOne((r) => r.url === LISTA && r.params.get('page') === '1')
      .flush({ content: [marcha], totalPages: 2 });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr')).toHaveLength(2);
  });

  async function montar(
    definiciones: object[] = [rom, borg, marcha],
  ): Promise<ComponentFixture<MedicionesPage>> {
    const fixture = TestBed.createComponent(MedicionesPage);
    fixture.detectChanges();
    httpMock
      .expectOne((r) => r.method === 'GET' && r.url === LISTA)
      .flush({ content: definiciones });
    httpMock
      .match(RUTA_PERMISOS_EFECTIVOS)
      .forEach((r) => r.flush({ permissions: ['consultorio:manage'] }));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }
});
