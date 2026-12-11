import { Browser, Page, test } from '@playwright/test';

import {
  CentroPropio,
  cerrarCentroPropio,
  expect,
  sembrarCentroPropio,
} from './support/centro-propio';
import { ApiAkine, deAUnLogin, uriDeProblema } from './support/sembrado';
import { ingresarPorPantalla } from './support/akine';

/**
 * E2E de la Suscripción por rol, contra el backend real (correcciones de la demo, 10/12/2026).
 *
 * <p>`GET .../subscription` exige `tenant:read` (`AuthorizationGuard.requireOrgAdmin`), que la
 * PROFESIONAL no tiene por base. La web le ofrecía igual la entrada del menú, la tarjeta de
 * Organización y la ruta, y la pantalla terminaba en 403. Lo que se afirma:
 *
 * <ol>
 *   <li>el backend se la niega con `forbidden`, sin depender de la pantalla;</li>
 *   <li>el menú y la tarjeta no se la ofrecen, y por URL termina en `/sin-permiso`;</li>
 *   <li>apenas el centro le marca "Ver los datos y la suscripción del centro" en Permisos por rol,
 *       el backend responde y la web le ofrece la entrada y le abre la pantalla.</li>
 * </ol>
 *
 * <p>Centro propio (`support/centro-propio.ts`): se cambia la plantilla del rol PROFESIONAL.
 */
test.describe.configure({ mode: 'default' });

const PERMISO = 'tenant:read';

interface PlantillaDeRol {
  readonly version: number;
  readonly permisos: readonly { readonly codigo: string; readonly marcado: boolean }[];
}

test.describe('Suscripción por rol contra el backend real', () => {
  let propio: CentroPropio;

  test.beforeAll(async () => {
    test.setTimeout(300_000);
    propio = await sembrarCentroPropio('permisos-org');
  });

  test.afterAll(async () => {
    await cerrarCentroPropio(propio);
  });

  test('sin tenant:read no se le ofrece ni se le abre; otorgado por rol, aparece', async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const { api, profesional, centro } = propio;
    const suscripcion = `/api/v1/organizations/${centro.organizationId}/subscription`;
    const plantilla = `/api/v1/organizations/${centro.organizationId}/roles/PROFESIONAL/plantilla`;

    await esperarForbidden(profesional, suscripcion);

    const sinPermiso = await entrarComoProfesional(browser, propio);
    await expect(enlaceDelMenu(sinPermiso)).toHaveCount(0);
    await irA(sinPermiso, '/organizacion');
    await expect(
      sinPermiso.getByRole('heading', { name: 'Configuración', level: 2 }),
    ).toBeVisible();
    await expect(sinPermiso.getByRole('link', { name: /Ver plan/ })).toHaveCount(0);
    await irA(sinPermiso, '/organizacion/suscripcion');
    await expect(sinPermiso).toHaveURL(/\/sin-permiso$/);
    await sinPermiso.context().close();

    // El centro se lo marca a todo el rol en Permisos por rol.
    const actual = await api.exigir<PlantillaDeRol>('GET', plantilla);
    const marcados = actual.permisos.filter((p) => p.marcado).map((p) => p.codigo);
    await api.exigir('PUT', plantilla, {
      version: actual.version,
      permisos: [...new Set([...marcados, PERMISO])],
    });

    // El MISMO token: el permiso se evalua contra la base.
    const respuesta = await profesional.pedir('GET', suscripcion);
    expect(respuesta.status(), await respuesta.text()).toBe(200);

    const conPermiso = await entrarComoProfesional(browser, propio);
    await expect(enlaceDelMenu(conPermiso)).toHaveCount(1);
    await irA(conPermiso, '/organizacion');
    await expect(conPermiso.getByRole('link', { name: /Ver plan/ })).toBeVisible();
    await irA(conPermiso, '/organizacion/suscripcion');
    await expect(conPermiso).toHaveURL(/\/organizacion\/suscripcion$/);
    await expect(conPermiso.getByRole('heading', { name: 'Suscripción', level: 1 })).toBeVisible();
    await conPermiso.context().close();
  });
});

function enlaceDelMenu(page: Page) {
  return page.getByRole('link', { name: 'Suscripción', includeHidden: true, exact: true });
}

/**
 * Cada ingreso en un contexto de navegador nuevo: los permisos se leen al elegir el centro. Si el
 * ultimo contexto de la cuenta ya es el centro, la web entra sola sin pasar por el selector.
 */
async function entrarComoProfesional(browser: Browser, propio: CentroPropio): Promise<Page> {
  const contexto = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const page = await contexto.newPage();
  await deAUnLogin(async () => {
    await ingresarPorPantalla(page, propio.centro.emailProfesional);
    // El selector, o una pantalla del centro si entro sola; no la raiz, que todavia redirige.
    await page.waitForURL((url) => !url.pathname.startsWith('/auth/') && url.pathname !== '/', {
      timeout: 15_000,
    });
  });
  if (/\/seleccionar-contexto/.test(page.url())) {
    const nombre = propio.centro.nombreCentro.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    await page.getByRole('button', { name: new RegExp(nombre) }).click();
  }
  await expect(page).not.toHaveURL(/\/(auth|seleccionar-contexto)/, { timeout: 15_000 });
  return page;
}

/** Navega dentro de la SPA, sin recargar: la sesion vive en memoria. */
async function irA(page: Page, ruta: string): Promise<void> {
  await page.evaluate((destino) => {
    history.pushState(null, '', destino);
    dispatchEvent(new PopStateEvent('popstate', { state: null }));
  }, ruta);
}

async function esperarForbidden(api: ApiAkine, ruta: string): Promise<void> {
  const respuesta = await api.pedir('GET', ruta);
  expect(respuesta.status(), `GET ${ruta}: ${await respuesta.text()}`).toBe(403);
  expect(((await respuesta.json()) as { type: string }).type).toBe(uriDeProblema('forbidden'));
}
