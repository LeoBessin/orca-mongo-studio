// The entry of Mongo Studio's panel page, bundled by dev/build.mjs into dist/panel-html.js. The
// sidebar panel loads it from dist/panel.html and the full-size "studio" editor tab
// (src/worker/studio-tab.ts) from dist/studio.html: the same panel, told apart by a meta tag (a
// panel frame has `orca.document` too, so the API can't).
import * as panel from './panel'
import { STUDIO_TAB } from './panel/state'
import { startPage } from './ui/page'

const surface = document.querySelector('meta[name="mongo-studio-surface"]')?.getAttribute('content') === 'studio' ? 'studio' : 'panel'

startPage(panel, document.getElementById('root')!, { surface, studioId: STUDIO_TAB }).then(
  (page) => addEventListener('pagehide', () => page.dispose()),
  (error: unknown) => {
    document.body.textContent = `Mongo Studio could not start: ${error instanceof Error ? error.message : String(error)}`
  }
)
