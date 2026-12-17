// The line above a tab's title (its PageHeader) that says where the tab works: the connection,
// with a dot for whether it is connected, and the database (and collection) when the title
// doesn't already name them. Tabs that write somewhere else than they read (a copy, an import, a
// sync) name each side. A side the tab writes to on a read-only connection carries a Read only
// badge, placed first so a narrow panel never cuts it. Also a collection's figures for its header.
import { nodeKey } from '../shared/nodes'
import { Badge, read, Row, StatusDot, Text, type PageStat, type UiNode } from '../ui'
import { children, connections } from './state'

export type Place = {
  connectionId: string
  db?: string
  collection?: string
  /** Names the side when a tab has more than one: "A", "B", "From", "Into". */
  label?: string
  /** The tab writes here, so a read-only connection refuses it. */
  writes?: boolean
}

/** One place as text: `Local dev › shop.orders`, `B: Staging › shop.orders`. Empty names are left out. */
export function placeText(p: Place, name: string): string {
  const db = p.db?.trim()
  const coll = p.collection?.trim()
  const where = db ? ` › ${db}${coll ? `.${coll}` : ''}` : ''
  return `${p.label ? `${p.label}: ` : ''}${name}${where}`
}

export function PlaceLine({ places, detail }: { places: Place[]; detail?: string }): UiNode {
  // One pass over the connections for the whole line, not one per place and per question.
  const byId = new Map((read(connections)?.connections ?? []).map((c) => [c.id, c]))
  const locked = places.filter((p) => p.writes && byId.get(p.connectionId)?.readOnly)
  const text = places.map((p) => placeText(p, byId.get(p.connectionId)?.name ?? 'Connection')).join(' · ')
  // One place: whether its connection is up. Several (a copy, a sync) would need a dot each.
  const only = places.length === 1 ? byId.get(places[0]!.connectionId) : undefined
  return (
    <Row gap="xs" align="center">
      {only ? <StatusDot on={only.connected} label={only.connected ? 'Connected' : 'Not connected'} /> : null}
      {locked.map((p) => (
        <Badge key={`${p.label ?? ''}${p.connectionId}`} tone="warning">{p.label ? `${p.label} read only` : 'Read only'}</Badge>
      ))}
      <Text size="xs" muted truncate>{detail ? `${text} · ${detail}` : text}</Text>
    </Row>
  )
}

/** A collection's figures as the tree last read them (`20,000 docs · 9.6 MB · capped`), as header
 *  chips: none until its database has been opened in the tree. A view's `view on x` is left out,
 *  since its header says it is a view. */
export function collectionStats(ns: { connectionId: string; db: string; collection: string }): PageStat[] {
  const loaded = read(children)[nodeKey([{ kind: 'conn', name: ns.connectionId }, { kind: 'db', name: ns.db }])]
  if (loaded?.status !== 'ok') return []
  const node = loaded.nodes.find((n) => n.label === ns.collection && (n.kind === 'coll' || n.kind === 'timeseries'))
  if (!node?.description) return []
  return node.description.split(' · ').map((part) => {
    const m = /^([\d.,]+)\s+(.+)$/.exec(part)
    return m ? { value: m[1]!, label: m[2]! } : { label: part }
  })
}
