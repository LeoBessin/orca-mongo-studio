// The props of the panel's components (components.tsx, code.tsx), the state's options and the
// values the views pass around. The names and shapes follow Orca's own component catalog, which
// the panel was first written against, so Orca's documentation still describes them; the
// additions are this runtime's: right-click menus, Tabs `actions`, CodeInput and folding.
import type { ComponentChildren } from 'preact'
import type { Menu, TableMenuTarget } from './menu'

/** Anything a view draws. */
export type UiNode = ComponentChildren
export type Disposable = { dispose(): void }
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }

/**
 * Where a keyed atom survives (page.tsx): this page only, the plugin's storage for every run
 * (`plugin`), per workspace (`workspace`), or the plugin's storage under the atom's own key
 * (`storage`), shared with the worker and kept current when it changes there.
 */
export type PersistScope = 'memory' | 'plugin' | 'workspace' | 'storage'
export type AtomOptions<T> = {
  /** Persisted values must be plain JSON; they load before the first render. `storage` values
   *  are stored as they are, so `version` and `migrate` do not apply to them. */
  persist?: PersistScope
  /** Bump when the stored shape changes; `migrate` then receives the older value. */
  version?: number
  migrate?: (stored: JsonValue, fromVersion: number) => T
}

export type Gap = 'none' | 'xs' | 'sm' | 'md' | 'lg'
export type Align = 'start' | 'center' | 'end' | 'stretch'
/** The one colour vocabulary every component shares. */
export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'
export type Size = 'xs' | 'sm' | 'md'
export type Variant = 'solid' | 'outline' | 'ghost'
export type Press = () => unknown
/** Orca's icon names (the same glyphs, icons.tsx), and `fullscreen`, this runtime's own. */
export type IconName =
  | 'activity' | 'bar-chart-3' | 'bell' | 'blocks' | 'book' | 'bot' | 'bug' | 'calendar' | 'cloud' | 'code' | 'database'
  | 'file-text' | 'flag' | 'folder' | 'gauge' | 'globe' | 'hammer' | 'layers' | 'lightbulb' | 'package' | 'plug' | 'puzzle'
  | 'rocket' | 'star' | 'terminal' | 'wrench' | 'zap' | 'add' | 'remove' | 'delete' | 'edit' | 'refresh' | 'search'
  | 'settings' | 'check' | 'close' | 'info' | 'warning' | 'error' | 'open-external' | 'copy' | 'download' | 'upload' | 'play'
  | 'pause' | 'stop' | 'more' | 'expand' | 'collapse' | 'next' | 'filter' | 'branch' | 'file' | 'agent' | 'link'
  | 'fullscreen' | 'braces' | 'server' | 'users' | 'eye' | 'compare' | 'key' | 'shield' | 'network' | 'sliders'

export type WithChildren = { children?: ComponentChildren }
export type Leaf = { children?: never }
/** A fixed-height scroll area, so long content does not push the rest of the panel away. */
export type MaxHeight = 'sm' | 'md' | 'lg' | 'none'

// ---- Layout and text ----

/** Unset `align`: fields, tables and cards fill the width, buttons keep their own. */
export type StackProps = WithChildren & { gap?: Gap; align?: Align }
export type RowProps = WithChildren & { gap?: Gap; align?: Align; justify?: 'start' | 'center' | 'end' | 'between'; wrap?: boolean }
/** Pixels or a whole percent of the parent, such as `'50%'`. */
export type BoxLength = number | `${number}%`
/** A column unless `direction="row"` or `columns` (equal grid columns) is set. */
export type BoxProps = WithChildren & {
  direction?: 'row' | 'column'
  gap?: Gap
  padding?: Gap
  paddingX?: Gap
  paddingY?: Gap
  margin?: Gap
  align?: Align
  justify?: 'start' | 'center' | 'end' | 'between'
  wrap?: boolean
  grow?: boolean
  shrink?: boolean
  width?: BoxLength
  height?: BoxLength
  minWidth?: BoxLength
  minHeight?: BoxLength
  maxWidth?: BoxLength
  maxHeight?: BoxLength
  columns?: 1 | 2 | 3 | 4 | 5 | 6
  scroll?: 'x' | 'y' | 'both'
  border?: boolean | Tone
  radius?: 'none' | 'sm' | 'md' | 'lg' | 'full'
  background?: 'none' | 'muted' | 'card' | Tone
}
export type GridProps = WithChildren & { columns?: 1 | 2 | 3 | 4 | 5 | 6; minItemWidth?: 'xs' | 'sm' | 'md' | 'lg'; gap?: Gap }
export type SeparatorProps = Leaf & { orientation?: 'horizontal' | 'vertical' }
/** A row of controls; arrow keys move between them. */
export type ToolbarProps = WithChildren & { label: string; gap?: Gap }
export type TextProps = WithChildren & { tone?: Tone; muted?: boolean; size?: Size; weight?: 'regular' | 'medium' | 'semibold'; truncate?: boolean }
export type HeadingProps = WithChildren & { level?: 1 | 2 | 3 }
export type CodeProps = WithChildren & { block?: boolean }
export type LinkProps = WithChildren & { href?: string; onPress?: Press }
/** Plain paragraphs. */
export type MarkdownProps = Leaf & { content: string }
/** An image file in the plugin (`media/icon.webp`), never a URL. */
export type ImageProps = Leaf & { src: string; alt: string; size?: 'xs' | 'sm' | 'md' | 'lg' | 'full'; fit?: 'contain' | 'cover'; rounded?: boolean }

// ---- Buttons and badges ----

/** `pressed` makes it a toggle: the chosen option of a Segmented. */
export type ButtonProps = WithChildren & { variant?: Variant; tone?: Tone; size?: Size; icon?: IconName; tooltip?: string; disabled?: boolean; pressed?: boolean; onPress?: Press }
/** One option of a Segmented. */
export type Segment<T extends string = string> = { value: T; label: string; disabled?: boolean }
/** `fill` stretches it across its row in equal parts; otherwise it is as wide as its labels. */
export type SegmentedProps<T extends string = string> = { label: string; value: T; options: readonly Segment<T>[]; onChange: (value: T) => void; fill?: boolean }
export type IconButtonProps = Leaf & {
  icon: IconName
  /** Accessible name, and the tooltip unless `tooltip` is given. */
  label: string
  tooltip?: string
  variant?: Variant
  tone?: Tone
  size?: Size
  disabled?: boolean
  onPress?: Press
}
export type BadgeProps = WithChildren & { tone?: Tone }

// ---- Containers and feedback ----

export type CardProps = WithChildren & { title?: string; description?: string }
export type CalloutProps = WithChildren & { tone?: Tone; title?: string; icon?: IconName }
export type ListProps = WithChildren & { label?: string }
/** With `onPress` the whole row is the press target, so it cannot contain other controls. */
export type ListItemProps = WithChildren & { title?: string; description?: string; icon?: IconName; current?: boolean; disabled?: boolean; onPress?: Press }
export type EmptyStateProps = WithChildren & { title: string; description?: string; icon?: IconName }
/** Keys to press: each alternative a combination, `[['Ctrl', 'click'], ['Shift', 'click']]`. */
export type KeyCombos = readonly (readonly string[])[]
/** A shortcut: its keys and what it does, in a few words. */
export type KeyHint = { keys: KeyCombos; does: string }
/** One gesture of a Tip. */
export type TipLine = KeyHint
/** `from` numbers the keys in the order a fresh Tip presses them; outside a Tip, leave it out. */
export type KeysProps = Leaf & { combos: KeyCombos; from?: number }
/** Shortcuts for the control above, in one quiet line; `note` leads it in plain words. */
export type KeyHintsProps = Leaf & { hints: readonly KeyHint[]; note?: string }
/** How to use what it sits under, as key chips and a few words each. `id` names it, so it
 *  animates only the first time it shows in a panel run; `onDismiss` adds Got it. */
/**
 * A card around one part of a tab (its query, its results). Its head holds a small `title`, a
 * `count` beside it and `actions` on the right; `footer` stays in view at the bottom of the panel
 * while the body scrolls under it. `label` names it for assistive technology.
 */
export type SectionProps = WithChildren & { label: string; title?: string; count?: string; actions?: UiNode; footer?: UiNode }
/** Buttons that belong together, drawn as one strip; `label` names the group. */
export type ButtonGroupProps = WithChildren & { label: string }
/** One figure of a StatGrid: `value` drawn large with its `unit` beside it, a `detail` line under
 *  it, and `trend`, its last readings oldest first, as a line along its foot. */
export type StatTile = { label: string; value: string; unit?: string; detail?: string; tone?: 'success' | 'warning' | 'danger'; trend?: readonly number[] }
/** A tab's main figures as tiles, as many to a row as fit. */
export type StatGridProps = Leaf & { label: string; items: readonly StatTile[] }
/** One part of a Meter, coloured as values of its kind are. */
export type MeterSegment = { label: string; value: number; kind: ValueKind }
/** Parts of a whole as one bar, each part's share in a legend under it. `total` is the whole
 *  when the parts don't add up to it (a field missing from some documents). */
export type MeterProps = Leaf & { label: string; segments: readonly MeterSegment[]; total?: number }
/** What can't be undone (clear, drop), in a red-edged card at the bottom of a tab. */
export type DangerZoneProps = WithChildren & { label?: string }
/** One action of a DangerZone: what it does, its button, and its confirmation (children) under it. */
export type DangerActionProps = WithChildren & { title: string; description: string; action: UiNode }
/** One step of a Steps chain: its `title` (a pipeline stage's operator), a short `summary` of its
 *  value, whether it is `on`, an `error` that marks it, and a `note` under it (its preview's flow). */
export type StepItem = { key: string; title: string; summary?: string; on?: boolean; error?: string; note?: string }
/**
 * Steps as numbered cards on a rail, one after the other (a pipeline's stages). Pressing a card
 * selects it, and the selected card holds `children`, its editor. With `onToggle`, each card has a
 * switch that turns it on or off. `footer` is a last, dashed slot at the end of the rail (Add a
 * stage).
 */
export type StepsProps = WithChildren & {
  label: string
  items: readonly StepItem[]
  selected?: string
  emptyText?: string
  footer?: UiNode
  onSelect?: (key: string) => void
  onToggle?: (key: string, on: boolean) => void
}
/** Collapsibles with icons as the rows of one rounded list, as a settings page groups them. */
export type SettingsGroupProps = WithChildren & { label: string }
/** One step of a Waterfall: how it went and how long it took. A skipped step has no bar. */
export type WaterfallStep = { key: string; title: string; detail?: string; status: 'ok' | 'warning' | 'failed' | 'skipped'; ms?: number }
/** Steps run one after the other, each a bar on a shared timeline, so the slow one stands out. */
export type WaterfallProps = Leaf & { label: string; steps: readonly WaterfallStep[] }
/** A figure in a PageHeader: `20,000` `docs`; a label alone (`capped`) is a fact without one. */
export type PageStat = { value?: string; label: string }
/**
 * The top of a tab: what it is (`icon` in a tile, `title`), where it works (`place`, above the
 * title), its figures (`stats`) with any badges (children) beside them, and its own actions on
 * the right (refresh, close).
 */
export type PageHeaderProps = WithChildren & { icon: IconName; title: string; place?: UiNode; stats?: readonly PageStat[]; actions?: UiNode }
/** Connected or not, as a dot; `label` names it for assistive technology and as its tooltip. */
export type StatusDotProps = Leaf & { on: boolean; label: string }
export type TipProps = Leaf & { id: string; label: string; title: string; lines: readonly TipLine[]; onDismiss?: Press }
export type KeyValueItem = { label: string; value: string | number | boolean | null; tone?: Tone; code?: boolean }
export type KeyValueProps = Leaf & { label?: string; items: readonly KeyValueItem[] }
/** A placeholder while content loads; `label` names it for screen readers. */
export type SkeletonProps = Leaf & { shape?: 'text' | 'block' | 'circle'; lines?: number; label?: string }
export type ProgressProps = Leaf & { label: string; labelHidden?: boolean; value?: number }
export type SpinnerProps = Leaf & { label: string; labelHidden?: boolean }
/** How a relative time reads: `long` "5 minutes ago", `short` "5m ago", `duration` "5m". */
export type RelativeTimeFormat = 'long' | 'short' | 'duration'
/** A time kept current ("5m ago"). */
export type RelativeTimeProps = Leaf & { at: number; format?: RelativeTimeFormat; tone?: Tone; muted?: boolean }

// ---- Form controls ----
// A control keeps what the person types: `defaultValue` seeds it, a changed `value` replaces it
// (an echo of what was typed does not), and `value` without `onChange` is read-only.

export type InputProps = Leaf & {
  label: string
  labelHidden?: boolean
  value?: string
  defaultValue?: string
  placeholder?: string
  type?: 'text' | 'search' | 'password'
  maxLength?: number
  invalid?: boolean
  disabled?: boolean
  onChange?: (value: string) => void
  onSubmit?: (value: string) => void
}
export type TextareaProps = Leaf & {
  label: string
  labelHidden?: boolean
  value?: string
  defaultValue?: string
  placeholder?: string
  /** Visible lines. */
  rows?: number
  maxLength?: number
  invalid?: boolean
  disabled?: boolean
  onChange?: (value: string) => void
  /** Cmd+Enter (Ctrl+Enter off macOS). */
  onSubmit?: (value: string) => void
}
export type SwitchProps = Leaf & { label: string; checked?: boolean; defaultChecked?: boolean; disabled?: boolean; onChange?: (checked: boolean) => void }
export type CheckboxProps = Leaf & { label: string; description?: string; checked?: boolean; defaultChecked?: boolean; disabled?: boolean; onChange?: (checked: boolean) => void }
export type SelectProps = Leaf & {
  label: string
  labelHidden?: boolean
  value?: string
  defaultValue?: string
  placeholder?: string
  options: readonly { value: string; label: string; disabled?: boolean }[]
  disabled?: boolean
  onChange?: (value: string) => void
}
export type RadioOption = { value: string; label: string; description?: string; disabled?: boolean }
export type RadioGroupProps = Leaf & {
  label: string
  labelHidden?: boolean
  value?: string
  defaultValue?: string
  options: readonly RadioOption[]
  orientation?: 'vertical' | 'horizontal'
  disabled?: boolean
  onChange?: (value: string) => void
}
export type SliderProps = Leaf & {
  label: string
  labelHidden?: boolean
  value?: number
  defaultValue?: number
  min?: number
  max?: number
  step?: number
  showValue?: boolean
  disabled?: boolean
  onChange?: (value: number) => void
}
/** A label, description and error around any controls. */
/** `hints` are the control's shortcuts, under it while there is no `error`. */
export type FieldProps = WithChildren & { label: string; description?: string; error?: string; hints?: readonly KeyHint[]; required?: boolean }

// ---- Tabs and Collapsible ----

/** Holds only `Tab`; the selected tab's children are drawn. `actions` sit at the right of the
 *  strip; `menu` is a tab's right-click menu. */
export type TabsProps = WithChildren & {
  label: string
  value?: string
  defaultValue?: string
  onChange?: (value: string) => void
  actions?: ComponentChildren
  menu?: (tab: { value: string }) => Menu
}
export type TabProps = WithChildren & { value: string; label: string; icon?: IconName; disabled?: boolean }
/** With `icon`, it draws as a row (in a SettingsGroup): the icon in a tile, its title and
 *  description, and the chevron at the end. */
export type CollapsibleProps = WithChildren & {
  title: string
  description?: string
  icon?: IconName
  open?: boolean
  defaultOpen?: boolean
  disabled?: boolean
  onChange?: (open: boolean) => void
}

// ---- Table and Tree ----

export type TableColumn = {
  /** Names the cell in each row's `cells`. */
  key: string
  label: string
  align?: 'start' | 'center' | 'end'
  width?: 'auto' | 'xs' | 'sm' | 'md' | 'lg'
  /** An `auto` column's floor, so it keeps room when narrow. */
  minWidth?: 'auto' | 'xs' | 'sm' | 'md'
  /** Drop the column while the table is narrower than `sm` (360px) or `md` (480px). */
  hideBelow?: 'sm' | 'md'
  sortable?: boolean
}
export type RelativeTimeCell = { type: 'relative'; at: number; format?: RelativeTimeFormat }
/** What a value is, for its colour where it is shown (a table cell, a tree field): each kind
 *  takes a syntax colour, so a value looks as it does in the code views. */
export type ValueKind = 'string' | 'number' | 'id' | 'date' | 'bool' | 'null' | 'array' | 'object' | 'binary' | 'other'
/** A value as text, coloured by its kind; `title`, its tooltip, is the whole value when the text
 *  is short of it. An `id` is cut from its start when it doesn't fit: the end is where ObjectIds
 *  made together differ. */
export type ValueCell = { type: 'value'; text: string; kind: ValueKind; title?: string }
export type TableCell = string | number | boolean | null | RelativeTimeCell | ValueCell
export type TableRow = { key: string; cells: Record<string, TableCell>; disabled?: boolean }
export type TableSort = { column: string; direction: 'asc' | 'desc' }
/**
 * Rows scroll inside the table and only those in view are drawn. Sorting is the view's: the table
 * reports `onSortChange` and draws the rows in the order given. With `hasMore`, scrolling near the
 * last row calls `onLoadMore` once per length of `rows`. `menu` is the right-click menu of a cell,
 * a row or a column header.
 */
export type TableProps = Leaf & {
  label: string
  columns: readonly TableColumn[]
  rows: readonly TableRow[]
  sort?: TableSort
  selectionMode?: 'none' | 'single' | 'multiple'
  selected?: readonly string[]
  defaultSelected?: readonly string[]
  hasMore?: boolean
  loading?: boolean
  emptyText?: string
  maxHeight?: MaxHeight
  onSortChange?: (sort: TableSort) => void
  onSelectionChange?: (selection: { keys: string[] }) => void
  /** Enter or a double click on a row. */
  onRowAction?: (row: { key: string }) => void
  onLoadMore?: () => void
  menu?: (target: TableMenuTarget) => Menu
}
export type TreeIconTone = 'accent' | 'blue' | 'violet' | 'amber' | 'orange' | 'pink'
export type TreeItem = {
  key: string
  label: string
  description?: string
  icon?: IconName
  /** The icon's colour, so kinds of items tell apart at a glance. */
  iconTone?: TreeIconTone
  /** A dot in place of the icon, for whether the item is up (a connection). */
  status?: { on: boolean; label: string }
  /** Short marks after the label (`PROD`, `view`, `capped`), each in a tone. */
  tags?: readonly { label: string; tone?: 'neutral' | 'success' | 'warning' | 'danger' }[]
  /** A row that heads the items under it (a group): small capitals, its count on the right. */
  heading?: boolean
  /** A field: its name and its value drawn apart, the value coloured by its kind, and `tag` (its
   *  type) at the row's end. `label` stays the item's name for menus and assistive technology. */
  field?: { name: string; value: ValueCell; tag?: string }
  disabled?: boolean
  /** Children exist but are not loaded: expanding shows a loading row and calls `onToggle`. */
  hasChildren?: boolean
  children?: readonly TreeItem[]
}
/** Arrow keys move, expand and collapse; Enter calls `onAction`. Keys are unique across levels.
 *  `menu` is an item's right-click menu. */
export type TreeProps = Leaf & {
  label: string
  items: readonly TreeItem[]
  selected?: string
  defaultSelected?: string
  /** Open items, when the view keeps them (update it from `onToggle`). */
  expanded?: readonly string[]
  defaultExpanded?: readonly string[]
  maxHeight?: MaxHeight
  onSelect?: (item: { key: string }) => void
  onToggle?: (item: { key: string; expanded: boolean }) => void
  onAction?: (item: { key: string }) => void
  menu?: (item: { key: string }) => Menu
}

// ---- Code ----

/** Read-only code, highlighted, with arrays and objects that fold. */
export type CodeViewProps = Leaf & { code: string; language?: string; label?: string; lineNumbers?: boolean; wrap?: boolean; maxHeight?: MaxHeight }
/** `quoted` is what the completion inserts inside a string (`$total` where `'$total'` is its
 *  `insert`); with one, it is offered there too, where `quotes` hides the others. */
export type CodeCompletion = { label: string; detail?: string; insert?: string; quoted?: string; kind?: 'field' | 'operator' | 'function' | 'keyword' | 'value' }
export type CodeDiagnostic = { from: number; to: number; message: string; tone?: 'danger' | 'warning' }
/** An editable code field: highlighting, suggestions, diagnostics underlined. One row submits on
 *  Enter; more rows on Cmd/Ctrl+Enter. */
export type CodeInputProps = Leaf & {
  label: string
  labelHidden?: boolean
  value?: string
  defaultValue?: string
  placeholder?: string
  invalid?: boolean
  disabled?: boolean
  language?: string
  rows?: number
  maxRows?: number
  completions?: readonly CodeCompletion[]
  /** Characters a suggested word may hold besides letters and digits; default `_$.`. */
  wordChars?: string
  /** Quotes that start a string, inside which only completions with a `quoted` text are suggested
   *  as you type (any, with Ctrl+Space). */
  quotes?: string
  diagnostics?: readonly CodeDiagnostic[]
  /** Line numbers in a gutter, for a field long enough that a problem names its line. */
  lineNumbers?: boolean
  /** Arrays and objects fold from the gutter, as in CodeView. */
  fold?: boolean
  onChange?: (value: string) => void
  onSubmit?: (value: string) => void
}
