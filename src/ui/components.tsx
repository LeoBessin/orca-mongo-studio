// The panel's components: layout, text, buttons, form controls, Tabs, Collapsible, Table and
// Tree, drawn from Orca's theme (style.ts). Their names and props follow Orca's own component
// catalog, which the panel was first written for; the code components (CodeView, CodeInput) are
// in code.tsx and the right-click menus of Tree, Table and Tabs in menu.tsx.
import type { ComponentChildren, JSX } from 'preact'
import { Component } from 'preact'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type {
  BadgeProps, BoxProps, ButtonGroupProps, ButtonProps, CalloutProps, CardProps, CheckboxProps, CodeProps, DangerActionProps, DangerZoneProps, CollapsibleProps, EmptyStateProps, FieldProps,
  GridProps, HeadingProps, IconButtonProps, ImageProps, InputProps, KeyHintsProps, KeysProps, KeyValueProps, LinkProps, ListItemProps, ListProps,
  MarkdownProps, MeterProps, PageHeaderProps, ProgressProps, RadioGroupProps, RelativeTimeFormat, RelativeTimeProps, RowProps, SelectProps, SeparatorProps,
  SectionProps, SegmentedProps, SettingsGroupProps, SkeletonProps, SliderProps, SpinnerProps, StackProps, StatGridProps, StatusDotProps, StepsProps, SwitchProps, TableCell, TableColumn, TableProps, TabProps, TabsProps, TextareaProps,
  TextProps, TipProps, ToolbarProps, TreeItem, TreeProps, ValueCell, WaterfallProps
} from './types'
import { Icon } from './icons'
import { openExternal } from './services'
import { isMenuKey, openFromKey, openFromMouse, type Menu } from './menu'

type Kids = { children?: ComponentChildren }
const IS_MAC = typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac')
/** The key the panel's shortcuts are held with: ⌘ on a Mac, Ctrl elsewhere (CodeMirror's `Mod`,
 *  and what the Table reads to add a row to a selection). */
export const MOD_KEY = IS_MAC ? '⌘' : 'Ctrl'

const same = (a: unknown, b: unknown): boolean =>
  Object.is(a, b) || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => Object.is(x, b[i])))

/**
 * A control's value: `defaultValue` seeds it, the person's edits change it at
 * once, and a changed `value` from the plugin replaces it (an echo of the edit does not, since it
 * equals what is shown). `value` without `onChange` is read-only.
 */
function useHostValue<T>(value: T | undefined, defaultValue: T | undefined, fallback: T, onChange?: (v: T) => void) {
  const ref = useRef<{ local: T; seen: T | undefined } | null>(null)
  ref.current ??= { local: value ?? defaultValue ?? fallback, seen: value }
  const [, rerender] = useState(0)
  const state = ref.current
  if (value !== undefined && !same(value, state.seen)) {
    state.seen = value
    state.local = value
  }
  return {
    value: state.local,
    readOnly: value !== undefined && !onChange,
    change: (next: T) => {
      if (value !== undefined && !onChange) return
      state.local = next
      rerender((n) => n + 1)
      onChange?.(next)
    }
  }
}

// ---- Layout ----

export function Stack({ gap, align, children }: StackProps & Kids) {
  return <div class="ms-stack" data-gap={gap ?? 'md'} data-align={align ?? 'default'}>{children}</div>
}

export function Row({ gap, align, justify, wrap, children }: RowProps & Kids) {
  return (
    <div class="ms-row" data-gap={gap ?? 'sm'} data-align={align ?? 'center'} data-justify={justify ?? 'start'} data-wrap={wrap ?? false}>
      {children}
    </div>
  )
}

const px = (v: number | string | undefined) => (typeof v === 'number' ? `${v}px` : v)

export function Box(props: BoxProps & Kids) {
  const layout = props.columns ? 'grid' : (props.direction ?? 'column')
  const border = props.border === true ? 'neutral' : props.border === false || props.border === undefined ? 'none' : props.border
  const style: JSX.CSSProperties = {}
  for (const k of ['width', 'height', 'minWidth', 'minHeight', 'maxWidth', 'maxHeight'] as const) {
    if (props[k] !== undefined) (style as Record<string, string | undefined>)[k] = px(props[k])
  }
  return (
    <div
      class={`ms-box${props.scroll ? ' ms-scroll' : ''}`}
      data-layout={layout}
      data-columns={props.columns}
      data-gap={props.gap ?? 'none'}
      data-px={props.paddingX ?? props.padding}
      data-py={props.paddingY ?? props.padding}
      data-margin={props.margin}
      data-align={props.align ?? (layout === 'row' ? 'center' : 'default')}
      data-justify={props.justify ?? 'start'}
      data-wrap={props.wrap ?? false}
      data-grow={props.grow}
      data-shrink={props.shrink}
      data-scroll={props.scroll}
      data-border={border}
      data-radius={props.radius}
      data-bg={props.background}
      style={style}
    >
      {props.children}
    </div>
  )
}

export function Grid({ columns, minItemWidth, gap, children }: GridProps & Kids) {
  return (
    <div class="ms-grid-layout" data-columns={minItemWidth ? undefined : (columns ?? 2)} data-min={minItemWidth} data-gap={gap ?? 'md'}>
      {children}
    </div>
  )
}

export function Separator({ orientation }: SeparatorProps) {
  return <div class="ms-sep" role="separator" data-orientation={orientation ?? 'horizontal'} />
}

const TOOLBAR_FOCUSABLE = 'button:not(:disabled), [role="link"], input:not(:disabled), select:not(:disabled)'

export function Toolbar({ label, gap, children }: ToolbarProps & Kids) {
  return (
    <div
      class="ms-row"
      role="toolbar"
      aria-label={label}
      data-gap={gap ?? 'xs'}
      data-wrap
      data-align="center"
      onKeyDown={(event) => {
        const moves: Record<string, number | 'first' | 'last'> = { ArrowRight: 1, ArrowLeft: -1, Home: 'first', End: 'last' }
        const move = moves[event.key]
        const target = event.target as HTMLElement
        if (move === undefined || target.tagName === 'INPUT' || target.closest('.cm-editor')) return
        const controls = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>(TOOLBAR_FOCUSABLE)]
        const index = controls.indexOf(target)
        if (index === -1) return
        const next = move === 'first' ? 0 : move === 'last' ? controls.length - 1 : (index + move + controls.length) % controls.length
        event.preventDefault()
        controls[next]?.focus()
      }}
    >
      {children}
    </div>
  )
}

// ---- Text ----

export function Text({ tone, muted, size, weight, truncate, children }: TextProps & Kids) {
  return (
    <span
      class="ms-text"
      data-tone={muted ? 'muted' : (tone ?? undefined)}
      data-size={size ?? 'sm'}
      data-weight={weight ?? 'regular'}
      data-truncate={truncate ?? false}
      data-inline="false"
    >
      {children}
    </span>
  )
}

export function Heading({ level, children }: HeadingProps & Kids) {
  if (level === 3) return <h4 class="ms-h3">{children}</h4>
  if (level === 2) return <h3 class="ms-h2">{children}</h3>
  return <h2 class="ms-h1">{children}</h2>
}

export function Code({ block, children }: CodeProps & Kids) {
  return block ? <pre class="ms-pre ms-scroll"><code>{children}</code></pre> : <code class="ms-code">{children}</code>
}

export function Link({ href, onPress, children }: LinkProps & Kids) {
  return (
    <button
      type="button"
      role="link"
      class="ms-link"
      onClick={() => {
        // A refusal (no permission, no `shell` in this frame) goes to the console; the person
        // cancelling is an answer, not an error.
        if (href) void openExternal(href).catch((error: unknown) => console.error('Mongo Studio: could not open the link:', error))
        onPress?.()
      }}
    >
      {children}
    </button>
  )
}

// ---- Buttons ----

type Variant = 'default' | 'secondary' | 'outline' | 'ghost' | 'destructive' | 'destructive-chip'
function buttonVariant(props: { variant?: ButtonProps['variant']; tone?: ButtonProps['tone'] }, fallback: 'outline' | 'ghost'): Variant {
  const variant = props.variant ?? fallback
  if (props.tone === 'danger') return variant === 'solid' ? 'destructive' : 'destructive-chip'
  if (variant === 'solid') return props.tone === 'accent' ? 'default' : 'secondary'
  return variant
}

export function Button(props: ButtonProps & Kids) {
  return (
    <button
      type="button"
      class="ms-btn"
      data-variant={buttonVariant(props, 'outline')}
      data-size={props.size ?? 'sm'}
      disabled={props.disabled}
      aria-pressed={props.pressed}
      title={props.tooltip}
      onClick={() => props.onPress?.()}
    >
      {props.icon ? <Icon name={props.icon} /> : null}
      {props.children}
    </button>
  )
}

/** A choice between a few views of one thing (Table, Tree or JSON): the options side by side on a
 *  sunken track, the chosen one raised. A Toolbar names it and moves between them with the arrow
 *  keys; pressing the chosen one again does nothing. */
export function Segmented<T extends string>({ label, value, options, onChange, fill }: SegmentedProps<T>) {
  return (
    <Toolbar label={label} gap="none">
      <div class="ms-seg" data-fill={fill ?? false}>
        {options.map((o) => (
          <Button key={o.value} size="sm" variant="ghost" pressed={o.value === value} disabled={o.disabled} onPress={() => o.value !== value && onChange(o.value)}>
            {o.label}
          </Button>
        ))}
      </div>
    </Toolbar>
  )
}

export function IconButton(props: IconButtonProps) {
  return (
    <button
      type="button"
      class="ms-btn"
      data-icon-only
      data-variant={props.variant ? buttonVariant(props, 'ghost') : 'ghost'}
      data-size={props.size ?? 'sm'}
      disabled={props.disabled}
      aria-label={props.label}
      title={props.tooltip ?? props.label}
      onClick={() => props.onPress?.()}
    >
      <Icon name={props.icon} />
    </button>
  )
}

export function Badge({ tone, children }: BadgeProps & Kids) {
  switch (tone) {
    case 'accent':
      return <span class="ms-badge" data-variant="default">{children}</span>
    case 'danger':
      return <span class="ms-badge" data-variant="destructive">{children}</span>
    case 'success':
    case 'warning':
      return (
        <span class="ms-badge" data-variant="outline">
          <span class="ms-dot" style={{ background: tone === 'success' ? 'var(--ms-success)' : 'var(--ms-warning)' }} />
          {children}
        </span>
      )
    default:
      return <span class="ms-badge" data-variant="secondary">{children}</span>
  }
}

// ---- Containers ----

/** A tab's header. The title is a heading for assistive technology, drawn by Text. */
export function PageHeader({ icon, title, place, stats, actions, children }: PageHeaderProps & Kids) {
  const kids = flatten(children)
  return (
    <header class="ms-page-header">
      <span class="ms-page-tile" aria-hidden="true"><Icon name={icon} /></span>
      <div class="ms-page-heading">
        {place ? <div class="ms-page-place">{place}</div> : null}
        <div role="heading" aria-level={1} class="ms-page-title">
          <Text size="md" weight="semibold" truncate>{title}</Text>
        </div>
        {stats?.length || kids.length ? (
          <div class="ms-page-chips">
            {(stats ?? []).map((s, i) => (
              <span key={i} class="ms-stat">{s.value ? <b>{s.value}</b> : null}{s.label}</span>
            ))}
            {children}
          </div>
        ) : null}
      </div>
      {actions ? <div class="ms-page-actions">{actions}</div> : null}
    </header>
  )
}

export function Section({ label, title, count, actions, footer, children }: SectionProps & Kids) {
  return (
    <section class="ms-section" aria-label={label}>
      {title || count || actions ? (
        <div class="ms-section-head">
          {title ? <h2 class="ms-section-title">{title}</h2> : null}
          {count ? <span class="ms-section-count">{count}</span> : null}
          {actions ? <div class="ms-section-actions">{actions}</div> : null}
        </div>
      ) : null}
      <div class="ms-section-body">{children}</div>
      {footer ? <div class="ms-section-foot">{footer}</div> : null}
    </section>
  )
}

/** Drawn only when one of its buttons is; inside a Toolbar the arrow keys still go through all. */
export function ButtonGroup({ label, children }: ButtonGroupProps & Kids) {
  if (!flatten(children).length) return null
  return <div class="ms-btn-group" role="group" aria-label={label}>{children}</div>
}

/** A trend as a line across a tile's foot, scaled to its own range. */
function Trend({ values }: { values: readonly number[] }) {
  if (values.length < 2) return null
  const lo = Math.min(...values)
  const span = Math.max(...values) - lo || 1
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 100},${22 - ((v - lo) / span) * 20}`).join(' ')
  return (
    <svg class="ms-trend" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={points} fill="none" vector-effect="non-scaling-stroke" />
    </svg>
  )
}

export function StatGrid({ label, items }: StatGridProps) {
  return (
    <div class="ms-stats" role="list" aria-label={label}>
      {items.map((s) => (
        <div key={s.label} class="ms-stat-tile" role="listitem" data-tone={s.tone}>
          <span class="ms-stat-label">{s.label}</span>
          <span class="ms-stat-value">
            {s.value}
            {s.unit ? <small>{s.unit}</small> : null}
          </span>
          {s.detail ? <span class="ms-stat-detail">{s.detail}</span> : null}
          {s.trend ? <Trend values={s.trend} /> : null}
        </div>
      ))}
    </div>
  )
}

const pct = (part: number, whole: number): number => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0)

export function Meter({ label, segments, total }: MeterProps) {
  const whole = total ?? segments.reduce((n, s) => n + s.value, 0)
  const words = segments.map((s) => `${s.label} ${pct(s.value, whole)}%`).join(', ')
  return (
    <div class="ms-meter-box">
      <div class="ms-meter" role="img" aria-label={`${label}: ${words}`}>
        {segments.map((s) => <span key={s.label} data-kind={s.kind} style={{ width: `${pct(s.value, whole)}%` }} />)}
      </div>
      <ul class="ms-legend" aria-hidden="true">
        {segments.map((s) => (
          <li key={s.label} data-kind={s.kind}>{`${s.label} ${pct(s.value, whole)}%`}</li>
        ))}
      </ul>
    </div>
  )
}

/** Drawn only when it holds an action. */
export function DangerZone({ label, children }: DangerZoneProps & Kids) {
  if (!flatten(children).length) return null
  return (
    <section class="ms-danger" aria-label={label ?? 'Danger zone'}>
      <div class="ms-danger-head"><Icon name="warning" />Danger zone</div>
      {children}
    </section>
  )
}

export function DangerAction({ title, description, action, children }: DangerActionProps & Kids) {
  return (
    <div class="ms-danger-item">
      <div class="ms-danger-row">
        <div class="ms-danger-text">
          <span class="ms-danger-title">{title}</span>
          <span class="ms-danger-desc">{description}</span>
        </div>
        <div class="ms-danger-action">{action}</div>
      </div>
      {flatten(children).length ? <div class="ms-danger-confirm">{children}</div> : null}
    </div>
  )
}

export function Steps({ label, items, selected, emptyText, footer, onSelect, onToggle, children }: StepsProps & Kids) {
  return (
    <ol class="ms-steps" aria-label={label}>
      {items.length === 0 && emptyText ? <li class="ms-steps-empty">{emptyText}</li> : null}
      {items.map((s, i) => {
        const current = s.key === selected
        const on = s.on ?? true
        return (
          <li key={s.key} class="ms-step" data-on={on} data-current={current} data-error={Boolean(s.error)}>
            <div class="ms-step-rail" aria-hidden="true">
              <span class="ms-step-no">{i + 1}</span>
              <span class="ms-step-line" />
            </div>
            <div class="ms-step-card">
              <div class="ms-step-head">
                <button type="button" class="ms-step-select ms-focus" data-key={s.key} aria-current={current ? 'step' : undefined} onClick={() => !current && onSelect?.(s.key)}>
                  <span class="ms-step-title">{s.title}</span>
                  {s.summary ? <span class="ms-step-summary">{s.summary}</span> : null}
                </button>
                {s.error ? <span class="ms-step-error" role="img" aria-label={s.error} title={s.error}><Icon name="warning" /></span> : null}
                {onToggle ? (
                  <button type="button" role="switch" class="ms-switch" aria-checked={on} aria-label={`Stage ${i + 1} ${s.title} on`} onClick={() => onToggle(s.key, !on)} />
                ) : null}
              </div>
              {s.note ? <div class="ms-step-note">{s.note}</div> : null}
              {current && flatten(children).length ? <div class="ms-step-body">{children}</div> : null}
            </div>
          </li>
        )
      })}
      {footer ? (
        <li class="ms-step ms-step-foot">
          <div class="ms-step-rail" aria-hidden="true"><span class="ms-step-no"><Icon name="add" /></span></div>
          <div class="ms-step-card">{footer}</div>
        </li>
      ) : null}
    </ol>
  )
}

export function SettingsGroup({ label, children }: SettingsGroupProps & Kids) {
  return <div class="ms-settings" role="group" aria-label={label}>{children}</div>
}

const STEP_ICONS = { ok: 'check', warning: 'warning', failed: 'error', skipped: 'remove' } as const

export function Waterfall({ label, steps }: WaterfallProps) {
  const total = Math.max(1, steps.reduce((n, s) => n + (s.status === 'skipped' ? 0 : s.ms ?? 0), 0))
  let at = 0
  return (
    <ol class="ms-waterfall" aria-label={label}>
      {steps.map((s) => {
        const ms = s.status === 'skipped' ? 0 : s.ms ?? 0
        const left = (at / total) * 100
        at += ms
        return (
          <li key={s.key} class="ms-wf-step" data-status={s.status}>
            <Icon name={STEP_ICONS[s.status]} class="ms-wf-icon" />
            <span class="ms-wf-text">
              <span class="ms-wf-title">{s.title}</span>
              {s.detail ? <span class="ms-wf-detail">{s.detail}</span> : null}
            </span>
            <span class="ms-wf-track" aria-hidden="true">
              {s.status === 'skipped' ? null : <i style={{ left: `${left}%`, width: `${Math.max((ms / total) * 100, 1.5)}%` }} />}
            </span>
            <span class="ms-wf-ms">{s.status === 'skipped' ? 'skipped' : `${ms} ms`}</span>
          </li>
        )
      })}
    </ol>
  )
}

export function StatusDot({ on, label }: StatusDotProps) {
  return <span class="ms-status-dot" data-on={on} role="img" aria-label={label} title={label} />
}

export function Card({ title, description, children }: CardProps & Kids) {
  return (
    <div class="ms-card">
      {title || description ? (
        <div class="ms-stack" data-gap="xs">
          {title ? <div class="ms-card-title">{title}</div> : null}
          {description ? <div class="ms-card-desc">{description}</div> : null}
        </div>
      ) : null}
      <div class="ms-stack" data-gap="md">{children}</div>
    </div>
  )
}

// A callout without a title is headed by what it reports, never by advice ("Tip", "Caution").
const CALLOUT_TITLE = { neutral: 'Note', accent: 'Note', success: 'Done', warning: 'Warning', danger: 'Error' } as const
const CALLOUT_ICON = { neutral: 'info', accent: 'info', success: 'check', warning: 'warning', danger: 'error' } as const

export function Callout({ tone, title, icon, children }: CalloutProps & Kids) {
  const t = tone ?? 'neutral'
  return (
    <div class="ms-callout" data-tone={t}>
      <div class="ms-callout-title" data-tone={t === 'neutral' ? 'muted' : t}>
        <Icon name={icon ?? CALLOUT_ICON[t]} />
        {title ?? CALLOUT_TITLE[t]}
      </div>
      <div class="ms-callout-body">{children}</div>
    </div>
  )
}

export function List({ label, children }: ListProps & Kids) {
  return <ul class="ms-list" aria-label={label}>{children}</ul>
}

export function ListItem(props: ListItemProps & Kids) {
  const content = (
    <>
      {props.icon ? <Icon name={props.icon} class="ms-muted" /> : null}
      <span class="ms-stack" style={{ flex: 1, gap: '2px' }}>
        {props.title ? <span class="ms-truncate">{props.title}</span> : null}
        {props.description ? <span class="ms-truncate ms-xs ms-muted">{props.description}</span> : null}
        {props.children}
      </span>
    </>
  )
  return (
    <li style={{ minWidth: 0 }}>
      {props.onPress ? (
        <button type="button" class="ms-listitem ms-focus" data-current={props.current ?? false} disabled={props.disabled} onClick={() => props.onPress?.()}>
          {content}
        </button>
      ) : (
        <div class="ms-listitem" data-current={props.current ?? false}>{content}</div>
      )}
    </li>
  )
}

/** Tips that already drew: coming back to a tab shows them still, not animated again. */
const tipsShown = new Set<string>()

export function Tip({ id, label, title, lines, onDismiss }: TipProps) {
  const fresh = useRef(!tipsShown.has(id))
  tipsShown.add(id)
  // Each line's first key, counted across the lines: a fresh tip presses them one after the other.
  const firsts = lines.map((_, i) => lines.slice(0, i).reduce((n, l) => n + l.keys.reduce((m, c) => m + c.length, 0), 0))
  return (
    <aside class="ms-tip" aria-label={label} data-fresh={fresh.current}>
      <div class="ms-tip-head">
        <Icon name="lightbulb" class="ms-tip-icon" />
        <span class="ms-tip-title">{title}</span>
        {onDismiss ? <Button size="xs" variant="outline" onPress={onDismiss}>Got it</Button> : null}
      </div>
      <dl class="ms-tip-lines">
        {lines.map((line, i) => (
          <div key={i} class="ms-tip-line">
            <dt><Keys combos={line.keys} from={firsts[i]} /></dt>
            <dd>{line.does}</dd>
          </div>
        ))}
      </dl>
    </aside>
  )
}

/** Keys as keycaps: the keys of a combination joined by +, alternatives by "or". */
export function Keys({ combos, from }: KeysProps) {
  let n = from ?? 0
  return (
    <span class="ms-keys">
      {combos.map((combo, a) => (
        <span key={a} class="ms-keys-combo">
          {a ? <span class="ms-keys-sep">or</span> : null}
          {combo.map((k, j) => (
            <span key={j} class="ms-keys-combo">
              {j ? <span class="ms-keys-sep">+</span> : null}
              <kbd class="ms-kbd" style={from === undefined ? undefined : { '--i': n++ }}>{k}</kbd>
            </span>
          ))}
        </span>
      ))}
    </span>
  )
}

/** A control's shortcuts as keycaps and a few words each, where a sentence spelled them out
 *  ("Ctrl+Enter or Cmd+Enter runs it"). */
export function KeyHints({ hints, note }: KeyHintsProps) {
  return (
    <div class="ms-hints">
      {note ? <span>{note}</span> : null}
      {hints.map((h, i) => (
        <span key={i} class="ms-hint">
          <Keys combos={h.keys} />
          <span>{h.does}</span>
        </span>
      ))}
    </div>
  )
}

export function EmptyState({ title, description, icon, children }: EmptyStateProps & Kids) {
  const kids = Array.isArray(children) ? children.filter((c) => c != null && c !== false) : children
  return (
    <div class="ms-empty">
      {icon ? <Icon name={icon} /> : null}
      <p style={{ margin: 0, fontWeight: 500 }}>{title}</p>
      {description ? <p class="ms-xs ms-muted" style={{ margin: 0 }}>{description}</p> : null}
      {kids && (!Array.isArray(kids) || kids.length) ? <div class="ms-row" data-gap="sm" data-wrap data-justify="center" style={{ paddingTop: '4px' }}>{kids}</div> : null}
    </div>
  )
}

export function KeyValue({ label, items }: KeyValueProps) {
  return (
    <dl class="ms-kv" aria-label={label}>
      {items.map((item, i) => (
        <div key={i} style={{ display: 'contents' }}>
          <dt>{item.label}</dt>
          <dd data-tone={item.tone} data-code={item.code === true}>
            {item.value === null ? <span class="ms-muted">–</span> : typeof item.value === 'boolean' ? (item.value ? 'Yes' : 'No') : String(item.value)}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function Skeleton({ shape, lines, label }: SkeletonProps) {
  const s = shape ?? 'text'
  const n = s === 'text' ? (lines ?? 3) : 1
  return (
    <div class="ms-skeleton" role="status" aria-label={label ?? 'Loading'}>
      {Array.from({ length: n }, (_, i) => <span key={i} data-shape={s} data-last={i === n - 1 && n > 1} />)}
    </div>
  )
}

export function Progress({ label, labelHidden, value }: ProgressProps) {
  return (
    <div class="ms-stack" data-gap="xs" style={{ gap: '6px' }}>
      {labelHidden ? null : <span class="ms-xs ms-muted">{label}</span>}
      <div class="ms-progress" role="progressbar" aria-label={label} aria-valuenow={value} data-indeterminate={value === undefined || undefined}>
        <div style={value === undefined ? undefined : { width: `${Math.max(0, Math.min(100, value))}%` }} />
      </div>
    </div>
  )
}

export function Spinner({ label, labelHidden }: SpinnerProps) {
  return (
    <span class="ms-spinner" role="status" aria-label={labelHidden ? label : undefined}>
      <Icon name="ms-spinner" class="ms-spin" />
      {labelHidden ? null : <span>{label}</span>}
    </span>
  )
}

/** Plain text with paragraphs: the panel shows no Markdown today, so this stays simple. */
export function Markdown({ content }: MarkdownProps) {
  return (
    <div class="ms-stack" data-gap="sm">
      {content.split(/\n{2,}/).map((p, i) => <p key={i} style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{p}</p>)}
    </div>
  )
}

export function Image({ src, alt, size, fit, rounded }: ImageProps) {
  const width = { xs: '2rem', sm: '4rem', md: '8rem', lg: '16rem', full: '100%' }[size ?? 'md']
  return <img src={`../${src}`} alt={alt} style={{ width, objectFit: fit ?? 'contain', borderRadius: rounded ? 'var(--ms-radius)' : undefined }} />
}

// ---- Relative time ----

function relativeText(at: number, format: RelativeTimeFormat = 'long', now = Date.now()): string {
  const s = Math.max(0, Math.round((now - at) / 1000))
  const units: [number, string, string][] = [[86400, 'd', 'day'], [3600, 'h', 'hour'], [60, 'm', 'minute'], [1, 's', 'second']]
  const [size, short, long] = units.find(([u]) => s >= u) ?? units[3]!
  const n = Math.floor(s / size)
  if (format === 'duration') return `${n}${short}`
  if (format === 'short') return s < 5 ? 'now' : `${n}${short} ago`
  return s < 5 ? 'just now' : `${n} ${long}${n === 1 ? '' : 's'} ago`
}

function useTick(ms: number): void {
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), ms)
    return () => clearInterval(timer)
  }, [ms])
}

export function RelativeTime({ at, format, tone, muted }: RelativeTimeProps) {
  useTick(15000)
  return <span data-tone={muted ? 'muted' : tone}>{relativeText(at, format)}</span>
}

// ---- Form controls ----

function Labelled({ id, label, hidden, children }: { id: string; label: string; hidden?: boolean | undefined } & Kids) {
  return (
    <div class="ms-field">
      {hidden ? null : <label class="ms-label" for={id}>{label}</label>}
      {children}
    </div>
  )
}

export function Field({ label, description, error, hints, required, children }: FieldProps & Kids) {
  const id = useId()
  return (
    <div class="ms-field" role="group" aria-labelledby={`${id}-l`} aria-invalid={error ? true : undefined}>
      <span id={`${id}-l`} class="ms-label">
        {label}
        {required ? <span class="ms-muted"> *</span> : null}
      </span>
      {description ? <span class="ms-field-desc">{description}</span> : null}
      <div class="ms-field-body">{children}</div>
      {error ? <span class="ms-field-error" role="alert">{error}</span> : hints?.length ? <KeyHints hints={hints} /> : null}
    </div>
  )
}

export function Input(props: InputProps) {
  const id = useId()
  const { value, change, readOnly } = useHostValue(props.value, props.defaultValue, '', props.onChange)
  return (
    <Labelled id={id} label={props.label} hidden={props.labelHidden}>
      <input
        id={id}
        class="ms-input"
        type={props.type ?? 'text'}
        value={value}
        readOnly={readOnly}
        placeholder={props.placeholder}
        maxLength={props.maxLength}
        disabled={props.disabled}
        aria-invalid={props.invalid || undefined}
        aria-label={props.labelHidden ? props.label : undefined}
        onInput={(e) => change((e.currentTarget as HTMLInputElement).value)}
        onKeyDown={(e) => {
          if (props.onSubmit && e.key === 'Enter' && !e.isComposing) {
            e.preventDefault()
            props.onSubmit(value)
          }
        }}
      />
    </Labelled>
  )
}

export function Textarea(props: TextareaProps) {
  const id = useId()
  const { value, change, readOnly } = useHostValue(props.value, props.defaultValue, '', props.onChange)
  return (
    <Labelled id={id} label={props.label} hidden={props.labelHidden}>
      <textarea
        id={id}
        class="ms-input"
        value={value}
        rows={props.rows ?? 4}
        readOnly={readOnly}
        placeholder={props.placeholder}
        maxLength={props.maxLength}
        disabled={props.disabled}
        aria-invalid={props.invalid || undefined}
        aria-label={props.labelHidden ? props.label : undefined}
        onInput={(e) => change((e.currentTarget as HTMLTextAreaElement).value)}
        onKeyDown={(e) => {
          if (props.onSubmit && (IS_MAC ? e.metaKey : e.ctrlKey) && e.key === 'Enter' && !e.isComposing) {
            e.preventDefault()
            props.onSubmit(value)
          }
        }}
      />
    </Labelled>
  )
}

export function Select(props: SelectProps) {
  const id = useId()
  const { value, change, readOnly } = useHostValue(props.value, props.defaultValue, '', props.onChange)
  const known = props.options.some((o) => o.value === value)
  return (
    <Labelled id={id} label={props.label} hidden={props.labelHidden}>
      <select
        id={id}
        class="ms-select"
        value={known ? value : ''}
        disabled={props.disabled || readOnly}
        aria-label={props.labelHidden ? props.label : undefined}
        onChange={(e) => change((e.currentTarget as HTMLSelectElement).value)}
      >
        {known ? null : <option value="" disabled>{props.placeholder ?? ''}</option>}
        {props.options.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
      </select>
    </Labelled>
  )
}

export function Switch(props: SwitchProps) {
  const id = useId()
  const { value, change, readOnly } = useHostValue(props.checked, props.defaultChecked, false, props.onChange)
  return (
    <div class="ms-switch-row">
      <label class="ms-label-control" for={id}>{props.label}</label>
      <button id={id} type="button" role="switch" class="ms-switch" aria-checked={value} disabled={props.disabled || readOnly} onClick={() => change(!value)} />
    </div>
  )
}

export function Checkbox(props: CheckboxProps) {
  const id = useId()
  const { value, change, readOnly } = useHostValue(props.checked, props.defaultChecked, false, props.onChange)
  return (
    <div class="ms-check">
      <input id={id} type="checkbox" checked={value} disabled={props.disabled || readOnly} onChange={(e) => change((e.currentTarget as HTMLInputElement).checked)} />
      <div class="ms-stack" style={{ gap: '2px' }}>
        <label class="ms-label-control" for={id}>{props.label}</label>
        {props.description ? <span class="ms-xs ms-muted">{props.description}</span> : null}
      </div>
    </div>
  )
}

export function RadioGroup(props: RadioGroupProps) {
  const id = useId()
  const { value, change, readOnly } = useHostValue(props.value, props.defaultValue, '', props.onChange)
  return (
    <div class="ms-field" role="radiogroup" aria-label={props.label}>
      {props.labelHidden ? null : <span class="ms-label">{props.label}</span>}
      <div class="ms-radios" data-orientation={props.orientation ?? 'vertical'}>
        {props.options.map((o, i) => (
          <div key={o.value} class="ms-check">
            <input
              id={`${id}-${i}`}
              type="radio"
              name={id}
              checked={value === o.value}
              disabled={props.disabled || readOnly || o.disabled}
              onChange={() => change(o.value)}
            />
            <div class="ms-stack" style={{ gap: '2px' }}>
              <label class="ms-label-control" for={`${id}-${i}`}>{o.label}</label>
              {o.description ? <span class="ms-xs ms-muted">{o.description}</span> : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function Slider(props: SliderProps) {
  const min = props.min ?? 0
  const max = Math.max(min, props.max ?? 100)
  const { value, change, readOnly } = useHostValue(props.value, props.defaultValue, min, props.onChange)
  return (
    <div class="ms-stack" data-gap="sm">
      {props.labelHidden && !props.showValue ? null : (
        <div class="ms-row" data-justify="between" data-gap="sm" data-align="center">
          {props.labelHidden ? <span /> : <span class="ms-label">{props.label}</span>}
          {props.showValue ? <span class="ms-xs ms-muted" style={{ fontFamily: 'var(--ms-mono)' }}>{value}</span> : null}
        </div>
      )}
      <input
        type="range"
        min={min}
        max={max}
        step={props.step ?? 1}
        value={value}
        aria-label={props.label}
        disabled={props.disabled || readOnly}
        style={{ accentColor: 'var(--orca-primary)' }}
        onInput={(e) => change(Number((e.currentTarget as HTMLInputElement).value))}
      />
    </div>
  )
}

// ---- Tabs and Collapsible ----

type TabElement = { props: TabProps & Kids }

/** Holds only `Tab`; only the selected tab's children are drawn. `actions` are controls drawn at
 *  the right of the strip, and `menu` is a tab's right-click menu (menu.tsx). */
export function Tabs(props: TabsProps) {
  const tabs = flatten(props.children).filter((c): c is TabElement => typeof c === 'object' && c !== null && (c as { type?: unknown }).type === Tab)
  const first = tabs.find((t) => !t.props.disabled)?.props.value ?? ''
  const { value, change } = useHostValue(props.value, props.defaultValue, first, props.onChange)
  const active = tabs.some((t) => t.props.value === value) ? value : first
  const selected = tabs.find((t) => t.props.value === active)
  return (
    <div class="ms-tabs">
      <div class="ms-tabstrip">
      <div class="ms-tablist ms-scroll" role="tablist" aria-label={props.label}>
        {tabs.map((t) => (
          <button
            key={t.props.value}
            type="button"
            role="tab"
            class="ms-tab"
            data-key={t.props.value}
            aria-selected={t.props.value === active}
            disabled={t.props.disabled}
            title={t.props.label}
            onClick={() => change(t.props.value)}
            onContextMenu={(e) => {
              const menu = props.menu
              if (menu) openFromMouse(e, () => menu({ value: t.props.value }), `${t.props.label} tab`, e.currentTarget as HTMLElement)
            }}
            onKeyDown={(e) => {
              const menu = props.menu
              if (menu) openFromKey(e, () => menu({ value: t.props.value }), `${t.props.label} tab`, e.currentTarget as HTMLElement)
            }}
          >
            {t.props.icon ? <Icon name={t.props.icon} /> : null}
            <span>{t.props.label}</span>
          </button>
        ))}
      </div>
      {props.actions ? <div class="ms-tabactions">{props.actions}</div> : null}
      </div>
      {selected ? (
        <div class="ms-tabpanel" role="tabpanel" key={selected.props.value}>
          {selected.props.children}
        </div>
      ) : null}
    </div>
  )
}

/** Drawn by its Tabs. */
export function Tab(props: TabProps & Kids) {
  return <>{props.children}</>
}

function flatten(children: ComponentChildren): unknown[] {
  if (Array.isArray(children)) return children.flatMap((c) => flatten(c as ComponentChildren))
  return children === null || children === undefined || children === false || children === true ? [] : [children]
}

export function Collapsible(props: CollapsibleProps & Kids) {
  const { value, change, readOnly } = useHostValue(props.open, props.defaultOpen, false, props.onChange)
  return (
    <div class="ms-stack" data-gap="none">
      <button type="button" class="ms-coll-trigger ms-focus" aria-expanded={value} data-row={props.icon ? true : undefined} disabled={props.disabled || readOnly} onClick={() => change(!value)}>
        {props.icon ? <span class="ms-coll-tile"><Icon name={props.icon} /></span> : null}
        <span class="ms-stack" style={{ gap: '2px', minWidth: 0 }}>
          <span class="ms-row" data-gap="xs" data-align="center" style={{ gap: '6px' }}>
            <span class="ms-truncate">{props.title}</span>
            {props.icon ? null : <Icon name="ms-chevron" class="ms-chev" />}
          </span>
          {props.description ? <span class="ms-truncate ms-xs ms-muted" style={{ fontWeight: 400 }}>{props.description}</span> : null}
        </span>
        {props.icon ? <Icon name="ms-chevron" class="ms-chev" /> : null}
      </button>
      {value ? <div class="ms-coll-content">{props.children}</div> : null}
    </div>
  )
}

// ---- Table ----

const ROW_HEIGHT = 32
const LOAD_MORE_THRESHOLD = 10
const MIN_PX = { auto: 96, xs: 64, sm: 96, md: 144 } as const
const WIDTH_PX = { xs: 64, sm: 96, md: 144, lg: 224 } as const

function visibleColumns(columns: readonly TableColumn[], width: number): TableColumn[] {
  return columns.filter((c) => !(c.hideBelow === 'sm' && width < 360) && !(c.hideBelow === 'md' && width < 480))
}

/** A value coloured by its kind; an id is cut from its start (`<bdi>` keeps its own order inside
 *  the right-to-left span that does the cutting). */
function Value({ value }: { value: ValueCell }) {
  return value.kind === 'id' ? (
    <span class="ms-value ms-truncate-start" data-kind="id" title={value.title ?? value.text}><bdi>{value.text}</bdi></span>
  ) : (
    <span class="ms-value ms-truncate" data-kind={value.kind} title={value.title ?? value.text}>{value.text}</span>
  )
}

function CellValue({ value }: { value: TableCell | undefined }) {
  if (value === true) return <Icon name="check" />
  if (typeof value === 'object' && value !== null && value.type === 'value') return <Value value={value} />
  if (typeof value === 'object' && value !== null) return <span class="ms-truncate"><RelativeTime at={value.at} {...(value.format ? { format: value.format } : {})} /></span>
  if (value === false || value === null || value === undefined || value === '') return <span class="ms-muted">{value === false ? '' : '–'}</span>
  return <span class="ms-truncate" title={String(value)}>{String(value)}</span>
}

function nextSelection(mode: 'single' | 'multiple', selected: readonly string[], keys: readonly string[], key: string, toggle: boolean, extend: boolean, anchor: string | null): string[] {
  if (mode === 'single') return toggle && selected.includes(key) ? [] : [key]
  if (extend && anchor !== null) {
    const from = keys.indexOf(anchor)
    const to = keys.indexOf(key)
    if (from !== -1 && to !== -1) return keys.slice(Math.min(from, to), Math.max(from, to) + 1)
  }
  if (toggle) return selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key]
  return [key]
}

/**
 * Rows scroll inside the table and only those in view are drawn. The header row sits in the same
 * scroll area, sticky at the top, so it scrolls sideways with the cells.
 *
 * `menu` is the right-click menu of a cell, a row or a column header.
 * Right-clicking a row outside the selection selects it first, so the menu acts on what is
 * selected. From the keyboard, Left and Right pick the cell whose menu the Menu key opens.
 */
export function Table(props: TableProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(Number.POSITIVE_INFINITY)
  const [view, setView] = useState({ top: 0, height: 384 })
  const mode = props.selectionMode ?? 'none'
  const { rows } = props
  const selection = useHostValue<readonly string[]>(props.selected, props.defaultSelected, [], props.onSelectionChange ? (keys) => props.onSelectionChange?.({ keys: [...keys] }) : undefined)
  const [active, setActive] = useState(0)
  const [activeCol, setActiveCol] = useState(-1)
  // The cell whose menu is open, highlighted until the menu closes.
  const [menuCell, setMenuCell] = useState<{ row: string; col: string } | null>(null)
  const markCell = (row: string, col: string | undefined): (() => void) | undefined => {
    if (col === undefined) return undefined
    const mine = { row, col }
    setMenuCell(mine)
    // Another cell's menu may have opened since: only this one's highlight goes.
    return () => setMenuCell((now) => (now === mine ? null : now))
  }
  const [anchor, setAnchor] = useState<string | null>(null)
  const requestedFor = useRef<string | null>(null)

  useLayoutEffect(() => {
    const root = rootRef.current
    const scroll = scrollRef.current
    if (!root || !scroll) return
    const observer = new ResizeObserver(() => {
      if (root.clientWidth > 0) setWidth(root.clientWidth)
      setView((v) => ({ ...v, height: scroll.clientHeight || v.height }))
    })
    observer.observe(root)
    return () => observer.disconnect()
  }, [])

  const columns = visibleColumns(props.columns, width)
  const template = columns.map((c) => ((c.width ?? 'auto') === 'auto' ? `minmax(${MIN_PX[c.minWidth ?? 'auto']}px,1fr)` : `${WIDTH_PX[c.width as keyof typeof WIDTH_PX]}px`)).join(' ')
  const minWidth = columns.reduce((sum, c) => sum + ((c.width ?? 'auto') === 'auto' ? MIN_PX[c.minWidth ?? 'auto'] : WIDTH_PX[c.width as keyof typeof WIDTH_PX]), 0)
  const showLoading = props.loading === true || (props.hasMore === true && props.onLoadMore !== undefined)
  const count = rows.length + (showLoading ? 1 : 0)
  const first = Math.max(0, Math.floor(view.top / ROW_HEIGHT) - 8)
  const last = Math.min(count - 1, Math.ceil((view.top + view.height) / ROW_HEIGHT) + 8)
  const activeIndex = Math.min(active, Math.max(0, rows.length - 1))
  const activeColumn = props.menu && activeCol >= 0 ? columns[Math.min(activeCol, columns.length - 1)]?.key : undefined
  const keys = rows.map((r) => r.key)
  const signature = `${rows.length}:${rows[0]?.key ?? ''}`

  useEffect(() => {
    if (props.onLoadMore && props.hasMore && !props.loading && last >= rows.length - LOAD_MORE_THRESHOLD && requestedFor.current !== signature) {
      requestedFor.current = signature
      props.onLoadMore()
    }
  })

  const select = (key: string, toggle: boolean, extend: boolean): void => {
    const row = rows.find((r) => r.key === key)
    if (mode === 'none' || !row || row.disabled) return
    selection.change(nextSelection(mode, selection.value, keys, key, toggle, extend, anchor))
    if (!extend) setAnchor(key)
  }
  const act = (key: string): void => {
    if (props.onRowAction && !rows.find((r) => r.key === key)?.disabled) props.onRowAction({ key })
  }
  /** A row's menu, with the row selected first unless it is already part of the selection. */
  const rowMenu = (key: string, index: number, column: string | undefined): (() => Menu) | null => {
    const menu = props.menu
    const row = rows.find((r) => r.key === key)
    if (!menu || !row || row.disabled) return null
    return () => {
      setActive(index)
      if (mode !== 'none' && !selection.value.includes(key)) {
        selection.change([key])
        setAnchor(key)
      }
      return menu(column === undefined ? { row: key } : { row: key, column })
    }
  }
  const scrollTo = (index: number): void => {
    const s = scrollRef.current
    if (!s) return
    const top = index * ROW_HEIGHT
    const headerHeight = ROW_HEIGHT
    if (top < s.scrollTop) s.scrollTop = top
    else if (top + ROW_HEIGHT + headerHeight > s.scrollTop + s.clientHeight) s.scrollTop = top + ROW_HEIGHT + headerHeight - s.clientHeight
  }

  const shown: JSX.Element[] = []
  for (let i = first; i <= last; i++) {
    const row = rows[i]
    if (!row) {
      shown.push(
        <div key="#loading" class="ms-grid-loading" style={{ top: `${i * ROW_HEIGHT}px` }}>
          <Icon name="ms-spinner" class="ms-spin" /> Loading more…
        </div>
      )
      continue
    }
    const isSelected = selection.value.includes(row.key)
    const index = i
    shown.push(
      <div
        key={row.key}
        role="row"
        class="ms-grid-row"
        data-key={row.key}
        aria-selected={mode === 'none' ? undefined : isSelected}
        aria-disabled={row.disabled || undefined}
        data-current={isSelected}
        data-active={index === activeIndex}
        style={{ top: `${index * ROW_HEIGHT}px`, gridTemplateColumns: template }}
        onClick={(e) => {
          setActive(index)
          select(row.key, IS_MAC ? e.metaKey : e.ctrlKey, e.shiftKey)
        }}
        onDblClick={() => act(row.key)}
        onContextMenu={(e) => {
          const cell = (e.target as Element).closest('[data-col]')?.getAttribute('data-col') ?? undefined
          const build = rowMenu(row.key, index, cell)
          if (!build) return
          if (cell !== undefined) setActiveCol(columns.findIndex((c) => c.key === cell))
          rootRef.current?.focus()
          openFromMouse(e, build, 'Row actions', rootRef.current, markCell(row.key, cell))
        }}
      >
        {columns.map((c) => (
          <div key={c.key} role="gridcell" class="ms-grid-td" data-col={c.key} data-active-cell={index === activeIndex && c.key === activeColumn} data-menu-cell={menuCell?.row === row.key && menuCell.col === c.key} data-cell-align={c.align ?? 'start'}>
            <CellValue value={row.cells[c.key]} />
          </div>
        ))}
      </div>
    )
  }

  return (
    <div
      ref={rootRef}
      role="grid"
      class="ms-grid"
      aria-label={props.label}
      aria-rowcount={rows.length + 1}
      aria-multiselectable={mode === 'multiple' || undefined}
      tabIndex={0}
      onKeyDown={(e) => {
        const row = rows[activeIndex]
        if (row && props.menu) {
          const build = rowMenu(row.key, activeIndex, activeColumn)
          const root = e.currentTarget as HTMLElement
          const at = root.querySelector<HTMLElement>('.ms-grid-row[data-active=true] [data-active-cell=true]') ?? root.querySelector<HTMLElement>('.ms-grid-row[data-active=true]') ?? root
          if (build && isMenuKey(e)) {
            openFromKey(e, build, 'Row actions', root, at, markCell(row.key, activeColumn))
            return
          }
          if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && columns.length) {
            e.preventDefault()
            const from = activeColumn === undefined ? -1 : columns.findIndex((c) => c.key === activeColumn)
            const next = Math.min(columns.length - 1, Math.max(0, from + (e.key === 'ArrowRight' ? 1 : -1)))
            setActiveCol(next)
            requestAnimationFrame(() => root.querySelector('.ms-grid-row[data-active=true] [data-active-cell=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
            return
          }
        }
        if (e.key === 'Enter' && row) {
          e.preventDefault()
          act(row.key)
          return
        }
        if (e.key === ' ' && row) {
          e.preventDefault()
          select(row.key, true, false)
          return
        }
        const page = Math.max(1, Math.floor((scrollRef.current?.clientHeight ?? 0) / ROW_HEIGHT) - 1)
        const moves: Record<string, number> = { ArrowDown: activeIndex + 1, ArrowUp: activeIndex - 1, Home: 0, End: rows.length - 1, PageDown: activeIndex + page, PageUp: activeIndex - page }
        const move = moves[e.key]
        if (move === undefined || rows.length === 0) return
        e.preventDefault()
        const next = Math.min(rows.length - 1, Math.max(0, move))
        setActive(next)
        scrollTo(next)
        if (e.shiftKey && rows[next]) select(rows[next].key, false, true)
      }}
    >
      <div
        ref={scrollRef}
        class="ms-grid-scroll ms-scroll"
        data-max-height={props.maxHeight ?? 'md'}
        onScroll={(e) => {
          const s = e.currentTarget as HTMLDivElement
          setView({ top: Math.max(0, s.scrollTop - ROW_HEIGHT), height: s.clientHeight })
        }}
      >
        <div class="ms-grid-inner" style={{ minWidth: `${minWidth}px` }}>
          <div class="ms-grid-head" role="row" style={{ gridTemplateColumns: template }}>
            {columns.map((c) => {
              const direction = props.sort?.column === c.key ? props.sort.direction : null
              return (
                <div
                  key={c.key}
                  role="columnheader"
                  class="ms-grid-th"
                  data-col={c.key}
                  data-cell-align={c.align ?? 'start'}
                  aria-sort={direction === 'asc' ? 'ascending' : direction === 'desc' ? 'descending' : undefined}
                  onContextMenu={(e) => {
                    const menu = props.menu
                    if (!menu) return
                    rootRef.current?.focus()
                    openFromMouse(e, () => menu({ column: c.key }), `${c.label} column`, rootRef.current)
                  }}
                >
                  {c.sortable && props.onSortChange ? (
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => props.onSortChange?.({ column: c.key, direction: props.sort?.column === c.key && props.sort.direction === 'asc' ? 'desc' : 'asc' })}
                    >
                      <span class="ms-truncate" title={c.label}>{c.label}</span>
                      <Icon name={direction === 'asc' ? 'ms-sort-asc' : direction === 'desc' ? 'ms-sort-desc' : 'ms-sort'} />
                    </button>
                  ) : (
                    <span class="ms-truncate" title={c.label}>{c.label}</span>
                  )}
                </div>
              )
            })}
          </div>
          {rows.length === 0 && !showLoading ? (
            <div class="ms-grid-empty">{props.emptyText ?? 'No rows'}</div>
          ) : (
            <div style={{ position: 'relative', height: `${count * ROW_HEIGHT}px` }}>{shown}</div>
          )}
        </div>
      </div>
    </div>
  )
}

// ---- Tree ----

type TreeRow =
  | { kind: 'item'; item: TreeItem; level: number; parent: string | null; expandable: boolean; expanded: boolean }
  | { kind: 'loading'; key: string; level: number }

function visibleTreeRows(items: readonly TreeItem[], expanded: ReadonlySet<string>): TreeRow[] {
  const rows: TreeRow[] = []
  const walk = (list: readonly TreeItem[], level: number, parent: string | null): void => {
    for (const item of list) {
      const expandable = item.hasChildren === true || (item.children?.length ?? 0) > 0
      const isExpanded = expandable && expanded.has(item.key)
      rows.push({ kind: 'item', item, level, parent, expandable, expanded: isExpanded })
      if (!isExpanded) continue
      if (!item.children) rows.push({ kind: 'loading', key: `${item.key}#loading`, level: level + 1 })
      else walk(item.children, level + 1, item.key)
    }
  }
  walk(items, 1, null)
  return rows
}

type ItemRow = Extract<TreeRow, { kind: 'item' }>

/** A WAI-ARIA tree: one tab stop, arrow keys move, expand and collapse, Enter acts. `menu` is an
 *  item's right-click menu: opening it selects the item first, so the menu and what the panel
 *  shows for the selected item are about the same one. */
export function Tree(props: TreeProps) {
  const controlled = props.expanded?.join('\u0000')
  const open = useRef<{ controlled: string | undefined; keys: Set<string> } | null>(null)
  open.current ??= { controlled, keys: new Set(props.expanded ?? props.defaultExpanded ?? []) }
  if (props.expanded && open.current.controlled !== controlled) open.current = { controlled, keys: new Set(props.expanded) }
  const [, rerender] = useState(0)
  const selection = useHostValue(props.selected, props.defaultSelected, '', props.onSelect ? (key) => props.onSelect?.({ key }) : undefined)
  const [focused, setFocused] = useState<string | null>(null)
  const elements = useRef(new Map<string, HTMLElement>())
  const rows = visibleTreeRows(props.items, open.current.keys)
  const items = rows.filter((r): r is ItemRow => r.kind === 'item')
  const tabStop = items.find((r) => r.item.key === (focused ?? selection.value)) ?? items[0]

  const focus = (row: ItemRow | undefined): void => {
    if (!row) return
    setFocused(row.item.key)
    elements.current.get(row.item.key)?.focus()
  }
  const toggle = (row: ItemRow, next: boolean): void => {
    if (!row.expandable || row.expanded === next) return
    const keys = open.current!.keys
    if (next) keys.add(row.item.key)
    else keys.delete(row.item.key)
    rerender((n) => n + 1)
    props.onToggle?.({ key: row.item.key, expanded: next })
  }
  const select = (row: ItemRow): void => {
    if (!row.item.disabled && selection.value !== row.item.key) selection.change(row.item.key)
  }
  const act = (row: ItemRow): void => {
    if (!row.item.disabled) props.onAction?.({ key: row.item.key })
  }
  const menuFor = (row: ItemRow): (() => Menu) | null => {
    const menu = props.menu
    if (!menu || row.item.disabled) return null
    return () => {
      select(row)
      return menu({ key: row.item.key })
    }
  }

  return (
    <div class="ms-tree ms-scroll" role="tree" aria-label={props.label} data-max-height={props.maxHeight ?? 'none'}>
      {rows.map((row) =>
        row.kind === 'loading' ? (
          <div key={row.key} class="ms-tree-loading" style={{ paddingLeft: `${(row.level - 1) * 12 + 28}px` }}>
            <Icon name="ms-spinner" class="ms-spin" /> Loading…
          </div>
        ) : (
          <div
            key={row.item.key}
            ref={(el) => {
              if (el) elements.current.set(row.item.key, el)
              else elements.current.delete(row.item.key)
            }}
            role="treeitem"
            class="ms-treeitem"
            data-key={row.item.key}
            aria-level={row.level}
            aria-expanded={row.expandable ? row.expanded : undefined}
            aria-selected={selection.value === row.item.key}
            aria-disabled={row.item.disabled || undefined}
            tabIndex={row === tabStop ? 0 : -1}
            data-current={selection.value === row.item.key}
            data-heading={row.item.heading || undefined}
            style={{ paddingLeft: `${(row.level - 1) * 12 + 4}px` }}
            onFocus={() => setFocused(row.item.key)}
            onContextMenu={(e) => {
              const build = menuFor(row)
              if (!build) return
              setFocused(row.item.key)
              ;(e.currentTarget as HTMLElement).focus()
              openFromMouse(e, build, row.item.label, e.currentTarget as HTMLElement)
            }}
            onKeyDown={(e) => {
              const menu = menuFor(row)
              if (menu && openFromKey(e, menu, row.item.label, e.currentTarget as HTMLElement)) return
              const index = items.indexOf(row)
              const handlers: Record<string, () => void> = {
                ArrowDown: () => focus(items[index + 1]),
                ArrowUp: () => focus(items[index - 1]),
                Home: () => focus(items[0]),
                End: () => focus(items.at(-1)),
                ArrowRight: () => (row.expanded ? focus(items[index + 1]) : toggle(row, true)),
                ArrowLeft: () => (row.expanded ? toggle(row, false) : focus(items.find((r) => r.item.key === row.parent))),
                Enter: () => act(row),
                ' ': () => select(row)
              }
              const handler = handlers[e.key]
              if (handler) {
                e.preventDefault()
                handler()
              }
            }}
            onClick={() => select(row)}
            onDblClick={() => act(row)}
          >
            <span
              class="ms-tree-twisty"
              data-expanded={row.expanded}
              onClick={(e) => {
                if (row.expandable) {
                  e.stopPropagation()
                  toggle(row, !row.expanded)
                }
              }}
            >
              {row.expandable ? <Icon name="ms-chevron" /> : null}
            </span>
            {row.item.status ? (
              <span class="ms-tree-status"><StatusDot on={row.item.status.on} label={row.item.status.label} /></span>
            ) : row.item.icon ? (
              <Icon name={row.item.icon} {...(row.item.iconTone ? { class: `ms-tone-${row.item.iconTone}` } : {})} />
            ) : null}
            {row.item.field ? (
              <>
                <span class="ms-tree-name">{row.item.field.name}</span>
                <Value value={row.item.field.value} />
                {row.item.field.tag ? <span class="ms-type-tag" data-kind={row.item.field.value.kind}>{row.item.field.tag}</span> : null}
              </>
            ) : (
              <>
                <span class="ms-truncate">{row.item.label}</span>
                {row.item.tags?.map((tag) => <span key={tag.label} class="ms-tree-tag" data-tone={tag.tone ?? 'neutral'}>{tag.label}</span>)}
                {row.item.description ? <span class="ms-tree-desc ms-truncate">{row.item.description}</span> : null}
              </>
            )}
          </div>
        )
      )}
    </div>
  )
}

// ---- Errors ----

/** Keeps the panel usable when one view throws: the error shows where the view was. */
export class ErrorBoundary extends Component<Kids, { error: unknown }> {
  override state = { error: null as unknown }
  static getDerivedStateFromError(error: unknown) {
    return { error }
  }
  override componentDidCatch(error: unknown): void {
    console.error('Mongo Studio panel:', error)
  }
  override render() {
    if (this.state.error) {
      const e = this.state.error
      return (
        <div class="ms-callout" data-tone="danger">
          <div class="ms-callout-title" data-tone="danger"><Icon name="error" /> This view failed</div>
          <div class="ms-callout-body">
            <pre class="ms-pre" style={{ whiteSpace: 'pre-wrap' }}>{e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e)}</pre>
            <button type="button" class="ms-btn" data-variant="outline" data-size="sm" onClick={() => this.setState({ error: null })}>Try again</button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
