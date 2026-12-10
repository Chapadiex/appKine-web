import { Injector, inject, runInInjectionContext } from '@angular/core';
import { ActivatedRouteSnapshot, Routes } from '@angular/router';

import { ANCHO_AMPLIO, DATA_ANCHO } from '../../core/models/ancho-de-contenido';
import { contextGuard } from '../../core/guards/context.guard';
import { permissionGuard } from '../../core/guards/permission.guard';
import { servicioContratadoGuard } from '../../core/guards/servicio-contratado.guard';
import { PERMISO_PACIENTE_READ } from '../../core/models/permisos';
import { DATA_PRECARGA_DE_DATOS, PrecargaDeDatos } from '../../core/guards/tras-restaurar-sesion';

/**
 * Precarga de la ficha, perezosa: importar `PrecargaDeFicha` de forma estatica metia `PersonApi` y
 * el cliente de personas en el bundle inicial. El chunk baja en paralelo con el de la pantalla.
 */
const precargarFichaPerezosa: PrecargaDeDatos = (ruta: ActivatedRouteSnapshot) => {
  const injector = inject(Injector);
  import('./services/precarga-de-ficha').then((m) =>
    runInInjectionContext(injector, () => m.precargarResumenDeFicha(ruta)),
  );
};

/**
 * Rutas de la feature `person` (padron de personas M07, etapa AKINE-03.01).
 *
 * <p>Se monta bajo `pacientes` desde `app.routes.ts` con `loadChildren`, segun ADR-0004.
 * <b>`authGuard` lo pone la ruta padre.</b>
 *
 * <h2>Por que la URL dice `pacientes` si la pantalla es de personas</h2>
 *
 * <p>Es la unica concesion de la etapa al vocabulario del usuario, y es deliberada: quien busca
 * esta pantalla en el menu la busca como "pacientes", que es como se llama en cualquier centro.
 * Lo que <b>no</b> se concede es el modelo: adentro la pantalla distingue Persona de Paciente en
 * todo momento, y el alta nunca crea un perfil clinico. La URL es una etiqueta; la regla vive en
 * el backend.
 *
 * <h2>`contextGuard` va aca y no es opcional</h2>
 *
 * <p>El padron es de la <b>organizacion</b>, asi que en teoria alcanzaria con tener una elegida.
 * Se exige el contexto completo igual, porque las dos acciones que la pantalla ofrece —dar de
 * alta y editar— evaluan `paciente:manage` <b>con la sede del contexto</b>: sin sede el backend
 * responde 403 y la pantalla quedaria en modo solo-lectura sin poder explicar por que. Es
 * preferible mandar al selector una vez que dejar al recepcionista mirando botones que fallan.
 *
 * <p><b>Todas llevan `permissionGuard(PERMISO_PACIENTE_READ)`</b> (DU-6 / DP-22): desde el contrato
 * 0.80.0 toda lectura de personas exige `paciente:read`, que el staff tiene y el paciente no. Es
 * `paciente:read` y no `paciente:manage`: un guard de gestion dejaria sin poder consultar a quien
 * solo necesita mirar. Las <b>acciones</b> van detras de `*akinePermiso`, que es UX; la autoridad
 * sigue siendo el backend.
 *
 * <p><b>No hay `:orgId` en ninguna URL.</b> La organizacion es la del contexto de trabajo. Un id
 * en la URL seria un segundo lugar desde donde elegir tenant, y el unico que el token acota es el
 * del contexto.
 *
 * <p>Pide <b>ancho amplio</b>: la tabla tiene cinco columnas de datos mas la de acciones, y a
 * 46rem "Activar perfil de paciente" queda detras del scroll horizontal, que para el usuario es
 * lo mismo que no existir.
 */
export const routes: Routes = [
  {
    path: '',
    canActivate: [contextGuard, permissionGuard(PERMISO_PACIENTE_READ)],
    loadComponent: () =>
      import('./pages/padron-de-personas/padron-de-personas-page').then(
        (m) => m.PadronDePersonasPage,
      ),
    title: 'AKINE - Padrón de personas',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },

  // Ficha 360 de una persona (RF-M07-004, AKINE-03.02).
  //
  // `:personaId` y no un id en un query param: es un recurso, y una ficha tiene que poder
  // compartirse por URL. Las tres pantallas de abajo cuelgan de esta por lo mismo.
  //
  // OJO CON EL ORDEN. `app.routes.ts` declara `pacientes/:personaId/cuenta-corriente` ANTES que
  // `pacientes`, porque `loadChildren` se queda con todo `pacientes/**`. Las rutas hermanas de aca
  // -documentos, coberturas, autorizaciones- no tienen ese problema aunque esten declaradas
  // DESPUES: `:personaId` consume un solo segmento y no declara hijos, asi que ante
  // `pacientes/7/documentos` queda un segmento sin consumir, el match falla y el router sigue
  // probando. Es el backtracking del matcher, no la suerte del orden.
  {
    path: ':personaId',
    canActivate: [contextGuard, permissionGuard(PERMISO_PACIENTE_READ)],
    loadComponent: () =>
      import('./pages/ficha-de-persona/ficha-de-persona-page').then((m) => m.FichaDePersonaPage),
    title: 'AKINE - Ficha de la persona',
    // En una carga dura el resumen sale apenas vuelve el refresh, sin esperar a los guards ni a
    // la pantalla (AKINE-LCP). Ver PrecargaDeFicha.
    data: { [DATA_PRECARGA_DE_DATOS]: precargarFichaPerezosa },
  },

  // Datos de la persona (05/12/2026): lo administrativo completo, la historia clinica en datos
  // administrativos y el portal. Salieron del resumen de la ficha, que sólo dice lo que hay que mirar.
  {
    path: ':personaId/datos',
    canActivate: [contextGuard, permissionGuard(PERMISO_PACIENTE_READ)],
    loadComponent: () =>
      import('./pages/datos-de-persona/datos-de-persona-page').then((m) => m.DatosDePersonaPage),
    title: 'AKINE - Datos de la persona',
  },

  // Documentacion administrativa (M25, AKINE-03.02).
  //
  // Pantalla propia y no una seccion de la ficha: subir, reclasificar y dar de baja documentos es
  // un trabajo con su propio formulario, sus propios filtros y su propia paginacion. Meterlo
  // adentro del 360 haria que la pantalla que se abre para mirar sea la misma en la que se carga,
  // y la ficha dejaria de poder leerse de un vistazo.
  //
  // Ancho amplio: la tabla tiene seis columnas de datos mas la de acciones.
  {
    path: ':personaId/documentos',
    canActivate: [contextGuard, permissionGuard(PERMISO_PACIENTE_READ)],
    loadComponent: () =>
      import('./pages/documentos-de-persona/documentos-de-persona-page').then(
        (m) => m.DocumentosDePersonaPage,
      ),
    title: 'AKINE - Documentos de la persona',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },

  // Coberturas del paciente (M08, AKINE-03.04).
  //
  // Cuelga de la ficha y no es una seccion del menu, por lo mismo que la cuenta corriente: sin una
  // persona elegida no hay ninguna consulta que hacer, y una entrada de menu tendria que abrir un
  // buscador de personas adentro -o sea, el padron otra vez, duplicado-.
  //
  // Ancho amplio: la tabla tiene seis columnas de datos mas la de acciones, y a 46rem la vigencia
  // queda detras del scroll horizontal. Es justamente el dato con el que se decide si la cobertura
  // aplica hoy.
  {
    path: ':personaId/coberturas',
    // Es de KINESIOLOGIA: en un centro de solo actividades la API responde 409.
    canActivate: [
      contextGuard,
      permissionGuard(PERMISO_PACIENTE_READ),
      servicioContratadoGuard('KINESIOLOGIA'),
    ],
    loadComponent: () =>
      import('./pages/coberturas-del-paciente/coberturas-del-paciente-page').then(
        (m) => m.CoberturasDelPacientePage,
      ),
    title: 'AKINE - Coberturas del paciente',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },

  // Ordenes medicas, autorizaciones y elegibilidad administrativa (M17, AKINE-03.06).
  //
  // Las tres cosas en una pantalla y no en tres: una autorizacion se pide contra una orden, y la
  // elegibilidad es la consulta que las junta -"que le falta a este paciente para que le atiendan
  // esta practica"-. Separarlas obligaria al mostrador a ir y volver entre pantallas para
  // responder una sola pregunta.
  //
  // Ancho amplio: las dos tablas tienen siete y ocho columnas.
  {
    path: ':personaId/autorizaciones',
    // Es de KINESIOLOGIA: en un centro de solo actividades la API responde 409.
    canActivate: [
      contextGuard,
      permissionGuard(PERMISO_PACIENTE_READ),
      servicioContratadoGuard('KINESIOLOGIA'),
    ],
    loadComponent: () =>
      import('./pages/ordenes-y-autorizaciones/ordenes-y-autorizaciones-page').then(
        (m) => m.OrdenesYAutorizacionesPage,
      ),
    title: 'AKINE - Órdenes y autorizaciones',
    data: { [DATA_ANCHO]: ANCHO_AMPLIO },
  },
];
