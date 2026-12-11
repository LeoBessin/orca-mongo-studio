// The button that opens Mongo Studio full size in an editor tab (src/worker/studio-tab.ts). Where
// the HTML runtime draws Tabs with `actions` (src/html/), it sits at the right of the top tab
// strip with a fullscreen glyph; Orca's own Tabs hold only Tab and its icons have no fullscreen
// glyph, so the components panel shows it in the Connections toolbar instead.
import { IconButton, plugin, read, set, ui, type IconName, type OrcaNode } from 'orca'
import { inTab, notice } from './state'

/** Whether the top tab strip can hold the button (the HTML runtime's Tabs `actions`). */
export function studioButtonInTabs(): boolean {
  return ui.has('Tabs', 'actions')
}

/** The button, or null inside the tab itself. */
export function StudioTabButton({ icon }: { icon: IconName }): OrcaNode {
  if (read(inTab)) return null
  return (
    <IconButton
      icon={icon}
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
