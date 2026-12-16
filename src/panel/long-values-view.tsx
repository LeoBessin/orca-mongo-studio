// The switch under a code view whose long strings are shortened for display (see
// shortenLongStrings): it says how many, and shows them whole on demand.
import { Box, Switch, Text, type UiNode } from '../ui'

export function LongValues({ count, full, onChange }: { count: number; full: boolean; onChange: (full: boolean) => void }): UiNode {
  if (count === 0) return null
  const n = count.toLocaleString('en-US')
  return (
    <Box gap="xs">
      <Switch label="Show long values in full" checked={full} onChange={onChange} />
      <Text size="xs" muted>
        {full
          ? `${n} long value${count === 1 ? ' is' : 's are'} shown in full.`
          : `${n} long value${count === 1 ? ' is' : 's are'} shortened here. Copy as JSON copies ${count === 1 ? 'it' : 'them'} whole.`}
      </Text>
    </Box>
  )
}
