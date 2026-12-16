// Right-click menus on Tree, Table and Tabs: they open from a right click, the Menu key or
// Shift+F10 when the component is given a `menu` (a function that builds the items when the menu
// opens, so they read the state of that moment). One menu at a time, drawn over the page by
// MenuHost; a WAI-ARIA menu, so arrow keys, Home, End, a letter, Enter, Space and Escape work in
// it, and focus goes back where it came from when it closes.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { Icon } from './icons'
import type { IconName } from './types'

export type MenuItem = {
  label: string
  icon?: IconName
  /** Greyed out, not hidden; a string says why, as the item's tooltip. */
  disabled?: boolean | string
  /** Deletes or drops: drawn in the danger tone. It still asks first, as its button does. */
  danger?: boolean
  run: () => unknown
}
export type MenuEntry = MenuItem | 'separator'
export type Menu = MenuEntry[]

/** What a Table menu is for: a cell (row and column), a row, or a column header. */
export type TableMenuTarget = { row?: string; column?: string }

/** Separators only between groups: none first, last or twice in a row. */
export function tidy(entries: readonly (MenuEntry | null | undefined | false)[]): Menu {
  const out: Menu = []
  for (const e of entries) {
    if (!e) continue
    if (e === 'separator' && (out.length === 0 || out.at(-1) === 'separator')) continue
    out.push(e)
  }
  while (out.at(-1) === 'separator') out.pop()
  return out
}

/** Whether an item can run: not greyed out. */
export function enabled(e: MenuEntry): e is MenuItem {
  return e !== 'separator' && !e.disabled
}

/** Finds an item by its label. */
export function itemNamed(menu: Menu, label: string | RegExp): MenuItem | undefined {
  return menu.find((e): e is MenuItem => e !== 'separator' && (typeof label === 'string' ? e.label === label : label.test(e.label)))
}

type Opened = { id: number; x: number; y: number; items: Menu; label: string; restore: HTMLElement | null; onClose?: (() => void) | undefined }

let show: ((m: Opened | null) => void) | null = null
let count = 0
/** When the keyboard last opened a menu: the `contextmenu` event the same key may also fire is
 *  then not a second request. */
let keyboardAt = 0
/** When a pointer was last pressed: a `contextmenu` right after one came from it, whatever its
 *  button says (a Ctrl+click on a Mac reports the main button). */
let pointerAt = 0
const POINTER_MS = 1000

/** The Menu key, or Shift+F10. */
export function isMenuKey(e: KeyboardEvent): boolean {
  return e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey)
}

/** Opens `items` at a point of the window. `restore` gets focus back when the menu closes, and
 *  `onClose` runs then, however it closes (at once when there is nothing to show). */
export function openMenu(items: Menu, at: { x: number; y: number }, label: string, restore: HTMLElement | null, onClose?: () => void): void {
  if (!items.length || !show) return onClose?.()
  show({ id: ++count, x: at.x, y: at.y, items, label, restore, onClose })
}

/** A right click: opens the menu where it was pressed (under `restore` when a key sent it). */
export function openFromMouse(e: MouseEvent, items: () => Menu, label: string, restore: HTMLElement | null, onClose?: () => void): void {
  e.preventDefault()
  // The Menu key or Shift+F10 can also fire `contextmenu`, with no pointer pressed: the menu that
  // key opened a moment ago already answered it, and one from it opens under `restore`.
  const keyboard = e.button !== 2 && Date.now() - pointerAt > POINTER_MS
  if (keyboard && Date.now() - keyboardAt < 400) return onClose?.()
  openMenu(items(), keyboard && restore ? anchorOf(restore) : { x: e.clientX, y: e.clientY }, label, restore, onClose)
}

/** The Menu key or Shift+F10 on `el`: opens the menu under `under` (`el` itself by default), and
 *  gives focus back to `el`. Answers whether it was that key. */
export function openFromKey(e: KeyboardEvent, items: () => Menu, label: string, el: HTMLElement, under: Element = el, onClose?: () => void): boolean {
  if (!isMenuKey(e)) return false
  e.preventDefault()
  e.stopPropagation()
  keyboardAt = Date.now()
  openMenu(items(), anchorOf(under), label, el, onClose)
  return true
}

function anchorOf(el: Element): { x: number; y: number } {
  const r = el.getBoundingClientRect()
  return { x: r.left + Math.min(24, r.width / 2), y: r.bottom }
}

/** Drawn once beside the panel; shows the menu last opened. */
export function MenuHost() {
  const [opened, setOpened] = useState<Opened | null>(null)
  useEffect(() => {
    show = setOpened
    const pressed = (): void => {
      pointerAt = Date.now()
    }
    document.addEventListener('pointerdown', pressed, true)
    return () => {
      show = null
      document.removeEventListener('pointerdown', pressed, true)
    }
  }, [])
  return opened ? <Popup key={opened.id} opened={opened} close={() => setOpened(null)} /> : null
}

const EDGE = 4

function Popup({ opened, close }: { opened: Opened; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)
  const [active, setActive] = useState(-1)
  const items = opened.items
  const rows = useRef<(HTMLElement | null)[]>([])
  const focusable = items.map((e, i) => (e === 'separator' ? -1 : i)).filter((i) => i >= 0)

  const finish = (restore: boolean): void => {
    close()
    if (restore && opened.restore?.isConnected) opened.restore.focus()
  }
  const run = (item: MenuItem): void => {
    if (item.disabled) return
    finish(true)
    // After the menu is gone, so what the action draws (a confirmation, an editor) can take focus.
    void Promise.resolve()
      .then(() => item.run())
      .catch((error: unknown) => console.error('Mongo Studio menu:', error))
  }
  const focusAt = (index: number): void => {
    setActive(index)
    rows.current[index]?.focus()
  }

  // Placed inside the window: flipped above or to the left of the point when it would run off.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    const left = opened.x + width + EDGE > innerWidth ? Math.max(EDGE, Math.min(opened.x, innerWidth) - width) : opened.x
    const top = opened.y + height + EDGE > innerHeight ? Math.max(EDGE, Math.min(opened.y, innerHeight) - height) : opened.y
    // Shown here at once, not at the next render: a hidden element can't take focus.
    Object.assign(el.style, { left: `${left}px`, top: `${top}px`, visibility: 'visible' })
    setPlace({ left, top })
    focusAt(focusable[0] ?? -1)
    if (focusable.length === 0) el.focus()
  }, [])

  // Closed, or replaced by another menu: whoever opened it hears so.
  useEffect(() => () => opened.onClose?.(), [])

  // Pressing elsewhere, scrolling the page under it, resizing or leaving the window closes it.
  useEffect(() => {
    const outside = (e: Event): void => {
      if (!ref.current?.contains(e.target as Node)) finish(false)
    }
    const away = (): void => finish(false)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('scroll', outside, true)
    addEventListener('resize', away)
    addEventListener('blur', away)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('scroll', outside, true)
      removeEventListener('resize', away)
      removeEventListener('blur', away)
    }
  }, [])

  const onKeyDown = (e: KeyboardEvent): void => {
    const at = focusable.indexOf(active)
    const move = (to: number): void => {
      e.preventDefault()
      if (focusable.length) focusAt(focusable[(to + focusable.length) % focusable.length]!)
    }
    if (e.key === 'ArrowDown') return move(at + 1)
    if (e.key === 'ArrowUp') return move(at < 0 ? -1 : at - 1)
    if (e.key === 'Home' || e.key === 'PageUp') return move(0)
    if (e.key === 'End' || e.key === 'PageDown') return move(-1)
    if (e.key === 'Escape' || e.key === 'Tab' || isMenuKey(e)) {
      e.preventDefault()
      e.stopPropagation()
      return finish(true)
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      const item = items[active]
      if (item && item !== 'separator') run(item)
      return
    }
    // A letter goes to the next item whose label starts with it.
    if (e.key.length === 1 && /\S/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const letter = e.key.toLowerCase()
      const order = [...focusable.slice(at + 1), ...focusable.slice(0, at + 1)]
      const next = order.find((i) => (items[i] as MenuItem).label.toLowerCase().startsWith(letter))
      if (next !== undefined) {
        e.preventDefault()
        focusAt(next)
      }
    }
  }

  return (
    <div
      ref={ref}
      class="ms-menu ms-scroll"
      role="menu"
      aria-label={opened.label}
      tabIndex={-1}
      style={place ? { left: `${place.left}px`, top: `${place.top}px`, visibility: 'visible' } : { left: `${opened.x}px`, top: `${opened.y}px`, visibility: 'hidden' }}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((entry, i) =>
        entry === 'separator' ? (
          <div key={`sep${i}`} class="ms-menu-sep" role="separator" />
        ) : (
          <div
            key={`${i}:${entry.label}`}
            ref={(el) => {
              rows.current[i] = el
            }}
            class="ms-menu-item"
            role="menuitem"
            tabIndex={-1}
            aria-disabled={entry.disabled ? true : undefined}
            data-danger={entry.danger || undefined}
            data-active={i === active || undefined}
            title={typeof entry.disabled === 'string' ? entry.disabled : undefined}
            onPointerMove={() => {
              if (active !== i) focusAt(i)
            }}
            onClick={() => run(entry)}
          >
            {entry.icon ? <Icon name={entry.icon} /> : <span class="ms-icon" />}
            <span class="ms-truncate">{entry.label}</span>
          </div>
        )
      )}
    </div>
  )
}
