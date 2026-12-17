// Orca's icon names drawn with the same lucide glyphs Orca uses for them
// (src/renderer/src/components/plugins/plugin-icon-glyphs.ts in Orca). A closed map, so the
// bundle carries only these.
import {
  Activity, ArrowDown, ArrowLeftRight, ArrowUp, ArrowUpDown, BarChart3, Bell, Blocks, Book, Bot, Braces, Bug, Calendar, Check, ChevronDown, ChevronRight,
  ChevronUp, CircleAlert, CircleDashed, Cloud, Code, Copy, Database, Download, Ellipsis, ExternalLink, Eye, File, FileText, Filter, Flag,
  KeyRound, Network, Shield, SlidersHorizontal,
  Folder, Gauge, GitBranch, Globe, Hammer, Info, Layers, Lightbulb, Link, LoaderCircle, Maximize, Minus, Package, Pause, Pencil, Play, Plug,
  Plus, Puzzle, RefreshCw, Rocket, Search, Server, Settings, Square, Star, Terminal, Trash2, TriangleAlert, Upload, Users, Wrench, X, Zap,
  type IconNode
} from 'lucide'

const GLYPHS: Record<string, IconNode> = {
  activity: Activity, 'bar-chart-3': BarChart3, bell: Bell, blocks: Blocks, book: Book, bot: Bot, bug: Bug, calendar: Calendar,
  cloud: Cloud, code: Code, database: Database, 'file-text': FileText, flag: Flag, folder: Folder, gauge: Gauge, globe: Globe,
  hammer: Hammer, layers: Layers, lightbulb: Lightbulb, package: Package, plug: Plug, puzzle: Puzzle, rocket: Rocket, star: Star,
  terminal: Terminal, wrench: Wrench, zap: Zap, add: Plus, remove: Minus, delete: Trash2, edit: Pencil, refresh: RefreshCw,
  search: Search, settings: Settings, check: Check, close: X, info: Info, warning: TriangleAlert, error: CircleAlert,
  'open-external': ExternalLink, copy: Copy, download: Download, upload: Upload, play: Play, pause: Pause, stop: Square,
  more: Ellipsis, expand: ChevronDown, collapse: ChevronUp, next: ChevronRight, filter: Filter, branch: GitBranch, file: File,
  agent: Bot, link: Link,
  // The panel's own glyphs, not in Orca's vocabulary.
  fullscreen: Maximize, braces: Braces, server: Server, users: Users, eye: Eye, compare: ArrowLeftRight,
  key: KeyRound, shield: Shield, network: Network, sliders: SlidersHorizontal,
  'ms-chevron': ChevronRight, 'ms-sort': ArrowUpDown, 'ms-sort-asc': ArrowUp, 'ms-sort-desc': ArrowDown, 'ms-spinner': LoaderCircle
}

export function Icon({ name, class: className }: { name: string; class?: string }) {
  const node = GLYPHS[name] ?? CircleDashed
  return (
    <svg
      class={`ms-icon${className ? ` ${className}` : ''}`}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {node.map(([tag, attrs]) => {
        const Tag = tag as 'path'
        return <Tag {...(attrs as Record<string, string>)} />
      })}
    </svg>
  )
}
