import { ChangeDetectionStrategy, Component, inject } from '@angular/core';

import {
  ETIQUETA_PESTANAS_DE_ORGANIZACION,
  pestanasDeOrganizacion,
} from '../../../../core/models/pestanas-de-organizacion';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import { ConfiguracionArcaComponent } from '../../../../shared/components/configuracion-arca/configuracion-arca';
import { Pestanas } from '../../../../shared/components/pestanas/pestanas';

/**
 * Organización → ARCA: los datos con los que el centro factura (contrato 0.223.0). La pantalla
 * es el componente compartido, que la plataforma también usa desde Gestionar.
 */
@Component({
  selector: 'app-arca-page',
  imports: [CabeceraDePagina, Pestanas, Ayuda, ConfiguracionArcaComponent],
  template: `
    <app-cabecera-de-pagina titulo="ARCA">
      <app-ayuda titulo="Sobre esta pantalla">
        <p>
          Cargá los datos con los que el centro emite factura electrónica: CUIT, condición frente al
          IVA y punto de venta.
        </p>
        <p>
          En modo simulado AKINE responde como ARCA y no hace falta certificado. Para facturar de
          verdad, pasá a producción y cargá el certificado que te da ARCA.
        </p>
      </app-ayuda>
      <app-pestanas
        [pestanas]="pestanasDeOrganizacion()"
        [etiqueta]="etiquetaDePestanasDeOrganizacion"
      />
    </app-cabecera-de-pagina>

    @if (tenant.organizationId(); as orgId) {
      <app-configuracion-arca [orgId]="orgId" alcance="centro" />
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ArcaPage {
  protected readonly pestanasDeOrganizacion = pestanasDeOrganizacion(inject(PermissionsStore));
  protected readonly etiquetaDePestanasDeOrganizacion = ETIQUETA_PESTANAS_DE_ORGANIZACION;
  protected readonly tenant = inject(TenantContextStore);
}
