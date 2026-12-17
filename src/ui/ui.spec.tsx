// The UI module's own behaviour, on views made for the test: right-click menus with the mouse and
// the keyboard, CodeInput (typing, echoes, submitting, suggestions, problems underlined) and
// CodeView folding. The panel's specs (src/panel*.spec.tsx) cover the same through Mongo Studio.
import { atom, read, set, type Menu } from '.'
import { CodeInput, CodeView } from './code'
import { acceptCompletion, currentCompletions, foldedRanges, forEachDiagnostic, type EditorView } from './codemirror'
import { ButtonGroup, Collapsible, DangerAction, DangerZone, Field, Meter, SettingsGroup, StatGrid, Steps, Waterfall, KeyHints, PageHeader, Section, Segmented, Tabs, Tab, Tip, Tree, Table } from './components'
import { assert, describe, mount, test, type TestPanel } from './testing'
import type { CodeInputProps, UiNode } from './types'

const page = (draw: () => UiNode) => mount({ default: draw })

/** The folds of a CodeMirror view, as the line each starts on. */
function foldLines(v: EditorView): number[] {
  const lines: number[] = []
  foldedRanges(v.state).between(0, v.state.doc.length, (from) => {
    lines.push(v.state.doc.lineAt(from).number)
  })
  return lines
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('right-click menus', () => {
  const runs: string[] = []
  const items = [
    { key: 'a', label: 'Alpha', hasChildren: true, children: [{ key: 'a/1', label: 'One' }] },
    { key: 'b', label: 'Beta' }
  ]
  const menuOf = (key: string): Menu => [
    { label: `Open ${key}`, icon: 'file', run: () => void runs.push(`open ${key}`) },
    'separator',
    { label: 'Rename', disabled: 'Not here.', run: () => void runs.push('rename') },
    { label: 'Delete', danger: true, run: () => void runs.push(`delete ${key}`) }
  ]
  const selected = atom('')

  async function tree(): Promise<TestPanel> {
    runs.length = 0
    return page(() => <Tree label="Things" items={items} selected={read(selected)} onSelect={({ key }) => set(selected, key)} menu={({ key }) => menuOf(key)} />)
  }

  test('a right click selects the item and opens its menu; an item runs once the menu has closed', async () => {
    const view = await tree()
    const menu = await view.openMenu({ type: 'Tree' }, { item: 'b' })
    assert.deepEqual(menu, {
      label: 'Beta',
      items: [
        { label: 'Open b', disabled: false, danger: false },
        { label: '—', disabled: true, danger: false },
        { label: 'Rename', disabled: true, danger: false },
        { label: 'Delete', disabled: false, danger: true }
      ]
    })
    assert.equal(read(selected), 'b', 'what the menu is about is selected')
    assert.equal(document.querySelector('.ms-menu-item[aria-disabled=true]')?.getAttribute('title'), 'Not here.', 'a greyed-out item says why')
    await view.chooseMenuItem('Delete')
    assert.deepEqual(runs, ['delete b'])
    assert.equal(view.menu(), null)
  })

  test('the keyboard: Shift+F10 opens it, arrows skip separators, Enter runs, Escape gives focus back', async () => {
    const view = await tree()
    const item = document.querySelector('.ms-treeitem[data-key=a]') as HTMLElement
    await view.key(item, 'F10', { shiftKey: true })
    assert.equal(view.menu()?.label, 'Alpha')
    const menu = document.querySelector('.ms-menu') as HTMLElement
    assert.equal(document.activeElement?.textContent, 'Open a', 'the first item has focus')
    await view.key(menu, 'ArrowDown')
    assert.equal(document.activeElement?.textContent, 'Rename', 'the separator is skipped')
    await view.key(menu, 'Enter')
    assert.ok(view.menu(), 'a greyed-out item does nothing')
    await view.key(menu, 'ArrowDown')
    assert.equal(document.activeElement?.textContent, 'Delete')
    await view.key(menu, 'Escape')
    assert.equal(view.menu(), null)
    assert.equal(document.activeElement, item, 'focus is back on the item')
    assert.deepEqual(runs, [])
    await view.key(item, 'ContextMenu')
    await view.key(document.querySelector('.ms-menu')!, 'Enter')
    assert.deepEqual(runs, ['open a'])
  })

  test('a letter moves to the next item starting with it, and pressing elsewhere closes the menu', async () => {
    const view = await tree()
    await view.openMenu({ type: 'Tree' }, { item: 'a' })
    await view.key(document.querySelector('.ms-menu')!, 'd')
    assert.equal(document.activeElement?.textContent, 'Delete')
    await view.click(document.body)
    assert.equal(view.menu(), null)
    assert.deepEqual(runs, [])
  })

  test('tabs and table cells, rows and headers have menus too', async () => {
    const seen: string[] = []
    const view = await page(() => (
      <Tabs label="Pages" menu={({ value }) => [{ label: `Close ${value}`, run: () => void seen.push(`close ${value}`) }]}>
        <Tab value="one" label="One">
          <Table
            label="Rows"
            columns={[{ key: 'name', label: 'Name' }, { key: 'size', label: 'Size' }]}
            rows={[{ key: 'r1', cells: { name: 'a', size: 1 } }, { key: 'r2', cells: { name: 'b', size: 2 } }]}
            selectionMode="multiple"
            menu={(target) => [{ label: JSON.stringify(target), run: () => void seen.push(JSON.stringify(target)) }]}
          />
        </Tab>
        <Tab value="two" label="Two">
          {null}
        </Tab>
      </Tabs>
    ))
    assert.deepEqual((await view.openMenu({ type: 'Tabs' }, { tab: 'two' }))?.items.map((i) => i.label), ['Close two'])
    await view.chooseMenuItem('Close two')
    assert.deepEqual((await view.openMenu({ type: 'Table' }, { row: 'r2', column: 'size' }))?.items.map((i) => i.label), ['{"row":"r2","column":"size"}'])
    assert.equal(document.querySelector('[data-menu-cell=true]')?.textContent, '2', 'the cell stays highlighted while its menu is open')
    await view.chooseMenuItem(/r2/)
    assert.equal(document.querySelector('[data-menu-cell=true]'), null)
    assert.deepEqual(view.valueOf({ type: 'Table' }), ['r2'], 'a right-clicked row outside the selection is selected')
    await view.openMenu({ type: 'Table' }, { column: 'name' })
    await view.chooseMenuItem('{"column":"name"}')
    assert.deepEqual(seen, ['close two', '{"row":"r2","column":"size"}', '{"column":"name"}'])
  })
})

describe('CodeInput', () => {
  const text = atom('')
  const sent: string[] = []
  const submitted: string[] = []

  /** A field whose text the page's `text` atom keeps. */
  async function field(props: Partial<CodeInputProps> = {}): Promise<TestPanel> {
    sent.length = 0
    submitted.length = 0
    return page(() => (
      <CodeInput
        label="Query"
        value={read(text)}
        language="javascript"
        onChange={(v) => {
          sent.push(v)
          set(text, v)
        }}
        onSubmit={(v) => void submitted.push(v)}
        {...props}
      />
    ))
  }

  test('what is typed is sent once, its echo leaves the text alone, and a new value replaces it without being sent back', async () => {
    const view = await field()
    await view.type({ type: 'CodeInput' }, '{ a: 1 }')
    assert.deepEqual(sent, ['{ a: 1 }'])
    assert.equal(view.valueOf({ label: 'Query' }), '{ a: 1 }')
    set(text, '{ b: 2 }')
    await view.settled()
    assert.equal(view.valueOf({ label: 'Query' }), '{ b: 2 }')
    assert.deepEqual(sent, ['{ a: 1 }'], 'the new value is not sent back as typed')
    assert.deepEqual(view.warnings, [], 'nothing changes state while the page draws')
  })

  test('one row submits on Enter and never takes a line break; more rows submit on Ctrl+Enter', async () => {
    const one = await field()
    await one.type({ type: 'CodeInput' }, '{ a: 1 }', { submit: true })
    assert.deepEqual(submitted, ['{ a: 1 }'])
    assert.equal(one.valueOf({ type: 'CodeInput' }), '{ a: 1 }')
    const three = await field({ rows: 3 })
    const v = three.editorOf({ type: 'CodeInput' })
    await three.type({ type: 'CodeInput' }, '{ a: 1')
    await three.key(v.contentDOM, 'Enter')
    assert.equal(three.valueOf({ type: 'CodeInput' }), '{ a: 1\n  ', 'Enter breaks the line, indented')
    assert.deepEqual(submitted, [])
    await three.submit({ type: 'CodeInput' })
    assert.deepEqual(submitted, ['{ a: 1\n  '])
  })

  test('suggests what starts with the word typed, not inside a string', async () => {
    const view = await field({ completions: [{ label: 'status', kind: 'field' }, { label: '$gt', kind: 'operator' }, { label: 'total', kind: 'field' }], quotes: `'"` })
    const v = view.editorOf({ type: 'CodeInput' })
    const typeKeys = async (s: string): Promise<void> => {
      v.dispatch({ changes: { from: v.state.doc.length, insert: s }, selection: { anchor: v.state.doc.length + s.length }, userEvent: 'input.type' })
      await wait(150)
      await view.settled()
    }
    await typeKeys('{ st')
    assert.deepEqual(currentCompletions(v.state).map((c) => c.label), ['status'])
    await typeKeys(": 'st")
    assert.deepEqual(currentCompletions(v.state), [], 'nothing inside a string')
  })

  test('inside a string, typing offers only what has a quoted form, and inserts that form', async () => {
    const view = await field({ completions: [{ label: '$total', insert: "'$total'", quoted: '$total', kind: 'field' }, { label: '$tan', kind: 'operator' }], quotes: `'"` })
    const v = view.editorOf({ type: 'CodeInput' })
    const typeKeys = async (s: string): Promise<void> => {
      v.dispatch({ changes: { from: v.state.doc.length, insert: s }, selection: { anchor: v.state.doc.length + s.length }, userEvent: 'input.type' })
      await wait(150)
      await view.settled()
    }
    await typeKeys('{ a: $t')
    assert.deepEqual(currentCompletions(v.state).map((c) => c.label).sort(), ['$tan', '$total'], 'outside a string, both')
    await typeKeys("o, b: '$t")
    assert.deepEqual(currentCompletions(v.state).map((c) => c.label), ['$total'], 'only the field path inside the quotes')
    acceptCompletion(v)
    await view.settled()
    assert.equal(view.valueOf({ type: 'CodeInput' }), "{ a: $to, b: '$total", 'its quoted form, with no second pair of quotes')
  })

  test('problems are underlined where they are, and hidden once the text changes', async () => {
    const problems = (v: EditorView): string[] => {
      const out: string[] = []
      forEachDiagnostic(v.state, (d, from, to) => void out.push(`${from}-${to} ${d.message}`))
      return out
    }
    // Problems are about `value`; typed text the panel hasn't taken in yet has none.
    const view = await page(() => <CodeInput label="Query" value="{ a: ] }" diagnostics={[{ from: 5, to: 6, message: 'Unexpected ]' }]} onChange={(v) => void sent.push(v)} />)
    const v = view.editorOf({ type: 'CodeInput' })
    assert.deepEqual(problems(v), ['5-6 Unexpected ]'])
    assert.ok(v.dom.querySelector('.cm-lintRange-error'), 'underlined')
    await view.type({ type: 'CodeInput' }, ' ')
    assert.deepEqual(problems(v), [], 'gone once the text is not the one they were about')
  })
})

describe('Tip', () => {
  test('animates the first time it shows in a run, not when it is drawn again', async () => {
    const show = atom(true)
    const lines = [{ keys: [['Ctrl', 'click'], ['Shift', 'click']], does: 'Select several.' }]
    const view = await page(() => (read(show) ? <Tip id="ui-spec-tip" label="Keys" title="Keys" lines={lines} /> : null))
    const el = (): HTMLElement => view.find({ type: 'Tip' })!.element!
    assert.equal(el().getAttribute('data-fresh'), 'true')
    assert.deepEqual([...el().querySelectorAll('kbd')].map((k) => k.textContent), ['Ctrl', 'click', 'Shift', 'click'])
    assert.match(el().textContent ?? '', /Ctrl\+click\s*or\s*Shift\+click/)
    set(show, false)
    await view.settled()
    set(show, true)
    await view.settled()
    assert.equal(el().getAttribute('data-fresh'), 'false', 'coming back to it, it sits still')
    assert.equal(view.find({ type: 'Button', text: 'Got it' }), null, 'no Got it without onDismiss')
  })
})

describe('values coloured by kind', () => {
  test('a table cell and a tree field carry their kind; an id is cut from its start; a field shows its name, value and type apart', async () => {
    const view = await page(() => (
      <>
        <Table
          label="Docs"
          columns={[{ key: 'id', label: '_id' }, { key: 'n', label: 'n', align: 'end' }]}
          rows={[{ key: 'a', cells: { id: { type: 'value', text: '6542f1a2b3c4d5e6f7a8b900', kind: 'id', title: 'ObjectId(6542f1a2b3c4d5e6f7a8b900)' }, n: { type: 'value', text: '42', kind: 'number' } } }]}
        />
        <Tree label="Fields" items={[{ key: 'f', label: 'status: shipped', field: { name: 'status', value: { type: 'value', text: 'shipped', kind: 'string' }, tag: 'String' } }]} />
      </>
    ))
    const id = document.querySelector<HTMLElement>('.ms-grid-td[data-col=id] .ms-value')!
    assert.equal(id.getAttribute('data-kind'), 'id')
    assert.ok(id.classList.contains('ms-truncate-start') && id.querySelector('bdi')?.textContent === '6542f1a2b3c4d5e6f7a8b900', 'cut from the start, in its own order')
    assert.equal(id.title, 'ObjectId(6542f1a2b3c4d5e6f7a8b900)', 'the whole id as its tooltip')
    assert.equal(document.querySelector('.ms-grid-td[data-col=n] .ms-value')?.getAttribute('data-kind'), 'number')
    const field = document.querySelector<HTMLElement>('.ms-treeitem[data-key=f]')!
    assert.deepEqual(
      [field.querySelector('.ms-tree-name')?.textContent, field.querySelector('.ms-value')?.textContent, field.querySelector('.ms-type-tag')?.textContent],
      ['status', 'shipped', 'String']
    )
    assert.equal(field.querySelector('.ms-type-tag')?.getAttribute('data-kind'), 'string')
    assert.ok(view.find({ type: 'Table', text: /6542f1a2b3c4d5e6f7a8b900/ }), 'found by its text')
  })
})

describe('SettingsGroup and Waterfall', () => {
  test('collapsibles with icons are rows of one list; a waterfall puts each step on one timeline, a skipped one without a bar', async () => {
    const view = await page(() => (
      <>
        <SettingsGroup label="Settings">
          <Collapsible icon="server" title="Server" description="Replica set · localhost" defaultOpen><span>hosts</span></Collapsible>
          <Collapsible icon="key" title="Authentication" description="None"><span>method</span></Collapsible>
        </SettingsGroup>
        <Waterfall label="Steps" steps={[{ key: 'dns', title: 'DNS', status: 'ok', ms: 1 }, { key: 'ssh', title: 'SSH', status: 'skipped' }, { key: 'hs', title: 'Handshake', status: 'ok', ms: 3 }]} />
      </>
    ))
    const rows = [...document.querySelectorAll<HTMLElement>('.ms-settings > * > .ms-coll-trigger')]
    assert.deepEqual(rows.map((r) => [r.hasAttribute('data-row'), Boolean(r.querySelector('.ms-coll-tile svg')), r.getAttribute('aria-expanded')]), [[true, true, 'true'], [true, true, 'false']])
    assert.ok(rows[0]!.lastElementChild!.classList.contains('ms-chev'), 'the chevron at the end of the row')
    await view.toggle({ type: 'Collapsible', label: 'Authentication' })
    assert.ok([...document.querySelectorAll('.ms-settings .ms-coll-content')].some((c) => c.textContent === 'method'), 'it opens in place')
    const steps = [...document.querySelectorAll<HTMLElement>('.ms-wf-step')]
    assert.deepEqual(steps.map((s) => [s.getAttribute('data-status'), s.querySelector('.ms-wf-ms')?.textContent, s.querySelector<HTMLElement>('.ms-wf-track > i')?.style.left ?? null]), [['ok', '1 ms', '0%'], ['skipped', 'skipped', null], ['ok', '3 ms', '25%']])
  })
})

describe('Steps', () => {
  test('numbered cards on a rail: pressing one selects it, its switch turns it off, the selected one holds the editor, the last slot is the footer', async () => {
    const selected = atom('a')
    const toggled: [string, boolean][] = []
    const view = await page(() => (
      <Steps
        label="Stages"
        items={[{ key: 'a', title: '$match', summary: '{ ok: 1 }', note: 'Preview: 2 in → 1 out' }, { key: 'b', title: '$limit', summary: '10', on: false, error: 'Expected a number' }]}
        selected={read(selected)}
        onSelect={(k) => set(selected, k)}
        onToggle={(k, on) => toggled.push([k, on])}
        footer={<span>Add a stage</span>}
      >
        <span class="editor">editor</span>
      </Steps>
    ))
    const steps = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.ms-step:not(.ms-step-foot)')]
    assert.deepEqual(steps().map((s) => [s.querySelector('.ms-step-no')?.textContent, s.querySelector('.ms-step-title')?.textContent, s.getAttribute('data-on'), s.getAttribute('data-error')]), [['1', '$match', 'true', 'false'], ['2', '$limit', 'false', 'true']])
    assert.equal(steps()[0]!.querySelector('.ms-step-note')?.textContent, 'Preview: 2 in → 1 out')
    assert.ok(steps()[0]!.querySelector('.ms-step-body .editor'), 'the selected card holds the editor')
    await view.click(steps()[1]!.querySelector('[role=switch]')!)
    assert.deepEqual(toggled, [['b', true]])
    await view.selectRows({ type: 'Steps' }, ['b'])
    assert.equal(read(selected), 'b')
    assert.ok(steps()[1]!.querySelector('.ms-step-body .editor'))
    assert.equal(steps()[1]!.querySelector('.ms-step-select')?.getAttribute('aria-current'), 'step')
    assert.equal(document.querySelector('.ms-step-foot .ms-step-card')?.textContent, 'Add a stage')
  })
})

describe('StatGrid, Meter and DangerZone', () => {
  test('tiles with units, tones and a trend; a meter of shares with its legend; a danger zone only with actions', async () => {
    await page(() => (
      <>
        <StatGrid label="Figures" items={[{ label: 'Documents', value: '20,000' }, { label: 'Data size', value: '9.6', unit: 'MB', tone: 'warning', trend: [1, 3, 2] }]} />
        <Meter label="total types" segments={[{ label: 'Decimal128', value: 46, kind: 'number' }, { label: 'Null', value: 4, kind: 'null' }]} total={100} />
        <DangerZone>
          <DangerAction title="Drop the collection" description="Removes it." action={<button type="button">Drop</button>}>
            <span class="confirm">Sure?</span>
          </DangerAction>
        </DangerZone>
        <DangerZone label="Empty">{null}</DangerZone>
      </>
    ))
    const tiles = [...document.querySelectorAll<HTMLElement>('.ms-stat-tile')]
    assert.deepEqual(tiles.map((t) => [t.querySelector('.ms-stat-label')?.textContent, t.querySelector('.ms-stat-value')?.textContent, t.getAttribute('data-tone')]), [['Documents', '20,000', null], ['Data size', '9.6MB', 'warning']])
    assert.ok(tiles[1]!.querySelector('svg.ms-trend polyline'), 'a trend line')
    assert.equal(tiles[0]!.querySelector('svg'), null, 'no trend without readings')
    const meter = document.querySelector<HTMLElement>('.ms-meter')!
    assert.equal(meter.getAttribute('aria-label'), 'total types: Decimal128 46%, Null 4%', 'shares of the whole, the rest missing')
    assert.deepEqual([...meter.children].map((s) => (s as HTMLElement).style.width), ['46%', '4%'])
    assert.deepEqual([...document.querySelectorAll('.ms-danger')].map((z) => z.getAttribute('aria-label')), ['Danger zone'], 'an empty zone is left out')
    assert.equal(document.querySelector('.ms-danger-confirm')?.textContent, 'Sure?')
  })
})

describe('Section and ButtonGroup', () => {
  test('a card with a titled head, a count, actions and a footer; a group draws only when it holds a button', async () => {
    await page(() => (
      <>
        <Section label="Results" title="Results" count="3,378" actions={<span>Table</span>} footer={<span>1–50</span>}>
          <span>rows</span>
        </Section>
        <ButtonGroup label="Read"><button type="button">Explain</button></ButtonGroup>
        <ButtonGroup label="Write">{null}{false}</ButtonGroup>
      </>
    ))
    const s = document.querySelector<HTMLElement>('section.ms-section[aria-label=Results]')!
    assert.deepEqual(
      ['.ms-section-title', '.ms-section-count', '.ms-section-actions', '.ms-section-body', '.ms-section-foot'].map((q) => s.querySelector(q)?.textContent),
      ['Results', '3,378', 'Table', 'rows', '1–50']
    )
    assert.deepEqual([...document.querySelectorAll('.ms-btn-group')].map((g) => g.getAttribute('aria-label')), ['Read'], 'an empty group is left out')
  })
})

describe('PageHeader', () => {
  test('a tile, the place above a level-1 heading, figures and badges as chips, and its actions apart', async () => {
    await page(() => (
      <PageHeader icon="file-text" title="shop.orders" place={<span>Local dev</span>} stats={[{ value: '20,000', label: 'docs' }, { label: 'capped' }]} actions={<button type="button">Close</button>}>
        <span class="badge">View</span>
      </PageHeader>
    ))
    const h = document.querySelector<HTMLElement>('.ms-page-header')!
    assert.ok(h.querySelector('.ms-page-tile svg'), 'the icon in its tile')
    assert.equal(h.querySelector('.ms-page-place')?.textContent, 'Local dev')
    assert.equal(h.querySelector('[role=heading][aria-level="1"]')?.textContent, 'shop.orders')
    assert.deepEqual([...h.querySelectorAll('.ms-page-chips > *')].map((c) => c.textContent), ['20,000docs', 'capped', 'View'])
    assert.equal(h.querySelector('.ms-page-actions')?.textContent, 'Close')
  })
})

describe('Keys and KeyHints', () => {
  test('shortcuts show as keycaps with a few words, under a field until it has an error', async () => {
    const error = atom<string | undefined>(undefined)
    const hints = [{ keys: [['Ctrl', 'Enter']], does: 'Run' }, { keys: [['Enter'], ['Double-click']], does: 'Open' }]
    const view = await page(() => (
      <>
        <KeyHints note="Shell syntax." hints={hints} />
        <Field label="Filter" hints={hints} {...(read(error) ? { error: read(error) } : {})}>
          <span>field</span>
        </Field>
      </>
    ))
    const lines = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.ms-hints')]
    const [loose] = lines()
    assert.deepEqual([...loose!.querySelectorAll('kbd')].map((k) => k.textContent), ['Ctrl', 'Enter', 'Enter', 'Double-click'])
    assert.match(loose!.textContent ?? '', /^Shell syntax\.Ctrl\+EnterRunEnteror\s*Double-clickOpen$/)
    assert.ok(![...loose!.querySelectorAll<HTMLElement>('kbd')].some((k) => k.style.getPropertyValue('--i')), 'only a Tip numbers its keys')
    assert.equal(lines().length, 2, 'the field shows its hints')
    set(error, 'Not JSON.')
    await view.settled()
    assert.equal(lines().length, 1, 'an error takes their place')
    assert.equal(document.querySelector('.ms-field-error')?.textContent, 'Not JSON.')
  })
})

describe('Segmented', () => {
  test('the chosen option is the pressed one; pressing another changes it, pressing it again or a disabled one does nothing', async () => {
    const chosen = atom<'table' | 'tree' | 'json'>('table')
    const changes: string[] = []
    const options = [{ value: 'table', label: 'Table' }, { value: 'tree', label: 'Tree' }, { value: 'json', label: 'JSON', disabled: true }] as const
    const view = await page(() => (
      <Segmented label="Show as" value={read(chosen)} options={options} onChange={(v) => { changes.push(v); set(chosen, v) }} />
    ))
    const pressed = (): string[] => [...view.find({ type: 'Segmented' })!.element!.querySelectorAll('[aria-pressed=true]')].map((b) => b.textContent ?? '')
    assert.deepEqual(pressed(), ['Table'])
    await view.press({ type: 'Button', text: 'Table' })
    assert.deepEqual(changes, [], 'the chosen option again')
    await view.press({ type: 'Button', text: 'Tree' })
    assert.deepEqual(changes, ['tree'])
    assert.deepEqual(pressed(), ['Tree'])
    assert.equal(view.find({ type: 'Button', text: 'JSON' })!.disabled, true)
    assert.ok(view.find({ type: 'Toolbar', label: 'Show as' }), 'named, and moved through with the arrow keys, as a toolbar')
  })
})

describe('CodeView folding', () => {
  const docs = [{ _id: 1, tags: ['a', 'b'], at: { y: 2026 } }, { _id: 2, tags: [], at: { y: 2025 } }]
  const code = atom(JSON.stringify(docs, null, 2))

  test('Fold all, Level 2 (one line per document) and Unfold all, with a summary of what is folded', async () => {
    set(code, JSON.stringify(docs, null, 2))
    const view = await page(() => <CodeView label="Documents" code={read(code)} language="json" />)
    const v = view.editorOf({ type: 'CodeView' })
    const buttons = (label: string) => [...document.querySelectorAll('.ms-fold-actions button')].find((b) => b.textContent === label)!
    await view.click(buttons('Level 2'))
    assert.deepEqual(foldLines(v), [2, 12], 'each document folds to its first line')
    assert.deepEqual([...v.dom.querySelectorAll('.cm-foldPlaceholder')].map((p) => p.textContent), ['… 3 fields …', '… 3 fields …'])
    await view.click(buttons('Unfold all'))
    assert.deepEqual(foldLines(v), [])
    await view.click(buttons('Fold all'))
    assert.deepEqual(foldLines(v), [1], 'the whole array')
  })

  test('folds stay where they were when the code is replaced', async () => {
    set(code, JSON.stringify(docs, null, 2))
    const view = await page(() => <CodeView label="Documents" code={read(code)} language="json" />)
    const v = view.editorOf({ type: 'CodeView' })
    await view.click([...document.querySelectorAll('.ms-fold-actions button')].find((b) => b.textContent === 'Level 2')!)
    set(code, JSON.stringify([{ ...docs[0], at: { y: 2027 } }, docs[1]], null, 2))
    await view.settled()
    assert.match(v.state.doc.toString(), /"y": 2027/)
    assert.deepEqual(foldLines(v), [2, 12])
  })
})
