import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { MetasYActividades } from './metas-y-actividades';
import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';
import { RUTA_PERMISOS_EFECTIVOS } from '../../../../core/testing/rutas-api';

const BASE = '/api/v1/consultorios/3/casos/9';
const METAS = `${BASE}/metas`;
const ACTIVIDADES = `${BASE}/actividades`;
const DEFINICIONES = '/api/v1/mediciones/definiciones';

const CASO = { id: 9, numeroCaso: 1, estado: 'ACTIVO', zona: 'RODILLA', lateralidad: 'DERECHA' };

const META = {
  id: 1,
  casoId: 9,
  definicionId: 20,
  definicionNombre: 'Flexión de rodilla',
  unidad: 'grados',
  lateralidad: 'DERECHA',
  valor: 120,
  fechaObjetivo: '2027-01-15',
  version: 0,
};

const actividad = (id: number, nombre: string, orden = id) => ({
  id,
  casoId: 9,
  nombre,
  orden,
  version: 0,
});

/**
 * «Metas y actividades» del caso (0.239.0). Lo que importa: que cada escritura mande lo que pide
 * el contrato (la version al editar, la lista entera nunca), que un 400 se vea en su campo, que los
 * choques con lo guardado se expliquen, y que sin `hc:write` no se ofrezca escribir.
 */
describe('MetasYActividades', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MetasYActividades],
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

  afterEach(() => httpMock.verify());

  it('lista las metas con lado, valor con unidad y fecha, y las actividades por orden', async () => {
    const fixture = await montar({
      metas: [META],
      actividades: [actividad(5, 'Correr', 7), actividad(4, 'Subir escaleras', 2)],
    });
    const t = texto(fixture);
    expect(t).toContain('Flexión de rodilla');
    expect(t).toContain('Derecha · Meta: 120 grados');
    expect(t).toContain('Para el 15/01/2027');
    const nombres = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll(
        '[aria-label="Actividades del paciente"] .metas-y-actividades__nombre',
      ),
    ).map((e) => e.textContent?.trim());
    expect(nombres).toEqual(['Subir escaleras', 'Correr']);
    expect(t).toContain('2 de 3');
  });

  it('carga una meta nueva de una medida numérica del catálogo, con el lado del caso', async () => {
    const fixture = await montar();
    clic(fixture, 'Agregar meta');
    httpMock
      .expectOne((r) => r.url === DEFINICIONES)
      .flush({
        content: [
          {
            id: 20,
            name: 'Flexión de rodilla',
            tipo: 'NUMERICO',
            unidad: 'grados',
            minimo: 0,
            maximo: 180,
          },
          { id: 21, name: 'Lasègue', tipo: 'BOOLEANO' },
        ],
      });
    await estabilizar(fixture);
    // Solo las numericas se ofrecen: una meta es un valor al que llegar.
    const opciones = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('#meta-medida option'),
    ).map((o) => o.textContent?.trim());
    expect(opciones).toEqual(['Elegí una medida', 'Flexión de rodilla (grados)']);

    // Sin medida ni valor no sale nada, y se dice en el campo.
    enviar(fixture, '.metas-y-actividades__formulario');
    expect(texto(fixture)).toContain('Elegí la medida de la meta.');
    httpMock.expectNone(METAS);

    elegir(fixture, '#meta-medida', '20');
    escribir(fixture, '#meta-valor', '120,5');
    // El rango ayuda a cargar; no es una validacion (decide el servidor).
    expect(texto(fixture)).toContain('Admite de 0 a 180 grados.');
    escribir(fixture, '#meta-fecha', '2027-01-15');
    enviar(fixture, '.metas-y-actividades__formulario');

    const alta = httpMock.expectOne((r) => r.url === METAS && r.method === 'POST');
    expect(alta.request.body).toEqual({
      definicionId: 20,
      lateralidad: 'DERECHA',
      valor: 120.5,
      fechaObjetivo: '2027-01-15',
    });
    alta.flush({ ...META, valor: 120.5 });
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Meta: 120,5 grados');
    expect(TestBed.inject(AvisosStore).avisos()[0]).toEqual(
      expect.objectContaining({ titulo: 'Meta cargada' }),
    );
  });

  it('un 400 del valor se muestra junto al campo, y un duplicado avisa sin perder lo escrito', async () => {
    const fixture = await montar();
    clic(fixture, 'Agregar meta');
    httpMock
      .expectOne((r) => r.url === DEFINICIONES)
      .flush({ content: [{ id: 20, name: 'Flexión', tipo: 'NUMERICO', unidad: 'grados' }] });
    await estabilizar(fixture);
    elegir(fixture, '#meta-medida', '20');
    escribir(fixture, '#meta-valor', '500');
    enviar(fixture, '.metas-y-actividades__formulario');
    httpMock
      .expectOne((r) => r.url === METAS && r.method === 'POST')
      .flush(
        {
          type: 'https://akine.app/problems/validation-error',
          status: 400,
          errors: { valor: 'El valor tiene que estar entre 0 y 180' },
        },
        { status: 400, statusText: 'B' },
      );
    await estabilizar(fixture);
    const error = (fixture.nativeElement as HTMLElement).querySelector('#meta-valor-error');
    expect(error?.textContent).toContain('El valor tiene que estar entre 0 y 180');
    expect(
      (fixture.nativeElement as HTMLElement)
        .querySelector('#meta-valor')
        ?.getAttribute('aria-invalid'),
    ).toBe('true');

    escribir(fixture, '#meta-valor', '150');
    enviar(fixture, '.metas-y-actividades__formulario');
    httpMock
      .expectOne((r) => r.url === METAS && r.method === 'POST')
      .flush(
        {
          type: 'https://akine.app/problems/meta-del-caso-duplicada',
          status: 409,
          metaExistenteId: 1,
        },
        { status: 409, statusText: 'C' },
      );
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Ya hay una meta para esa medida y ese lado');
    expect((fixture.nativeElement.querySelector('#meta-valor') as HTMLInputElement).value).toBe(
      '150',
    );
  });

  it('editar una meta manda el valor, la fecha y la versión leída; la medida no cambia', async () => {
    const fixture = await montar({ metas: [{ ...META, version: 4 }] });
    clic(fixture, 'Editar');
    expect((fixture.nativeElement.querySelector('#meta-medida') as HTMLInputElement).disabled).toBe(
      true,
    );
    escribir(fixture, '#meta-valor', '130');
    escribir(fixture, '#meta-fecha', '');
    enviar(fixture, '.metas-y-actividades__formulario');
    const edicion = httpMock.expectOne((r) => r.url === `${METAS}/1` && r.method === 'PUT');
    expect(edicion.request.body).toEqual({ valor: 130, expectedVersion: 4 });
    edicion.flush({ ...META, valor: 130, fechaObjetivo: undefined, version: 5 });
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Meta: 130 grados');
    expect(texto(fixture)).not.toContain('Para el');
  });

  it('quitar una meta pide confirmación antes de mandar nada', async () => {
    const fixture = await montar({ metas: [META] });
    clic(fixture, 'Quitar');
    httpMock.expectNone(`${METAS}/1`);
    expect(texto(fixture)).toContain('¿Quitar la meta?');
    clic(fixture, 'Sí, quitar');
    httpMock.expectOne((r) => r.url === `${METAS}/1` && r.method === 'DELETE').flush(null);
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Sin metas cargadas.');
  });

  it('agrega, renombra y quita actividades', async () => {
    const fixture = await montar({ actividades: [actividad(4, 'Subir escaleras')] });

    enviar(fixture, '.metas-y-actividades__alta');
    expect(texto(fixture)).toContain('Escribí el nombre de la actividad.');
    httpMock.expectNone(ACTIVIDADES);

    escribir(fixture, '#actividad-nueva', '  Correr  ');
    enviar(fixture, '.metas-y-actividades__alta');
    const alta = httpMock.expectOne((r) => r.url === ACTIVIDADES && r.method === 'POST');
    expect(alta.request.body).toEqual({ nombre: 'Correr' });
    alta.flush(actividad(5, 'Correr'));
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('2 de 3');

    (
      (fixture.nativeElement as HTMLElement).querySelector(
        '[aria-label="Editar la actividad Correr"]',
      ) as HTMLButtonElement
    ).click();
    await estabilizar(fixture);
    escribir(fixture, '#actividad-editar-5', 'Correr 5 km');
    enviar(fixture, '.metas-y-actividades__edicion');
    const edicion = httpMock.expectOne((r) => r.url === `${ACTIVIDADES}/5` && r.method === 'PUT');
    expect(edicion.request.body).toEqual({ nombre: 'Correr 5 km', expectedVersion: 0 });
    edicion.flush({ ...actividad(5, 'Correr 5 km'), version: 1 });
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Correr 5 km');

    (
      (fixture.nativeElement as HTMLElement).querySelector(
        '[aria-label="Quitar la actividad Subir escaleras"]',
      ) as HTMLButtonElement
    ).click();
    await estabilizar(fixture);
    clic(fixture, 'Sí, quitar');
    httpMock.expectOne((r) => r.url === `${ACTIVIDADES}/4` && r.method === 'DELETE').flush(null);
    await estabilizar(fixture);
    expect(texto(fixture)).not.toContain('Subir escaleras');
    expect(texto(fixture)).toContain('1 de 3');
  });

  it('con 3 actividades no ofrece cargar otra; si el servidor ya tenía 3, lo explica', async () => {
    const fixture = await montar({
      actividades: [actividad(1, 'Caminar'), actividad(2, 'Correr')],
    });
    escribir(fixture, '#actividad-nueva', 'Saltar');
    enviar(fixture, '.metas-y-actividades__alta');
    httpMock
      .expectOne((r) => r.url === ACTIVIDADES && r.method === 'POST')
      .flush(
        {
          type: 'https://akine.app/problems/actividades-del-caso-completas',
          status: 409,
          maximo: 3,
        },
        { status: 409, statusText: 'C' },
      );
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('El caso ya tiene 3 actividades');

    const completo = await montar({
      actividades: [actividad(1, 'Caminar'), actividad(2, 'Correr'), actividad(3, 'Saltar')],
    });
    expect((completo.nativeElement as HTMLElement).querySelector('#actividad-nueva')).toBeNull();
    expect(texto(completo)).toContain('Ya hay 3 actividades, el máximo.');
  });

  it('sin hc:write se leen las metas y las actividades, pero no se ofrece escribir', async () => {
    const fixture = await montar({ metas: [META], actividades: [actividad(1, 'Caminar')] }, []);
    const t = texto(fixture);
    expect(t).toContain('Flexión de rodilla');
    expect(t).toContain('Caminar');
    expect(t).not.toContain('Agregar meta');
    expect(t).not.toContain('Editar');
    expect(t).not.toContain('Quitar');
    expect((fixture.nativeElement as HTMLElement).querySelector('#actividad-nueva')).toBeNull();
  });

  it('un caso cerrado se lee sin acciones', async () => {
    const fixture = await montar(
      { metas: [META], actividades: [actividad(1, 'Caminar')] },
      ['hc:write'],
      { ...CASO, estado: 'CERRADO' },
    );
    expect(texto(fixture)).not.toContain('Agregar meta');
    expect(texto(fixture)).not.toContain('Editar');
  });

  it('un 403 al leer dice que no hay permiso, sin reintentar', async () => {
    const fixture = TestBed.createComponent(MetasYActividades);
    fixture.componentRef.setInput('caso', CASO);
    await estabilizar(fixture);
    for (const r of httpMock.match((r) => r.url === METAS || r.url === ACTIVIDADES)) {
      if (!r.cancelled) {
        r.flush({ status: 403 }, { status: 403, statusText: 'F' });
      }
    }
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('No tenés permiso para ver las metas y las actividades.');
    expect(texto(fixture)).not.toContain('Reintentar');
  });

  it(
    'cargado y con el formulario abierto no tiene violaciones de accesibilidad',
    async () => {
      const fixture = await montar({ metas: [META], actividades: [actividad(1, 'Caminar')] });
      clic(fixture, 'Agregar meta');
      httpMock
        .expectOne((r) => r.url === DEFINICIONES)
        .flush({ content: [{ id: 20, name: 'Flexión', tipo: 'NUMERICO', unidad: 'grados' }] });
      await estabilizar(fixture);
      await esperarSinViolaciones(fixture.nativeElement as HTMLElement);
    },
    TIMEOUT_AXE,
  );

  async function montar(
    datos: { metas?: object[]; actividades?: object[] } = {},
    permisos: string[] = ['hc:write'],
    caso: object = CASO,
  ): Promise<ComponentFixture<MetasYActividades>> {
    const fixture = TestBed.createComponent(MetasYActividades);
    fixture.componentRef.setInput('caso', caso);
    await estabilizar(fixture);
    httpMock.expectOne(METAS).flush(datos.metas ?? []);
    httpMock.expectOne(ACTIVIDADES).flush(datos.actividades ?? []);
    await estabilizar(fixture);
    httpMock.match(RUTA_PERMISOS_EFECTIVOS).forEach((r) => r.flush({ permissions: permisos }));
    await estabilizar(fixture);
    return fixture;
  }

  async function estabilizar(fixture: ComponentFixture<MetasYActividades>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function texto(fixture: ComponentFixture<MetasYActividades>): string {
    return ((fixture.nativeElement as HTMLElement).textContent ?? '').replace(/\s+/g, ' ');
  }

  function clic(fixture: ComponentFixture<MetasYActividades>, rotulo: string): void {
    const boton = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button'),
    ).find((b) => b.textContent?.trim().includes(rotulo));
    if (!boton) throw new Error(`No hay un botón «${rotulo}»`);
    boton.click();
    fixture.detectChanges();
  }

  function enviar(fixture: ComponentFixture<MetasYActividades>, selector: string): void {
    const formulario = (fixture.nativeElement as HTMLElement).querySelector(
      selector,
    ) as HTMLFormElement;
    formulario.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  }

  function elegir(fixture: ComponentFixture<MetasYActividades>, sel: string, valor: string): void {
    const select = (fixture.nativeElement as HTMLElement).querySelector(sel) as HTMLSelectElement;
    select.value = valor;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  function escribir(
    fixture: ComponentFixture<MetasYActividades>,
    sel: string,
    valor: string,
  ): void {
    const campo = (fixture.nativeElement as HTMLElement).querySelector(sel) as HTMLInputElement;
    campo.value = valor;
    campo.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }
});
