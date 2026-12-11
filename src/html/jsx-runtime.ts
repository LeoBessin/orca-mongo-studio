// `orca/jsx-runtime` for the HTML panel: the panel's JSX (compiled for Orca, `jsxImportSource:
// 'orca'`) becomes Preact elements, with catalog names resolved to this runtime's components.
import { Fragment, jsx as preactJsx } from 'preact/jsx-runtime'
import { resolve } from './orca'

export { Fragment }
export function jsx(type: unknown, props: object, key?: string | number): unknown {
  return preactJsx(resolve(type) as never, props as never, key as never)
}
export const jsxs = jsx
export const jsxDEV = jsx
