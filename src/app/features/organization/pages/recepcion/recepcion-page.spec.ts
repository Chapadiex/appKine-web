import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';
import { RecepcionPage } from './recepcion-page';

const POLITICA = '/api/v1/organizations/1/recepcion';

describe('RecepcionPage (organización)', () => {
  let fixture: ComponentFixture<RecepcionPage>;
  let httpMock: HttpTestingController;

  const raiz = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const radio = (valor: string): HTMLInputElement =>
    raiz().querySelector<HTMLInputElement>(`input[type="radio"][value="${valor}"]`)!;
  const guardar = (): HTMLButtonElement =>
    raiz().querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const elegir = async (valor: string): Promise<void> => {
    radio(valor).dispatchEvent(new Event('change'));
    await fixture.whenStable();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RecepcionPage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideApi(''),
        provideRouter([]),
        {
          provide: PermissionsStore,
          useValue: { tiene: () => true, tieneEnTodoElCentro: () => true },
        },
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
    TestBed.inject(TenantContextStore).select({ organizationId: 1, organizationName: 'Centro A' });
    fixture = TestBed.createComponent(RecepcionPage);
    await fixture.whenStable();
    httpMock
      .expectOne({ method: 'GET', url: POLITICA })
      .flush({ organizationId: 1, version: 3, cobroPrevio: 'AVISO' });
    await fixture.whenStable();
  });

  afterEach(() => httpMock.verify());

  it(
    'muestra las tres opciones con la guardada elegida y no deja guardar sin cambios',
    async () => {
      expect(raiz().textContent).toContain('¿Cobrás antes de atender?');
      expect(radio('AVISO').checked).toBe(true);
      expect(radio('APAGADO').name).toBe(radio('OBLIGATORIO').name);
      expect(guardar().disabled).toBe(true);
      await esperarSinViolaciones(raiz());
    },
    TIMEOUT_AXE,
  );

  it('guarda la opción elegida con la versión leída', async () => {
    await elegir('OBLIGATORIO');
    guardar().click();

    const put = httpMock.expectOne({ method: 'PUT', url: POLITICA });
    expect(put.request.body).toEqual({ cobroPrevio: 'OBLIGATORIO', version: 3 });
    put.flush({ organizationId: 1, version: 4, cobroPrevio: 'OBLIGATORIO' });
    await fixture.whenStable();

    expect(radio('OBLIGATORIO').checked).toBe(true);
    expect(guardar().disabled).toBe(true);
  });

  it('si otra persona la cambió (409), vuelve a leer y lo dice', async () => {
    await elegir('APAGADO');
    guardar().click();
    httpMock.expectOne({ method: 'PUT', url: POLITICA }).flush(
      {
        type: 'https://akine.app/problems/concurrent-modification',
        title: 'Conflicto',
        status: 409,
      },
      { status: 409, statusText: 'Conflict' },
    );
    await fixture.whenStable();
    httpMock
      .expectOne({ method: 'GET', url: POLITICA })
      .flush({ organizationId: 1, version: 9, cobroPrevio: 'OBLIGATORIO' });
    await fixture.whenStable();

    expect(raiz().textContent).toContain('La opción cambió mientras la mirabas');
    expect(radio('OBLIGATORIO').checked).toBe(true);
  });

  it('si no se puede leer, ofrece reintentar', async () => {
    TestBed.inject(TenantContextStore).select({ organizationId: 1, organizationName: 'Centro A' });
    await fixture.whenStable();
    httpMock
      .expectOne({ method: 'GET', url: POLITICA })
      .flush({ title: 'Error', status: 500 }, { status: 500, statusText: 'Error' });
    await fixture.whenStable();

    expect(raiz().textContent).toContain('No pudimos leer cómo cobra la recepción');
  });
});
