import { Page, expect, test } from '@playwright/test';

import { NOMBRE_OFERTA, instalarApiDeTurnos } from './support/agenda-simulada';
import { instalarApiDeContraste } from './support/contraste';
import { abrirAcciones } from './support/filtros';
import {
  FECHA,
  PERSONA_ID,
  auditarBordes,
  auditarHover,
  instalarApiDelRecorrido,
  recorrerConTeclado,
} from './support/no-textual';

/**
 * Contraste NO textual, foco visible, hover y recorrido por teclado (WCAG 1.4.11, 2.1.1, 2.1.2,
 * 2.4.3 y 2.4.7, nivel AA) — AKINE-G-7.
 *
 * <p>Complementa a `contraste.spec.ts`, que mide texto con axe. Lo que esta auditoria mide no lo
 * mide ninguna regla automatica de axe: el contorno de los controles y el anillo de foco contra
 * su fondo (3:1), el texto de cada boton y enlace EN HOVER (4,5:1), y que el Tab recorra la
 * pantalla en el orden del documento, empezando por el skip link y sin trampas. El detalle de la
 * aritmetica esta en `support/no-textual.ts`.
 *
 * <p><b>Pantallas:</b> las del circuito diario de recepcion —login, selector de contexto,
 * agenda, recepcion del dia, cobros y caja—. Los colores viven en una sola capa de tokens, asi
 * que lo que se cubre son los patrones: formulario, barra de marca, tabla con acciones, panel
 * desplegado y grilla de agenda, cada uno en los dos temas (proyectos `contraste-claro` y
 * `contraste-oscuro`).
 *
 * <p><b>Diálogos:</b> AKINE no tiene modales; las confirmaciones son paneles en linea que se
 * despliegan bajo la fila. El criterio de WCAG 2.4.3 para ellos es el mismo: al abrir, el foco
 * va al panel; al cerrar, vuelve al control que lo abrio. Eso tambien se prueba aca.
 *
 * <p>No necesita backend: la API se simula con `route.fulfill`.
 */

/** La primera carga de un chunk lazy en el servidor de desarrollo, con seis workers, pasa los 5 s. */
const LLEGADA = 20_000;

async function auditarPantalla(page: Page, donde: string): Promise<void> {
  await auditarBordes(page, donde);
  await recorrerConTeclado(page, donde);
  await auditarHover(page, donde);
}

test.describe('Contraste no textual, foco y teclado', () => {
  // Pasar el mouse por cada boton y enlace de una pantalla densa lleva mas que el default de 30 s.
  test.describe.configure({ timeout: 90_000 });

  test('login', async ({ page }) => {
    await instalarApiDeContraste(page, { conSesion: false });
    await page.goto('/auth/ingresar');
    await expect(page.getByRole('heading', { name: 'Iniciar sesión', level: 1 })).toBeVisible({
      timeout: LLEGADA,
    });

    await auditarPantalla(page, 'login');
  });

  test('selector de contexto con dos centros', async ({ page }) => {
    await instalarApiDelRecorrido(page, { conContexto: false });
    await page.goto('/seleccionar-contexto');
    await expect(page.getByText('Sede Norte')).toBeVisible({ timeout: LLEGADA });

    await auditarPantalla(page, 'selector de contexto');
  });

  test('busqueda de disponibilidad con una prestacion elegida', async ({ page }) => {
    await instalarApiDeTurnos(page);
    await page.goto('/agenda/disponibilidad');
    await page
      .getByLabel('Práctica', { exact: true })
      .selectOption({ label: `${NOMBRE_OFERTA} · 45 min` });
    await expect(page.getByRole('heading', { name: NOMBRE_OFERTA, level: 2 })).toBeVisible({
      timeout: LLEGADA,
    });

    await auditarPantalla(page, 'busqueda de disponibilidad');
  });

  test('agenda operativa del dia', async ({ page }) => {
    await instalarApiDeTurnos(page);
    await page.goto(`/agenda?fecha=${FECHA}`);
    await expect(page.getByRole('button', { name: /^09:00 a 09:45/ })).toBeVisible({
      timeout: LLEGADA,
    });

    await auditarPantalla(page, 'agenda operativa');
  });

  test('recepcion del dia', async ({ page }) => {
    await instalarApiDelRecorrido(page);
    await page.goto(`/agenda/recepcion?fecha=${FECHA}`);
    await expect(page.getByRole('cell', { name: /^Ibarra, Dario/ })).toBeVisible({
      timeout: LLEGADA,
    });

    await auditarPantalla(page, 'recepcion del dia');
  });

  test('cobros de una persona', async ({ page }) => {
    await instalarApiDelRecorrido(page);
    await page.goto(`/pacientes/${PERSONA_ID}/cuenta-corriente/cobros`);
    await expect(page.getByRole('button', { name: 'Ver el comprobante' })).toBeVisible({
      timeout: LLEGADA,
    });

    await auditarPantalla(page, 'cobros');
  });

  test('caja diaria abierta', async ({ page }) => {
    await instalarApiDelRecorrido(page);
    await page.goto('/caja');
    await expect(page.getByText('Cambio para el dia')).toBeVisible({ timeout: LLEGADA });

    await auditarPantalla(page, 'caja');
  });

  test.describe('paneles en linea: el foco va al panel y vuelve al cerrarlo', () => {
    test('recepcion: Atender como Particular y Cancelar', async ({ page }) => {
      await instalarApiDelRecorrido(page);
      await page.goto(`/agenda/recepcion?fecha=${FECHA}`);

      // Los dos localizadores van acotados a su contenedor y con nombre exacto. Mientras el panel
      // esta montado, su boton de confirmar TAMBIEN se llama "Atender como Particular": un
      // `getByRole` sobre toda la pagina resolvia a dos botones si el `expect` final corria antes
      // del re-render que desmonta el panel, y Playwright corta en el acto por modo estricto, sin
      // reintentar. Era una carrera contra el change detection: fallaba solo en un runner lento.
      const fila = page.getByRole('row').filter({ hasText: 'Ibarra, Dario' });
      const abrir = fila.getByRole('button', { name: 'Atender como Particular', exact: true });
      const panel = page.getByRole('dialog');
      // "Atender como Particular" vive en el menu "⋯" de la fila (decidido el 22/10/2026): elegirlo
      // cierra el menu, y el foco que vuelve al cerrar el panel es el del boton "⋯".
      const menu = fila.getByRole('button', { name: /^Más acciones de / });
      await expect(menu).toBeVisible({ timeout: LLEGADA });
      await abrirAcciones(fila);
      await expect(abrir).toBeVisible();

      await abrir.focus();
      await page.keyboard.press('Enter');
      await expect(panel.getByLabel('Motivo (obligatorio)')).toBeFocused();

      await panel.getByRole('button', { name: 'Cancelar', exact: true }).focus();
      await page.keyboard.press('Enter');
      await expect(panel).toBeHidden();
      await expect(menu).toBeFocused();
    });

    test('caja: detalle del movimiento, Revertir y cerrar', async ({ page }) => {
      await instalarApiDelRecorrido(page);
      await page.goto('/caja');

      // Caja y Movimientos en una pantalla (08/12/2026): el concepto abre el detalle.
      const fila = page.getByRole('button', { name: 'Cambio para el dia', exact: true });
      await fila.focus();
      await page.keyboard.press('Enter');
      const panel = page.getByRole('dialog');
      await panel.getByRole('button', { name: 'Revertir el movimiento' }).focus();
      await page.keyboard.press('Enter');
      await expect(panel.getByLabel('Motivo de la reversión')).toBeFocused();

      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
      await expect(fila).toBeFocused();
    });

    test('cobros: Ver el comprobante y Cerrar el comprobante', async ({ page }) => {
      await instalarApiDelRecorrido(page);
      await page.goto(`/pacientes/${PERSONA_ID}/cuenta-corriente/cobros`);

      await page.getByRole('button', { name: 'Ver el comprobante' }).focus();
      await page.keyboard.press('Enter');
      const cerrar = page.getByRole('button', { name: 'Cerrar el comprobante' });
      await expect(cerrar).toBeFocused();

      await page.keyboard.press('Enter');
      await expect(page.getByRole('button', { name: 'Ver el comprobante' })).toBeFocused();
    });
  });
});
