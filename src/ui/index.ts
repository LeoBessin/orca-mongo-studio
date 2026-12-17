// The panel's UI module: what the views in src/panel/ draw with (components, code fields, menus),
// keep their state in (atoms), and ask Orca through (the services over `window.orca`).
//   components.tsx  layout, text, buttons, form controls, Segmented, Tabs, Collapsible, Table, Tree
//   code.tsx        CodeView and CodeInput, on CodeMirror (codemirror.ts)
//   menu.tsx        right-click menus on Tree, Table and Tabs
//   store.ts        atoms, derived values, the render loop
//   services.ts     plugin requests and events, storage, settings, secrets, files, links
//   page.tsx        starts the panel in its page, with its persisted atoms
//   style.ts        the look, from Orca's theme variables
//   testing.tsx     the panel tests' harness: the page in happy-dom over a mock `window.orca`
export {
  Badge, Box, Button, ButtonGroup, Callout, Card, Checkbox, Code, Collapsible, DangerAction, DangerZone, EmptyState, Field, Grid, Heading, IconButton, Image, Input,
  KeyHints, Keys, KeyValue, MOD_KEY, Link, List, ListItem, Markdown, Meter, PageHeader, Progress, RadioGroup, RelativeTime, Row, Section, Segmented, Select, SettingsGroup, Separator, Skeleton, Slider, Spinner,
  Stack, StatGrid, StatusDot, Steps, Switch, Tab, Table, Tabs, Text, Textarea, Tip, Toolbar, Tree, Waterfall
} from './components'
export { CodeInput, CodeView } from './code'
export { enabled, itemNamed, tidy, type Menu, type MenuEntry, type MenuItem, type TableMenuTarget } from './menu'
export { atom, derived, read, set, update, type Atom, type ReadonlyAtom } from './store'
export { colorScheme, files, openExternal, plugin, secrets, settings, storage } from './services'
export type { PanelContext, PanelModule } from './page'
export type * from './types'
