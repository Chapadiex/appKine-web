import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { ProgresoDeConsultaResponse } from '../../../../api/generated/model/progreso-de-consulta-response';
import {
  CANCELAR_DESDE_MS,
  FRASES_DE_COMPANIA,
  PRIMERA_FRASE,
  SILENCIO_MS,
} from '../../models/espera-del-asistente';
import { AsistenteApi } from '../../services/asistente-api';
import { EsperaDelAsistente } from './espera-del-asistente';

describe('EsperaDelAsistente', () => {
  const api = { progreso: vi.fn() };
  let progreso: ProgresoDeConsultaResponse;

  beforeEach(() => {
    vi.useFakeTimers();
    progreso = { pasos: [], terminada: false };
    api.progreso.mockReset().mockImplementation(() => of(progreso));
  });

  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  function crear() {
    TestBed.configureTestingModule({
      imports: [EsperaDelAsistente],
      providers: [{ provide: AsistenteApi, useValue: api }],
    });
    const fixture = TestBed.createComponent(EsperaDelAsistente);
    fixture.componentRef.setInput('consultorioId', 1);
    fixture.componentRef.setInput('consultaId', 'consulta-1');
    fixture.detectChanges();
    return fixture;
  }

  it('arranca mostrando la primera frase', () => {
    const fixture = crear();

    expect(
      (fixture.nativeElement as HTMLElement).querySelector('.espera__actual')?.textContent,
    ).toContain(PRIMERA_FRASE);
  });

  it('muestra el último paso como actual y los anteriores tildados', () => {
    progreso = { pasos: ['Buscando a Juan', 'Revisando la agenda'], terminada: false };
    const fixture = crear();

    vi.advanceTimersByTime(400);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.espera__paso--hecho')?.textContent).toContain('Buscando a Juan');
    expect(el.querySelector('.espera__actual')?.textContent).toContain('Revisando la agenda');
  });

  it('suma una frase de compañía tras un silencio sin cambios', () => {
    progreso = { pasos: ['Buscando a Juan'], terminada: false };
    const fixture = crear();

    vi.advanceTimersByTime(400);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.espera__compania')).toBeNull();

    vi.advanceTimersByTime(SILENCIO_MS + 250);
    fixture.detectChanges();

    expect(el.querySelector('.espera__compania')?.textContent).toContain(FRASES_DE_COMPANIA[0]);
  });

  it('ofrece dejar de esperar pasado el tiempo y emite cancelar al tocarlo', () => {
    const fixture = crear();
    const cancelado = vi.fn();
    fixture.componentInstance.cancelar.subscribe(cancelado);

    vi.advanceTimersByTime(CANCELAR_DESDE_MS);
    fixture.detectChanges();

    const boton = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '.espera__cancelar',
    );
    expect(boton).not.toBeNull();
    boton?.click();

    expect(cancelado).toHaveBeenCalledTimes(1);
  });
});
