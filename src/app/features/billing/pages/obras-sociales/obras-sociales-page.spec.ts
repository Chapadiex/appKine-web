import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';
import { ObrasSocialesPage } from './obras-sociales-page';

const SEDE = 3;
const URL = `/api/v1/consultorios/${SEDE}/financiadores/estados-de-cuenta`;

const FILAS = [
  {
    financiadorId: 10,
    financiadorNombre: 'OSDE Sintetica',
    totalPresentado: 10000,
    totalDebitado: 500,
    totalRetenido: 100,
    totalCobrado: 400,
    saldo: 9000,
    sinPresentar: 4200,
    prestacionesSinPresentar: 3,
  },
  {
    financiadorId: 11,
    financiadorNombre: 'Prepaga Ñandú',
    totalPresentado: 2000,
    totalDebitado: 0,
    totalRetenido: 0,
    totalCobrado: 2000,
    saldo: 0,
    sinPresentar: 0,
    prestacionesSinPresentar: 0,
  },
];

/** Quien esta al dia y quien debe: el total adeudado, la marca de cada fila y los filtros. */
describe('ObrasSocialesPage', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ObrasSocialesPage],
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
      consultorioId: SEDE,
      consultorioName: 'Sede Centro',
    });
  });

  afterEach(() => httpMock.verify());

  async function montar(
    respuesta: readonly object[],
  ): Promise<ComponentFixture<ObrasSocialesPage>> {
    const fixture = TestBed.createComponent(ObrasSocialesPage);
    fixture.detectChanges();
    httpMock.expectOne(URL).flush([...respuesta]);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  function texto(fixture: ComponentFixture<ObrasSocialesPage>): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  function filas(fixture: ComponentFixture<ObrasSocialesPage>): number {
    return (fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr').length;
  }

  it(
    'suma lo que deben y marca cada obra social como Debe o Al día',
    async () => {
      const fixture = await montar(FILAS);

      expect(texto(fixture)).toContain('Te deben');
      expect(texto(fixture)).toContain('9.000,00');
      expect(texto(fixture)).toContain('1 de 2');
      const marcas = Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll('tbody .marca-estado'),
      ).map((marca) => marca.textContent?.trim());
      expect(marcas).toEqual(['Debe', 'Al día']);
      expect(texto(fixture)).toContain('3 prestaciones');
      const enlace = (fixture.nativeElement as HTMLElement).querySelector('tbody a');
      expect(enlace?.getAttribute('href')).toBe('/presentaciones/obras-sociales/10');
      await esperarSinViolaciones(fixture.nativeElement);
    },
    TIMEOUT_AXE,
  );

  it('filtra por nombre sin tildes y por estado, y limpia', async () => {
    const fixture = await montar(FILAS);
    const elemento = fixture.nativeElement as HTMLElement;

    const buscar = elemento.querySelector<HTMLInputElement>('#os-buscar')!;
    buscar.value = 'nandu';
    buscar.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(filas(fixture)).toBe(1);
    expect(texto(fixture)).toContain('Prepaga Ñandú');

    buscar.value = '';
    buscar.dispatchEvent(new Event('input'));
    const mostrar = elemento.querySelector<HTMLSelectElement>('#os-mostrar')!;
    mostrar.value = 'deben';
    mostrar.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(filas(fixture)).toBe(1);
    expect(texto(fixture)).toContain('OSDE Sintetica');

    mostrar.value = 'al-dia';
    mostrar.dispatchEvent(new Event('change'));
    buscar.value = 'osde';
    buscar.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(texto(fixture)).toContain('No hay obras sociales con esos filtros');
  });

  it('sin nada presentado muestra el vacío, y un error ofrece reintentar', async () => {
    const vacia = await montar([]);
    expect(texto(vacia)).toContain('Todavía no hay nada presentado');
    vacia.destroy();

    const fixture = TestBed.createComponent(ObrasSocialesPage);
    fixture.detectChanges();
    httpMock.expectOne(URL).flush(null, { status: 500, statusText: 'Error' });
    fixture.detectChanges();
    expect(texto(fixture)).toContain('No pudimos leer las obras sociales');
    const reintentar = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button'),
    ).find((boton) => boton.textContent?.includes('Reintentar'))!;
    reintentar.click();
    httpMock.expectOne(URL).flush(FILAS);
    fixture.detectChanges();
    expect(texto(fixture)).toContain('OSDE Sintetica');
  });
});
