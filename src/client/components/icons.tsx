import type { ComponentType } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Award,
  BookOpen,
  Bot,
  Briefcase,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Code2,
  Columns2,
  Compass,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileArchive,
  FileCode2,
  FileDown,
  FileText,
  Flame,
  FlaskConical,
  Folder,
  FolderArchive,
  FolderOpen,
  GitBranch,
  Globe,
  GraduationCap,
  Hash,
  Heart,
  Kanban,
  Layers,
  LayoutGrid,
  LayoutList,
  Lightbulb,
  Link2,
  Loader2,
  Maximize2,
  MessageSquare,
  Minimize2,
  Minus,
  Network,
  PanelLeftClose,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Scan,
  Scissors,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  SquareSplitHorizontal,
  Star,
  Target,
  Trash2,
  Trophy,
  Upload,
  User,
  Users,
  Wand2,
  Wrench,
  X,
  ZoomIn,
  ZoomOut,
  type LucideProps,
} from "lucide-react";
import { normalizeResumeSection } from "../../shared/schema.js";

export {
  AlertCircle,
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Award,
  BookOpen,
  Bot,
  Briefcase,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Code2,
  Columns2,
  Compass,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileArchive,
  FileCode2,
  FileDown,
  FileText,
  Flame,
  FlaskConical,
  Folder,
  FolderArchive,
  FolderOpen,
  GitBranch,
  Globe,
  GraduationCap,
  Hash,
  Heart,
  Kanban,
  Layers,
  LayoutGrid,
  LayoutList,
  Lightbulb,
  Link2,
  Loader2,
  Maximize2,
  MessageSquare,
  Minimize2,
  Minus,
  Network,
  PanelLeftClose,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Scan,
  Scissors,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  SquareSplitHorizontal,
  Star,
  Target,
  Trash2,
  Trophy,
  Upload,
  User,
  Users,
  Wand2,
  Wrench,
  X,
  ZoomIn,
  ZoomOut,
};

export type IconName =
  | "logo"
  | "edit"
  | "library"
  | "matrix"
  | "refresh"
  | "pdf"
  | "package"
  | "chevron"
  | "chevronRight"
  | "chevronLeft"
  | "plus"
  | "minus"
  | "trash"
  | "up"
  | "down"
  | "back"
  | "code"
  | "cards"
  | "split"
  | "columns"
  | "eye"
  | "eyeOff"
  | "zoomIn"
  | "zoomOut"
  | "fit"
  | "maximize"
  | "minimize"
  | "panelOpen"
  | "panelClose"
  | "sliders"
  | "shield"
  | "shieldAlert"
  | "shieldCheck"
  | "copy"
  | "branch"
  | "search"
  | "upload"
  | "download"
  | "check"
  | "checkCircle"
  | "close"
  | "spark"
  | "folder"
  | "folderArchive"
  | "save"
  | "warn"
  | "error"
  | "user"
  | "link"
  | "star"
  | "target"
  | "lightbulb"
  | "scissors"
  | "loader"
  | "arrowRight"
  | "bot"
  | "chat"
  | "compass"
  | "flame"
  | "wand"
  | "building"
  | "calendar"
  | "reset"
  | "send"
  | "graduation"
  | "kanban"
  | "clock"
  | "clipboardCheck";

const ICON_MAP: Record<IconName, ComponentType<LucideProps>> = {
  logo: FileText,
  edit: Pencil,
  library: Layers,
  matrix: Target,
  refresh: RefreshCw,
  pdf: FileDown,
  package: FolderArchive,
  chevron: ChevronDown,
  chevronRight: ChevronRight,
  chevronLeft: ChevronLeft,
  plus: Plus,
  minus: Minus,
  trash: Trash2,
  up: ArrowUp,
  down: ArrowDown,
  back: ArrowLeft,
  code: Code2,
  cards: LayoutList,
  split: SquareSplitHorizontal,
  columns: Columns2,
  eye: Eye,
  eyeOff: EyeOff,
  zoomIn: ZoomIn,
  zoomOut: ZoomOut,
  fit: Scan,
  maximize: Maximize2,
  minimize: Minimize2,
  panelOpen: PanelRightOpen,
  panelClose: PanelRightClose,
  sliders: SlidersHorizontal,
  shield: Shield,
  shieldAlert: ShieldAlert,
  shieldCheck: ShieldCheck,
  copy: Copy,
  branch: GitBranch,
  search: Search,
  upload: Upload,
  download: Download,
  check: Check,
  checkCircle: CheckCircle2,
  close: X,
  spark: Sparkles,
  folder: Folder,
  folderArchive: FileArchive,
  save: Save,
  warn: AlertTriangle,
  error: AlertCircle,
  user: User,
  link: Link2,
  star: Star,
  target: LayoutGrid,
  lightbulb: Lightbulb,
  scissors: Scissors,
  loader: Loader2,
  arrowRight: ArrowRight,
  bot: Bot,
  chat: MessageSquare,
  compass: Compass,
  flame: Flame,
  wand: Wand2,
  building: Building2,
  calendar: CalendarClock,
  reset: RotateCcw,
  send: Send,
  graduation: GraduationCap,
  kanban: Kanban,
  clock: Clock,
  clipboardCheck: ClipboardCheck,
};

/** Unified 1.5px-stroke Lucide vector icon wrapper with zero emoji dependencies. */
export function Icon({
  name,
  size = 14,
  strokeWidth = 1.6,
  className,
}: {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  className?: string;
}) {
  const Comp = ICON_MAP[name] ?? FileText;
  return (
    <Comp
      size={size}
      strokeWidth={strokeWidth}
      className={className ? `rvs-icon ${className}` : "rvs-icon"}
      aria-hidden="true"
    />
  );
}

const FA_TO_LUCIDE: Record<string, ComponentType<LucideProps>> = {
  "graduation-cap": GraduationCap,
  "graduation.cap": GraduationCap,
  briefcase: Briefcase,
  "project-diagram": Network,
  "project.diagram": Network,
  user: User,
  users: Users,
  trophy: Trophy,
  award: Award,
  heart: Heart,
  "laptop-code": Code2,
  "laptop.code": Code2,
  code: Code2,
  star: Star,
  "folder-open": FolderOpen,
  "folder.open": FolderOpen,
  flask: FlaskConical,
  book: BookOpen,
  lightbulb: Lightbulb,
  tools: Wrench,
  language: Globe,
};

/** Vector icon for Typst `#fa[#...]` headings — replaces v1's emoji map cleanly. */
export function FaHeadingIcon({ icon, size = 13 }: { icon?: string; size?: number }) {
  const Comp = (icon && FA_TO_LUCIDE[icon]) || Hash;
  return <Comp size={size} strokeWidth={1.65} className="rvs-icon" aria-hidden="true" />;
}

const SECTION_TO_LUCIDE: Record<string, ComponentType<LucideProps>> = {
  education: GraduationCap,
  internship: Briefcase,
  project: Network,
  campus: Users,
  award: Trophy,
  volunteer: Heart,
  skill: Code2,
  summary: Star,
  other: FolderOpen,
};

/** Vector icon for ResumeSection categories in the two-tier XP library. */
export function SectionVectorIcon({ section, size = 14 }: { section?: string; size?: number }) {
  const norm = normalizeResumeSection(section);
  const Comp = SECTION_TO_LUCIDE[norm] ?? FolderOpen;
  return <Comp size={size} strokeWidth={1.65} className="rvs-icon" aria-hidden="true" />;
}

/**
 * Reversume brand mark: crisp geometric A4 sheet with reverse-target alignment lines,
 * rendered strictly in `currentColor` at 1.5px stroke for DSH sidebar & header slots.
 */
export function ReversumeArtwork({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      className={className ? `rvs-icon ${className}` : "rvs-icon"}
      aria-hidden="true"
    >
      <rect x="3.25" y="2.25" width="11.5" height="15.5" rx="1.75" stroke="currentColor" strokeWidth="1.5" />
      <path d="M6.25 6.25h5.5M6.25 9.25h5.5M6.25 12.25h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle
        cx="14.5"
        cy="14.5"
        r="3.5"
        fill="var(--dsw-alias-bg-base, #ffffff)"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="M13.3 14.5h2.4M14.5 13.3v2.4"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}
