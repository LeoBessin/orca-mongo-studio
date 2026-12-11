// A segmented switch: equal segments in one bordered strip, the chosen one filled, as Orca's own
// sidebars draw a choice between a few views. Built from Box and Button, so it looks the same in
// the components panel and the HTML panel; the Toolbar names it and moves between segments with
// the arrow keys.
import { Box, Button, Toolbar, type OrcaNode } from 'orca'

export type Segment<T extends string> = { value: T; label: string }

export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly Segment<T>[]; onChange: (value: T) => void }): OrcaNode {
  const columns = Math.min(6, Math.max(1, options.length)) as 1 | 2 | 3 | 4 | 5 | 6
  return (
    <Toolbar label={label} gap="none">
      <Box grow columns={columns} gap="xs" padding="xs" border radius="md">
        {options.map((o) => (
          <Button key={o.value} size="sm" variant={o.value === value ? 'solid' : 'ghost'} onPress={() => o.value !== value && onChange(o.value)}>
            {o.label}
          </Button>
        ))}
      </Box>
    </Toolbar>
  )
}
