import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { provideApi } from '../../../api/generated/provide-api';
import { errorInterceptor } from '../../../core/interceptors/error.interceptor';
import { TenantContextStore } from '../../../core/services/tenant-context.store';
import { CobroDelTurno } from './cobro-del-turno';

const SEDE = '/api/v1/consultorios/3';

const turno = (cambios: object = {}): object => ({
  id: 7,
  estado: 'RESERVADO',
  personaId: 12,
  version: 4,
  recepcion: { id: 1, turnoId: 7, estado: 'VALIDADA', version: 2 },
  ofertaNombre: 'Rehabilitación deportiva',
  prepago: {
    estado: 'NO_EXIGIDO',
    concepto: 'COSEGURO',
    importeSugerido: 6000,
    importeTotal: 24000,
    importeCobertura: 18000,
    moneda: 'ARS',
    obligatorio: false,
  },
  ...cambios,
});

/**
 * El cobro del turno, dentro del panel: el importe lo calcula el servidor (particular o coseguro), y
 * con cobertura sin validar no se ofrece cobrar, porque el servidor todavía cotiza como particular.
 */
describe('CobroDelTurno', () => {
  let httpMock: HttpTestingController;
  let cambios: (string | null)[];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CobroDelTurno],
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
    cambios = [];
  });

  afterEach(() => httpMock.verify());

  function montar(leido: object, cobertura = 'OSDE 210'): ComponentFixture<CobroDelTurno> {
    const fixture = TestBed.createComponent(CobroDelTurno);
    fixture.componentRef.setInput('turno', leido);
    fixture.componentRef.setInput('cobertura', cobertura);
    fixture.componentRef.setInput('puedeValidar', true);
    fixture.componentInstance.cambio.subscribe((m) => cambios.push(m));
    fixture.detectChanges();
    return fixture;
  }

  const texto = (fixture: ComponentFixture<CobroDelTurno>): string =>
    (fixture.nativeElement as HTMLElement).textContent ?? '';

  const boton = (fixture: ComponentFixture<CobroDelTurno>, rotulo: string): HTMLButtonElement =>
    [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find(
      (b) => b.textContent?.replace(/\s+/g, ' ').trim() === rotulo,
    ) as HTMLButtonElement;

  it('cobra el coseguro como anticipo atado al turno, con el importe calculado', () => {
    const fixture = montar(turno());
    // La cuenta: costo − obra social = coseguro a pagar.
    const lineas = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll(
        '.cuenta-del-turno__linea, .cuenta-del-turno__total',
      ),
    ].map((linea) =>
      [...linea.children]
        .map((parte) => (parte.textContent ?? '').replace(/\s+/g, ' ').trim())
        .join(' '),
    );
    expect(lineas).toEqual([
      'Costo de la sesión Rehabilitación deportiva $ 24.000',
      'OSDE 210 Lo paga la cobertura − $ 18.000',
      'Coseguro $ 6.000',
    ]);

    boton(fixture, 'Cobrar $ 6.000').click();
    fixture.detectChanges();
    expect(texto(fixture)).toContain('Confirmá el cobro');
    expect(texto(fixture)).toMatch(/Efectivo\s*· entra en la caja de hoy/);
    httpMock.expectNone(`${SEDE}/cobros`);
    boton(fixture, 'Confirmar cobro').click();
    const pedido = httpMock.expectOne(`${SEDE}/cobros`);
    expect(pedido.request.body).toMatchObject({
      personaId: 12,
      turnoId: 7,
      total: 6000,
      anticipo: 6000,
      imputaciones: [],
      medios: [{ medio: 'EFECTIVO', importe: 6000 }],
    });
    pedido.flush({ id: 90 });
    expect(cambios[0]).toMatch(/^Cobro registrado: \$\s6\.000\.$/);
  });

  it('con cobertura sin validar la valida sola al abrir, y relee', () => {
    const fixture = montar(
      turno({
        coberturaId: 46,
        recepcion: { id: 1, turnoId: 7, estado: 'LLEGO', version: 2 },
        prepago: { estado: 'NO_EXIGIDO', concepto: 'PARTICULAR', importeSugerido: 24000 },
      }),
    );
    expect(texto(fixture)).toContain('Validando OSDE 210 para calcular el coseguro');
    expect(boton(fixture, 'Cobrar $ 24.000')).toBeUndefined();

    const pedido = httpMock.expectOne(`${SEDE}/turnos/7/recepcion/validacion`);
    expect(pedido.request.body).toMatchObject({ expectedVersion: 2, coberturaId: 46 });
    pedido.flush({ id: 1, estado: 'VALIDADA' });
    expect(cambios).toEqual([null]);
  });

  it('una recepción observada se revalida una vez al abrir; si sigue observada, cobra como particular', () => {
    const fixture = montar(
      turno({
        coberturaId: 46,
        recepcion: { id: 1, turnoId: 7, estado: 'OBSERVADA', version: 3 },
        prepago: { estado: 'NO_EXIGIDO', concepto: 'PARTICULAR', importeSugerido: 24000 },
      }),
    );
    const pedido = httpMock.expectOne(`${SEDE}/turnos/7/recepcion/validacion`);
    expect(pedido.request.body).toMatchObject({ expectedVersion: 3, coberturaId: 46 });
    pedido.flush({ id: 1, estado: 'OBSERVADA' });
    fixture.detectChanges();

    expect(boton(fixture, 'Cobrar $ 24.000')).toBeDefined();
    httpMock.expectNone(`${SEDE}/turnos/7/recepcion/validacion`);
  });

  it('turno reservado sin cobertura y paciente con obra social: valida con la del paciente', () => {
    const fixture = TestBed.createComponent(CobroDelTurno);
    fixture.componentRef.setInput(
      'turno',
      turno({
        coberturaId: undefined,
        recepcion: { id: 1, turnoId: 7, estado: 'LLEGO', version: 2 },
        prepago: { estado: 'NO_EXIGIDO', concepto: 'PARTICULAR', importeSugerido: 24000 },
      }),
    );
    fixture.componentRef.setInput('cobertura', 'SWISS MEDICAL — SMG02');
    fixture.componentRef.setInput('coberturaDelPaciente', 80);
    fixture.componentRef.setInput('puedeValidar', true);
    fixture.componentInstance.cambio.subscribe((m) => cambios.push(m));
    fixture.detectChanges();

    const pedido = httpMock.expectOne(`${SEDE}/turnos/7/recepcion/validacion`);
    expect(pedido.request.body).toMatchObject({ expectedVersion: 2, coberturaId: 80 });
    pedido.flush({ id: 1, estado: 'VALIDADA' });
    expect(cambios).toEqual([null]);
  });

  it('si la cobertura paga todo, dice que no hay nada para cobrar', () => {
    const fixture = montar(
      turno({
        prepago: {
          estado: 'NO_EXIGIDO',
          concepto: 'COSEGURO',
          importeTotal: 24000,
          importeCobertura: 24000,
          obligatorio: false,
        },
      }),
    );
    expect(texto(fixture)).toContain('No hay nada para cobrar');
    expect(texto(fixture)).toMatch(/Coseguro\s*\$\s0/);
    expect(texto(fixture)).toContain('OSDE 210 cubre esta práctica completa.');
  });

  it('particular: la cuenta dice Particular en $ 0 y el total es el costo', () => {
    const fixture = montar(
      turno({
        prepago: {
          estado: 'NO_EXIGIDO',
          concepto: 'PARTICULAR',
          importeSugerido: 24000,
          importeTotal: 24000,
          moneda: 'ARS',
          obligatorio: false,
        },
      }),
      '',
    );
    expect(texto(fixture)).toMatch(/Particular\s*Sin obra social ni prepaga\s*\$\s0/);
    expect(texto(fixture)).toMatch(/Total a pagar\s*\$\s24\.000/);
  });

  it('con otro medio pide referencia, Modificar vuelve a los campos y Volver sale', () => {
    const fixture = montar(turno());
    const raiz = fixture.nativeElement as HTMLElement;
    let volvio = false;
    fixture.componentInstance.volver.subscribe(() => (volvio = true));

    const medio = raiz.querySelector('#cobro-del-turno-medio') as HTMLSelectElement;
    medio.value = 'TRANSFERENCIA';
    medio.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const referencia = raiz.querySelector('#cobro-del-turno-referencia') as HTMLInputElement;
    referencia.value = '4521';
    referencia.dispatchEvent(new Event('input'));
    const importe = raiz.querySelector('#cobro-del-turno-importe') as HTMLInputElement;
    importe.value = '5000';
    importe.dispatchEvent(new Event('input'));
    importe.dispatchEvent(new Event('blur'));
    fixture.detectChanges();

    boton(fixture, 'Cobrar $ 5.000').click();
    fixture.detectChanges();
    expect(texto(fixture)).toMatch(/Transferencia\s*· ref\. 4521/);
    boton(fixture, 'Modificar').click();
    fixture.detectChanges();
    expect(raiz.querySelector('#cobro-del-turno-importe')).not.toBeNull();

    boton(fixture, 'Volver').click();
    expect(volvio).toBe(true);
  });

  it('con la caja cerrada lo dice y lleva a la caja', () => {
    const fixture = montar(turno());
    boton(fixture, 'Cobrar $ 6.000').click();
    fixture.detectChanges();
    boton(fixture, 'Confirmar cobro').click();
    httpMock
      .expectOne(`${SEDE}/cobros`)
      .flush(
        { type: 'https://akine.app/problems/caja-no-abierta', status: 409 },
        { status: 409, statusText: 'Conflict' },
      );
    fixture.detectChanges();
    expect(texto(fixture)).toContain('La caja de la sede está cerrada');
    expect(texto(fixture)).toContain('Ir a la caja');
  });
});
