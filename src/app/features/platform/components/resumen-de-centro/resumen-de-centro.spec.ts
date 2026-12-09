import { ChangeDetectionStrategy, Component, Directive, input, output } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { PlatformOrganizationResponse } from '../../../../api/generated/model/platform-organization-response';
import { ResumenDeCentro } from './resumen-de-centro';
import { SeccionDelPanel } from './resumen-de-centro.model';

/** Bloque falso: no lee nada, solo deja ver qué recibió y emite la sección que se le pida. */
@Directive()
abstract class BloqueFalso {
  readonly centro = input.required<PlatformOrganizationResponse>();
  readonly idDelBloque = input.required<string>();
  readonly irA = output<SeccionDelPanel>();
}

const PLANTILLA = `<button type="button" (click)="irA.emit(seccion)">{{ idDelBloque() }}</button>`;

@Component({
  selector: 'app-resumen-suscripcion',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: PLANTILLA,
})
class SuscripcionFalsa extends BloqueFalso {
  protected readonly seccion = 'suscripcion';
}

@Component({
  selector: 'app-resumen-contratado',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template:
    PLANTILLA + `<button type="button" (click)="irA.emit('suscripcion')">{{ topes() }}</button>`,
})
class ContratadoFalso extends BloqueFalso {
  protected readonly seccion = 'datos';
  protected readonly topes = () => this.idDelBloque().replace('-contratado', '-topes');
}

@Component({
  selector: 'app-resumen-ia',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: PLANTILLA,
})
class IaFalsa extends BloqueFalso {
  protected readonly seccion = 'ia';
}

@Component({
  selector: 'app-resumen-organizacion',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: PLANTILLA,
})
class OrganizacionFalsa extends BloqueFalso {
  protected readonly seccion = 'sedes';
}

describe('ResumenDeCentro', () => {
  let fixture: ComponentFixture<ResumenDeCentro>;
  const html = (): HTMLElement => fixture.nativeElement as HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({ imports: [ResumenDeCentro] });
    TestBed.overrideComponent(ResumenDeCentro, {
      set: {
        imports: [SuscripcionFalsa, ContratadoFalso, IaFalsa, OrganizacionFalsa],
      },
    });
    fixture = TestBed.createComponent(ResumenDeCentro);
    fixture.componentRef.setInput('centro', { id: 12, name: 'Kinesio Norte' });
    await fixture.whenStable();
  });

  it('renderiza los cinco bloques con ids únicos del centro', () => {
    const ids = [...html().querySelectorAll('button')].map((b) => b.textContent);
    expect(ids).toEqual([
      'resumen-12-suscripcion',
      'resumen-12-contratado',
      'resumen-12-topes',
      'resumen-12-ia',
      'resumen-12-organizacion',
    ]);
  });

  it('reenvía la sección que pide cada bloque', () => {
    const secciones: SeccionDelPanel[] = [];
    fixture.componentInstance.irA.subscribe((s) => secciones.push(s));
    html()
      .querySelectorAll('button')
      .forEach((b) => b.click());
    expect(secciones).toEqual(['suscripcion', 'datos', 'suscripcion', 'ia', 'sedes']);
  });
});
