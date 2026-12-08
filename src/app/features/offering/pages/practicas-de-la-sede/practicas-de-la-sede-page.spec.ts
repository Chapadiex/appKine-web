import { HttpRequest, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { PracticasDeLaSedePage } from './practicas-de-la-sede-page';
import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { PERMISO_CONSULTORIO_MANAGE } from '../../../../core/models/permisos';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { RUTA_PERMISOS_EFECTIVOS, rutaOfertas } from '../../../../core/testing/rutas-api';

const SEDE = 3;
const OFERTAS = rutaOfertas(SEDE);

describe('PracticasDeLaSedePage', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PracticasDeLaSedePage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('muestra_el_aviso_si_la_practica_ya_esta_en_la_sede', async () => {
    TestBed.inject(TenantContextStore).select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: SEDE,
      consultorioName: 'Sede Centro',
    });
    TestBed.inject(PermissionsStore).cargar().subscribe();
    httpMock
      .expectOne(RUTA_PERMISOS_EFECTIVOS)
      .flush({ permissions: [PERMISO_CONSULTORIO_MANAGE] });

    const fixture = TestBed.createComponent(PracticasDeLaSedePage);
    fixture.detectChanges();
    // Una actividad (sin practicaId) no se lista aca.
    httpMock
      .expectOne((p: HttpRequest<unknown>) => p.method === 'GET' && p.url === OFERTAS)
      .flush([
        { id: 1, servicioId: 9, nombreComercial: 'Yoga', modalidad: 'GRUPAL', duracionMinutos: 60 },
      ]);
    const catalogo = httpMock.expectOne((p) => p.url.endsWith('/catalogos/practicas'));
    expect(catalogo.request.params.get('tipoPractica')).toBe('PRACTICA');
    catalogo.flush({ content: [{ id: 55, codigo: 'KSES', name: 'Sesión de kinesiología' }] });
    await fixture.whenStable();
    fixture.detectChanges();

    const anfitrion = fixture.nativeElement as HTMLElement;
    expect(anfitrion.textContent).not.toContain('Yoga');
    const habilitar = [...anfitrion.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Habilitar una práctica',
    );
    habilitar?.click();
    fixture.detectChanges();

    anfitrion.querySelector('#alta-practica')?.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    anfitrion
      .querySelector<HTMLElement>('app-selector-con-buscador [role="option"][data-valor="55"]')
      ?.click();
    fixture.detectChanges();
    const duracion = anfitrion.querySelector<HTMLInputElement>('#alta-practica-duracion');
    if (duracion !== null) {
      duracion.value = '40';
      duracion.dispatchEvent(new Event('input'));
    }
    anfitrion.querySelector('form')?.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    const alta = httpMock.expectOne((p) => p.method === 'POST' && p.url === OFERTAS);
    expect(alta.request.body).toEqual({ practicaId: 55, duracionMinutos: 40 });
    alta.flush(
      { type: 'https://akine.app/problems/practica-ya-habilitada-en-sede', status: 409 },
      { status: 409, statusText: 'Conflict' },
    );
    await fixture.whenStable();
    fixture.detectChanges();

    const alerta = anfitrion.querySelector('form app-alerta');
    expect(alerta?.textContent).toContain('Esa práctica ya está habilitada en la sede');
    // El panel sigue abierto y no se anuncia nada como hecho.
    expect(anfitrion.querySelector('app-panel-lateral')).not.toBeNull();
    expect(TestBed.inject(AvisosStore).avisos()).toEqual([]);
  });
});
