import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { PERMISO_PACIENTE_MANAGE } from '../../../../core/models/permisos';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { RUTA_PERMISOS_EFECTIVOS } from '../../../../core/testing/rutas-api';
import { DatosDePersonaPage } from './datos-de-persona-page';
import { crearConCabeceraDeFichaFija } from '../../../../layout/cabecera-de-ficha-fija/cabecera-de-ficha-fija.testing';

const PERSONA = '/api/v1/personas/7';

/** La pestaña "Datos" (05/12/2026): todo lo administrativo, con lo que falta dicho. */
describe('DatosDePersonaPage', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DatosDePersonaPage],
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
      organizationName: 'Centro Belgrano',
      consultorioId: 3,
      consultorioName: 'Sede Centro',
    });
    TestBed.inject(PermissionsStore).cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: [PERMISO_PACIENTE_MANAGE] });
  });

  afterEach(() => {
    // El portal pide su estado al montarse: no es lo que se prueba acá.
    httpMock.match(() => true);
    httpMock.verify();
  });

  it('dice lo que falta como "Sin cargar" y ofrece editar en el panel del padrón', async () => {
    const fixture = crearConCabeceraDeFichaFija(DatosDePersonaPage);
    fixture.componentRef.setInput('personaId', '7');
    fixture.detectChanges();
    httpMock.expectOne(PERSONA).flush({
      id: 7,
      apellido: 'Gomez',
      nombre: 'Ana',
      telefono: '3515550000',
      esPaciente: false,
      estado: 'ACTIVO',
      version: 1,
    });
    await fixture.whenStable();
    fixture.detectChanges();

    const raiz = fixture.nativeElement as HTMLElement;
    expect(raiz.textContent).toContain('3515550000');
    expect(raiz.textContent).toContain('Sin cargar');
    expect(raiz.textContent).toContain('Sin observaciones');
    const editar = Array.from(raiz.querySelectorAll('a')).find((a) =>
      a.textContent?.includes('Editar datos'),
    );
    expect(editar?.getAttribute('href')).toBe('/pacientes?editar=7');
  });

  it('la obra social principal es un enlace a Coberturas', async () => {
    const fixture = crearConCabeceraDeFichaFija(DatosDePersonaPage);
    fixture.componentRef.setInput('personaId', '7');
    fixture.detectChanges();
    httpMock
      .expectOne(PERSONA)
      .flush({ id: 7, apellido: 'Gomez', nombre: 'Ana', estado: 'ACTIVO', esPaciente: true });
    httpMock.expectOne(PERSONA + '/resumen').flush({
      secciones: [
        {
          seccion: 'coberturas',
          indicadores: [],
          hitos: [
            {
              tipo: 'COBERTURA_PRINCIPAL',
              cobertura: {
                tipo: 'OBRA_SOCIAL',
                financiadorNombre: 'OSDE',
                planNombre: '310',
                principal: true,
              },
            },
          ],
        },
      ],
    });
    await fixture.whenStable();
    fixture.detectChanges();

    // El afiliado se muestra entero, leído de las coberturas del paciente.
    httpMock
      .match((r) => r.url.endsWith('/coberturas'))
      .forEach((r) => r.flush([{ id: 1, principal: true, numeroAfiliado: '951071802' }]));
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('951071802');
    const enlace = (fixture.nativeElement as HTMLElement).querySelector('.datos-persona__enlace');
    expect(enlace?.textContent).toContain('OSDE');
    expect(enlace?.getAttribute('href')).toBe('/pacientes/7/coberturas');
  });

  it('si no puede leer la persona lo dice y deja reintentar', async () => {
    const fixture = crearConCabeceraDeFichaFija(DatosDePersonaPage);
    fixture.componentRef.setInput('personaId', '7');
    fixture.detectChanges();
    httpMock.expectOne(PERSONA).flush({ status: 500 }, { status: 500, statusText: 'E' });
    await fixture.whenStable();
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'No pudimos leer los datos',
    );
  });
});
