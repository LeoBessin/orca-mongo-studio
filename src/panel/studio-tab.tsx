// The button that opens Mongo Studio full size in an editor tab (src/worker/studio-tab.ts), at the
// right of the panel's top tab strip.
import { IconButton, plugin, read, set, type UiNode } from '../ui'
import { inTab, notice } from './state'

/** The button, or null inside the tab itself. */
export function StudioTabButton(): UiNode {
  if (read(inTab)) return null
  return (
    <IconButton
      icon="fullscreen"
      label="Open Mongo Studio in a tab"
      onPress={async () => {
        try {
          await plugin.request('studio.openTab')
        } catch (error) {
          set(notice, { tone: 'danger', text: error instanceof Error ? error.message : String(error) })
        }
      }}
    />
  )
}
