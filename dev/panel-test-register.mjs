// Loaded before each panel spec (dev/test-panel.mjs): a browser page in happy-dom, and the hooks
// that load the panel's TypeScript (dev/panel-test-hooks.mjs).
import { register } from 'node:module'
import { GlobalRegistrator } from '@happy-dom/global-registrator'

GlobalRegistrator.register({ url: 'http://localhost/', width: 1200, height: 800 })
// happy-dom computes a style by matching every rule of every stylesheet, and CodeMirror asks on
// each measure: most of a run went there. The tests check no layout, so an element's own style
// answers.
globalThis.getComputedStyle = window.getComputedStyle = (element) => element.style
register('./panel-test-hooks.mjs', import.meta.url)
