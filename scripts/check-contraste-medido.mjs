/**
 * Verifica que el contraste de color siga midiendose en algun lado.
 *
 * ## Por que existe este gate
 *
 * Las 40 auditorias de axe del repositorio corren bajo jsdom, que no calcula layout. Ahi la regla
 * `color-contrast` no puede decidir y termina en `incomplete`. Una suite que solo mira
 * `violations` queda en verde **sin haber medido nada**, y eso es exactamente lo que este
 * repositorio hizo durante veinte etapas: el `CLAUDE.md` del workspace lo declaraba como hueco
 * abierto —"el contraste de color no esta verificado en ninguna parte"— y nadie lo saldaba.
 *
 * El arnes de jsdom ahora **tolera** ese `incomplete`, y lo tolera con una justificacion escrita
 * que dice donde SI se mide: `e2e/contraste.spec.ts`, en Chromium, con los dos temas. Esa
 * justificacion es una promesa, y una promesa que nadie chequea se vuelve mentira sola. Borrar
 * el spec de contraste, o desconectarlo de `package.json`, o dejarlo corriendo en un solo tema,
 * no romperia ningun test: dejaria las 40 auditorias en verde declarando un contraste que volvio
 * a no medirse. **Esto es lo que impide ese regreso silencioso.**
 *
 * No mide contraste —eso lo hace el navegador—: comprueba que la medicion siga cableada.
 *
 * ## Que exige
 *
 * 1. Que exista `e2e/contraste.spec.ts`.
 * 2. Que `playwright.config.ts` declare un proyecto por tema, claro y oscuro, cada uno con su
 *    `colorScheme`: un contraste que pasa en claro puede fallar en oscuro.
 * 3. Que `package.json` exponga `a11y:contraste` corriendo **los dos** proyectos.
 * 4. Que el arnes de jsdom no tolere mas `incomplete` que los de `color-contrast` y
 *    `label-content-name-mismatch`, y que cada una se siga corriendo en el arnes de Chromium.
 *
 * Se encadena en `npm run test:ci`, detras del gate de cobertura: la suite de jsdom es la que se
 * beneficia de la excusa, asi que es la que tiene que pagar por sostenerla.
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const raizRepo = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const SPEC_DE_CONTRASTE = 'e2e/contraste.spec.ts';
const ARNES_JSDOM = 'src/app/core/testing/axe.ts';
const PROYECTOS = ['contraste-claro', 'contraste-oscuro'];
const ARNES_CHROMIUM = 'e2e/support/contraste.ts';
/** Reglas cuyo `incomplete` jsdom puede tolerar porque el arnes de Chromium las corre. */
const TOLERADAS_CON_COBERTURA = ['color-contrast', 'label-content-name-mismatch'];

const fallas = [];

function leer(rutaRelativa) {
  const ruta = join(raizRepo, rutaRelativa);
  return existsSync(ruta) ? readFileSync(ruta, 'utf8') : null;
}

// 1. El spec que mide -------------------------------------------------------------------------

if (leer(SPEC_DE_CONTRASTE) === null) {
  fallas.push(
    `No existe ${SPEC_DE_CONTRASTE}. Es el UNICO lugar del repositorio donde el contraste se ` +
      'mide con layout real; sin el, el `incomplete` que el arnes de jsdom tolera deja de tener ' +
      'donde cubrirse y las auditorias vuelven a pasar en verde sin medir nada.',
  );
}

// 2. Los dos temas ----------------------------------------------------------------------------

const configPlaywright = leer('playwright.config.ts') ?? '';
for (const proyecto of PROYECTOS) {
  if (!configPlaywright.includes(`name: '${proyecto}'`)) {
    fallas.push(
      `playwright.config.ts no declara el proyecto \`${proyecto}\`. El contraste se audita en ` +
        'los dos temas: el modo oscuro no es una inversion simetrica del claro y un par que ' +
        'pasa en uno puede fallar en el otro.',
    );
  }
}
for (const tema of ['light', 'dark']) {
  if (!configPlaywright.includes(`colorScheme: '${tema}'`)) {
    fallas.push(
      `playwright.config.ts no fija \`colorScheme: '${tema}'\` en ningun proyecto. Sin eso el ` +
        'tema lo decide el sistema operativo del runner, que es justo el dato que no puede ' +
        'quedar al azar.',
    );
  }
}

// 3. El script que lo corre --------------------------------------------------------------------

const paquete = JSON.parse(leer('package.json') ?? '{}');
const comando = paquete.scripts?.['a11y:contraste'];

if (typeof comando !== 'string') {
  fallas.push(
    'package.json no expone el script `a11y:contraste`. Un spec que nadie corre no es un gate.',
  );
} else {
  for (const proyecto of PROYECTOS) {
    if (!comando.includes(proyecto)) {
      fallas.push(
        `El script \`a11y:contraste\` no corre el proyecto \`${proyecto}\`. Auditar un solo tema ` +
          'deja el otro sin medir y el reporte no lo dice.',
      );
    }
  }
}

// 4. El arnes de jsdom no puede tolerar mas que el contraste ------------------------------------

const arnes = leer(ARNES_JSDOM) ?? '';
const bloque = arnes.match(/REGLAS_SIN_VEREDICTO_EN_JSDOM[^=]*=\s*new Map\(\[([\s\S]*?)\]\);/);

if (bloque === null) {
  fallas.push(
    `No se encontro REGLAS_SIN_VEREDICTO_EN_JSDOM en ${ARNES_JSDOM}. Es la lista de reglas cuyo ` +
      '`incomplete` el arnes tolera: sin ella no hay forma de saber que se esta dando por ' +
      'verificado sin verificar.',
  );
} else {
  const toleradas = [...bloque[1].matchAll(/^\s*\[\s*'([a-z0-9-]+)'/gm)].map((m) => m[1]);
  const inesperadas = toleradas.filter((regla) => !TOLERADAS_CON_COBERTURA.includes(regla));

  // Tolerar una regla en jsdom es remitirla a Chromium: si el arnes de Chromium deja de correrla,
  // la remision apunta a un lugar que ya no la mide y la regla queda sin medir en ningun lado.
  const arnesChromium = leer(ARNES_CHROMIUM) ?? '';
  for (const regla of toleradas.filter((r) => TOLERADAS_CON_COBERTURA.includes(r))) {
    if (!arnesChromium.includes(`values: ['${regla}']`)) {
      fallas.push(
        `El arnes de jsdom tolera el incomplete de \`${regla}\` remitiendo a ${ARNES_CHROMIUM}, y ` +
          'ese arnes ya no corre la regla: quedaria sin medir en ningun lado.',
      );
    }
  }

  if (inesperadas.length > 0) {
    fallas.push(
      `El arnes de jsdom tolera reglas sin veredicto que este gate no conoce: ` +
        `${inesperadas.join(', ')}. Cada una es una regla que las auditorias dan por buena sin ` +
        'haberla podido comprobar. Si la incorporacion es deliberada, se actualiza este gate ' +
        'diciendo donde se mide esa regla de verdad.',
    );
  }
}

// 5. Contraste no textual, foco y teclado (AKINE-G-7) ---------------------------------------------
//
// `contraste-no-textual.spec.ts` mide lo que axe no mide: bordes de control y anillo de foco a 3:1
// (WCAG 1.4.11), hover y recorrido por teclado. Corre en los MISMOS dos proyectos de tema; si el
// `testMatch` deja de alcanzarlo, el spec existe y no corre nunca, que es el regreso silencioso que
// este gate existe para impedir.

const SPEC_NO_TEXTUAL = 'e2e/contraste-no-textual.spec.ts';
if (leer(SPEC_NO_TEXTUAL) === null) {
  fallas.push(
    `No existe ${SPEC_NO_TEXTUAL}. Es el unico lugar donde se miden el borde de los controles, el ` +
      'anillo de foco y el recorrido por teclado: axe no tiene regla automatica para ninguno.',
  );
}
const matchers = [...configPlaywright.matchAll(/testMatch:\s*(\/.+?\/)\s*,/g)].map((m) => m[1]);
const alcanzado = matchers.some((literal) => {
  const regex = new RegExp(literal.slice(1, -1));
  return regex.test('contraste-no-textual.spec.ts') && regex.test('contraste.spec.ts');
});
if (matchers.length < PROYECTOS.length || !alcanzado) {
  fallas.push(
    `Los proyectos de contraste no alcanzan a ${SPEC_NO_TEXTUAL} en su \`testMatch\`: el spec ` +
      'existiria y no correria en ningun tema.',
  );
}

// 6. Ningun `outline: none` sin reemplazo ---------------------------------------------------------
//
// Quitar el anillo de foco deja al teclado sin saber donde esta (WCAG 2.4.7). Hay dos excepciones. Una
// es el `main` del layout: es el destino del skip link, tiene `tabindex="-1"` y el Tab no lo
// alcanza nunca, asi que no hay indicador que mostrar. La otra es el select de una pastilla de
// filtro de la agenda: el anillo lo dibuja la pastilla entera con `:focus-within`, y el del select
// quedaria doble adentro. Lo mismo el campo de app-numero-con-pasos (modo tactil): el anillo lo
// dibuja el control entero, con sus botones - y +, por :focus-within. Y la caja de pregunta del
// asistente y el buscador del panel de ayuda (23/11/2026): el recuadro entero lleva el anillo. Y el
// importe de la carga de aranceles (04/12/2026): el recuadro con el signo $ lo dibuja por :focus-within.
// Y cada caso del historial de la evolución del paciente (12/12/2026): es un grupo SVG y el foco lo
// marca el trazo grueso de su barra con `--color-foco`, en `:focus-visible`.

const OUTLINE_PERMITIDO = new Set([
  'src/app/app.css::.contenido:focus',
  'src/app/features/scheduling/pages/agenda/agenda-page.css::.pastilla-filtro select:focus-visible',
  'src/app/shared/components/numero-con-pasos/numero-con-pasos.css::.numero-con-pasos__campo:focus-visible',
  'src/app/features/asistente/components/charla-del-asistente/charla-del-asistente.css::.asistente__caja textarea',
  'src/app/features/manual/panel/panel-de-ayuda.css::.ayuda__buscador input',
  'src/app/features/contracting/pages/carga-de-aranceles/carga-de-aranceles-page.css::.aranceles__importe input:focus-visible',
  'src/app/features/clinical/evolucion/components/historial-completo/historial-completo.css::.historial__caso:focus',
]);

function hojas(directorio) {
  return readdirSync(join(raizRepo, directorio), { withFileTypes: true }).flatMap((entrada) => {
    const ruta = `${directorio}/${entrada.name}`;
    if (entrada.isDirectory()) return ruta.endsWith('api/generated') ? [] : hojas(ruta);
    return entrada.name.endsWith('.css') ? [ruta] : [];
  });
}

for (const hoja of hojas('src')) {
  const css = leer(hoja) ?? '';
  for (const regla of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/outline(-style)?\s*:\s*(none|0)\s*[;}]?/.test(regla[2])) continue;
    const selector = regla[1].replace(/\/\*[\s\S]*?\*\//g, '').trim();
    if (!OUTLINE_PERMITIDO.has(`${hoja}::${selector}`)) {
      fallas.push(
        `${hoja}: \`${selector}\` quita el outline. Sin anillo de foco el teclado no sabe donde ` +
          'esta (WCAG 2.4.7): reemplazalo por el anillo del sistema de diseno o justifica la ' +
          'excepcion en OUTLINE_PERMITIDO.',
      );
    }
  }
}

// ----------------------------------------------------------------------------------------------

if (fallas.length > 0) {
  console.error('\n[contraste:check] El contraste dejo de estar medido:\n');
  for (const falla of fallas) {
    console.error(`  - ${falla}\n`);
  }
  process.exit(1);
}

console.log(
  `[contraste:check] El contraste se mide en ${SPEC_DE_CONTRASTE}, en modo claro y oscuro ` +
    '(`npm run a11y:contraste`), junto con el contraste no textual, el foco y el teclado de ' +
    `${SPEC_NO_TEXTUAL}. El arnes de jsdom solo tolera el incomplete de color-contrast y ` +
    'de label-content-name-mismatch (WCAG 2.5.3), las dos medidas en Chromium.',
);
