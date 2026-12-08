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
    expect(alerta?.textContent).toContain('Esa práctica ya está habilitada en el centro');
    // El panel sigue abierto y no se anuncia nada como hecho.
    expect(anfitrion.querySelector('app-panel-lateral')).not.toBeNull();
    expect(TestBed.inject(AvisosStore).avisos()).toEqual([]);
  });

  it('habilita_la_practica_para_el_centro_y_le_carga_el_arancel', async () => {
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
    httpMock.expectOne((p) => p.method === 'GET' && p.url === OFERTAS).flush([]);
    httpMock
      .expectOne((p) => p.url.endsWith('/catalogos/practicas'))
      .flush({ content: [{ id: 113, codigo: 'RAMI', name: 'RAMI' }] });
    await fixture.whenStable();
    fixture.detectChanges();

    const anfitrion = fixture.nativeElement as HTMLElement;
    expect(anfitrion.textContent).toContain('Prácticas del centro');
    [...anfitrion.querySelectorAll('button')]
      .find((b) => b.textContent?.trim() === 'Habilitar una práctica')
      ?.click();
    fixture.detectChanges();
    anfitrion.querySelector('#alta-practica')?.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    anfitrion
      .querySelector<HTMLElement>('app-selector-con-buscador [role="option"][data-valor="113"]')
      ?.click();
    const arancel = anfitrion.querySelector<HTMLInputElement>('#alta-practica-arancel');
    if (arancel !== null) {
      arancel.value = '25.000';
      arancel.dispatchEvent(new Event('input'));
    }
    anfitrion.querySelector('form')?.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    httpMock
      .expectOne((p) => p.method === 'POST' && p.url === OFERTAS)
      .flush({ id: 9, practicaId: 113, nombreComercial: 'RAMI', duracionMinutos: 45 });
    httpMock.expectOne((p) => p.method === 'GET' && p.url === OFERTAS).flush([]);
    // Ya tenía arancel: se manda la versión leída.
    httpMock
      .expectOne((p) => p.method === 'GET' && p.url === '/api/v1/coberturas/practicas')
      .flush([{ practicaId: 113, nombre: 'RAMI', arancel: 20000, arancelVersion: 2 }]);
    const pedido = httpMock.expectOne('/api/v1/coberturas/practicas/113/arancel');
    expect(pedido.request.body).toEqual({ arancel: 25000, expectedVersion: 2 });
    pedido.flush({ practicaId: 113, arancel: 25000, version: 0 });

    expect(TestBed.inject(AvisosStore).avisos()[0]).toEqual(
      expect.objectContaining({ titulo: 'Práctica habilitada en el centro' }),
    );
  });

  it('edita_la_duracion_con_la_version_y_da_de_baja_con_motivo', async () => {
    TestBed.inject(TenantContextStore).select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: SEDE,
      consultorioName: 'Sede Centro',
    });
    const practica = { id: 4, practicaId: 55, duracionMinutos: 30, version: 2 };
    const listar = (): void => {
      httpMock
        .expectOne((p: HttpRequest<unknown>) => p.method === 'GET' && p.url === OFERTAS)
        .flush([practica]);
    };

    const fixture = TestBed.createComponent(PracticasDeLaSedePage);
    fixture.detectChanges();
    listar();
    httpMock
      .expectOne((p) => p.url.endsWith('/catalogos/practicas'))
      .flush({ content: [{ id: 55, codigo: 'KSES', name: 'Sesión de kinesiología' }] });
    await fixture.whenStable();
    fixture.detectChanges();
    // Sin nombre comercial, la fila toma el nombre del catálogo.
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Sesión de kinesiología');

    const pagina = fixture.componentInstance;
    pagina['abrirEdicion'](practica);
    fixture.detectChanges();
    expect(pagina['formularioEdicion'].controls.duracionMinutos.value).toBe('30');
    pagina['formularioEdicion'].controls.duracionMinutos.setValue('0');
    pagina['enviarEdicion']();
    expect(pagina['mostrarErrorEdicion']()).toBe(true);
    pagina['formularioEdicion'].controls.duracionMinutos.setValue('45');
    pagina['enviarEdicion']();
    const edicion = httpMock.expectOne(`${OFERTAS}/4`);
    expect(edicion.request.body).toEqual({ duracionMinutos: 45, expectedVersion: 2 });
    edicion.flush({ ...practica, duracionMinutos: 45, version: 3 });
    listar();
    expect(pagina['panel']()).toBeNull();

    pagina['abrirBaja'](practica);
    pagina['enviarBaja']('Ya no se ofrece');
    const baja = httpMock.expectOne((p) => p.method === 'DELETE' && p.url === `${OFERTAS}/4`);
    expect(baja.request.body).toEqual({ reason: 'Ya no se ofrece' });
    baja.flush(null);
    listar();
    expect(
      TestBed.inject(AvisosStore)
        .avisos()
        .map((a) => a.titulo),
    ).toEqual(['Duración guardada', 'Práctica dada de baja']);
    // Las acciones de fila consultan los permisos; acá no interesan.
    httpMock.match(RUTA_PERMISOS_EFECTIVOS).forEach((p) => p.flush({ permissions: [] }));
  });

  it('abre_y_cierra_los_paneles_desde_la_pantalla_y_recarga_tras_un_404', async () => {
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
    const practica = { id: 4, practicaId: 55, duracionMinutos: 30, version: 2 };
    const fixture = TestBed.createComponent(PracticasDeLaSedePage);
    const anfitrion = fixture.nativeElement as HTMLElement;
    const pendientes = (): void => {
      httpMock
        .match((p) => p.url.endsWith('/catalogos/practicas'))
        .forEach((p) => p.flush({ content: [{ id: 55, codigo: 'KSES', name: 'Sesión' }] }));
      httpMock
        .match(RUTA_PERMISOS_EFECTIVOS)
        .forEach((p) => p.flush({ permissions: [PERMISO_CONSULTORIO_MANAGE] }));
    };
    const refrescar = async (): Promise<void> => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const listar = async (): Promise<void> => {
      httpMock
        .expectOne((p: HttpRequest<unknown>) => p.method === 'GET' && p.url === OFERTAS)
        .flush([practica]);
      pendientes();
      await refrescar();
    };
    const panel = (): HTMLElement => anfitrion.querySelector('app-panel-lateral') as HTMLElement;
    const pulsar = async (texto: string, dentro: ParentNode = anfitrion): Promise<void> => {
      const encontrado = [...dentro.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === texto,
      );
      expect(encontrado, texto).toBeDefined();
      encontrado?.click();
      await refrescar();
    };
    const cerrarConLaCruz = async (): Promise<void> => {
      anfitrion.querySelector<HTMLButtonElement>('.panel-lateral__cerrar')?.click();
      await refrescar();
      expect(fixture.componentInstance['panel']()).toBeNull();
    };

    // El listado falla y se reintenta desde la alerta.
    fixture.detectChanges();
    httpMock
      .expectOne((p: HttpRequest<unknown>) => p.method === 'GET' && p.url === OFERTAS)
      .flush(null, { status: 500, statusText: 'Server Error' });
    pendientes();
    await refrescar();
    await pulsar('Reintentar');
    await listar();

    // Edicion: se cancela, se cierra con la cruz y un 404 al guardar ofrece recargar.
    await pulsar('Editar');
    await pulsar('Cancelar', panel());
    expect(fixture.componentInstance['panel']()).toBeNull();
    await pulsar('Editar');
    await cerrarConLaCruz();
    await pulsar('Editar');
    const duracion = anfitrion.querySelector<HTMLInputElement>('#editar-practica-duracion');
    if (duracion !== null) {
      duracion.value = '50';
      duracion.dispatchEvent(new Event('input'));
    }
    panel().querySelector('form')?.dispatchEvent(new Event('submit'));
    httpMock
      .expectOne(`${OFERTAS}/4`)
      .flush({ status: 404 }, { status: 404, statusText: 'Not Found' });
    await refrescar();
    await pulsar('Recargar el listado', panel());
    await listar();
    await cerrarConLaCruz();

    // Baja: se cancela desde la confirmacion, y un 404 tambien ofrece recargar.
    fixture.componentInstance['abrirBaja'](practica);
    fixture.detectChanges();
    await pulsar('Cancelar', panel());
    expect(fixture.componentInstance['panel']()).toBeNull();
    fixture.componentInstance['abrirBaja'](practica);
    fixture.detectChanges();
    fixture.componentInstance['enviarBaja']('Sin demanda');
    httpMock
      .expectOne((p) => p.method === 'DELETE' && p.url === `${OFERTAS}/4`)
      .flush({ status: 404 }, { status: 404, statusText: 'Not Found' });
    await refrescar();
    await pulsar('Recargar el listado', panel());
    await listar();
    await cerrarConLaCruz();

    // Alta: se cancela y se cierra con la cruz.
    await pulsar('Habilitar una práctica');
    await pulsar('Cancelar', panel());
    expect(fixture.componentInstance['panel']()).toBeNull();
    await pulsar('Habilitar una práctica');
    await cerrarConLaCruz();
    pendientes();
  });
});
