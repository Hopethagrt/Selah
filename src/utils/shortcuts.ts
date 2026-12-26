import type { ShortcutCategory, SlideItem } from '../types';

export type ShortcutActionId =
  // Output & Clear
  | 'output.clearAll'
  | 'output.clearBackground'
  | 'output.clearSlideTextOrRename'
  | 'output.clearOverlays'
  | 'output.clearAudio'
  | 'output.lock'
  | 'output.mute'
  | 'output.toggleScreen'
  | 'output.resync'
  | 'output.fullscreen'
  // Navigation
  | 'nav.nextSlide'
  | 'nav.prevSlide'
  | 'nav.firstSlide'
  | 'nav.lastSlide'
  | 'nav.nextSegment'
  | 'nav.prevSegment'
  | 'scripture.prev'
  | 'scripture.next'
  | 'nav.view1'
  | 'nav.view2'
  | 'nav.view3'
  | 'nav.view4'
  | 'nav.view5'
  | 'nav.view6'
  | 'nav.view7'
  | 'nav.boothTab1'
  | 'nav.boothTab2'
  | 'nav.boothTab3'
  | 'nav.drawerPrev'
  | 'nav.drawerNext'
  | 'nav.categoryPrev'
  | 'nav.categoryNext'
  | 'nav.search'
  | 'nav.quickSearch'
  | 'nav.focusMode'
  | 'nav.slideViewMode'
  | 'nav.togglePanels'
  // Song Jumps (reference entries in Settings + handled by live section buffer)
  | 'song.verse'
  | 'song.chorus'
  | 'song.preChorus'
  | 'song.bridge'
  | 'song.intro'
  | 'song.outro'
  | 'song.tag'
  // Editing & Clipboard
  | 'edit.selectAll'
  | 'edit.copy'
  | 'edit.cut'
  | 'edit.paste'
  | 'edit.duplicate'
  | 'edit.delete'
  | 'edit.undo'
  | 'edit.redo'
  | 'edit.bold'
  | 'edit.italic'
  | 'edit.underline'
  // General
  | 'general.newShow'
  | 'general.save'
  | 'general.export'
  | 'general.import'
  | 'general.importClipboard'
  | 'general.history'
  | 'general.shortcuts';

export interface ShortcutDefinition {
  id: ShortcutActionId;
  label: string;
  description: string;
  category: ShortcutCategory;
  defaultCombo: string;
  altCombo?: string;
  allowInInput?: boolean;
  editorOnly?: boolean;
  readOnlyPattern?: boolean;
  browserReservedNote?: string;
}

export interface ShortcutPrefs {
  showKeyHud: boolean;
  confirmLockedJump: boolean;
}

export const SHORTCUT_OVERRIDES_KEY = 'selahcue_shortcuts_v1';
export const SHORTCUT_PREFS_KEY = 'selahcue_shortcut_prefs_v1';

export const DEFAULT_SHORTCUT_PREFS: ShortcutPrefs = {
  showKeyHud: true,
  confirmLockedJump: true,
};

export const SHORTCUT_CATEGORY_LABELS: Record<'all' | ShortcutCategory, string> = {
  all: 'All',
  output: 'Output',
  navigation: 'Navigation',
  song: 'Song Jumps',
  editing: 'Editing',
  general: 'General',
};

export const FREESHOW_SHORTCUTS: ShortcutDefinition[] = [
  // Output & Clear
  {
    id: 'output.clearAll',
    label: 'Clear All / Dismiss',
    description: 'Close open modal or clear every active output layer',
    category: 'output',
    defaultCombo: 'Escape',
    allowInInput: true,
  },
  {
    id: 'output.clearBackground',
    label: 'Clear Background',
    description: 'Toggle background media layer off/on while keeping text',
    category: 'output',
    defaultCombo: 'F1',
  },
  {
    id: 'output.clearSlideTextOrRename',
    label: 'Clear Slide / Rename',
    description: 'Rename selected segment in Schedule or toggle slide text layer',
    category: 'output',
    defaultCombo: 'F2',
  },
  {
    id: 'output.clearOverlays',
    label: 'Clear Overlays',
    description: 'Toggle live captions and overlay layer off/on',
    category: 'output',
    defaultCombo: 'F3',
  },
  {
    id: 'output.clearAudio',
    label: 'Clear Audio',
    description: 'Stop active audio/media playback and mute output',
    category: 'output',
    defaultCombo: 'F4',
  },
  {
    id: 'output.lock',
    label: 'Lock Output',
    description: 'Freeze live Audience & Stage outputs against accidental cues',
    category: 'output',
    defaultCombo: 'Mod+L',
    browserReservedNote: 'Some browsers focus the address bar unless in app/fullscreen mode',
  },
  {
    id: 'output.mute',
    label: 'Mute Audio',
    description: 'Toggle master audio mute on projected media',
    category: 'output',
    defaultCombo: 'Mod+M',
  },
  {
    id: 'output.toggleScreen',
    label: 'Toggle Output Screen',
    description: 'Switch Audience output between Live and Black or open output',
    category: 'output',
    defaultCombo: 'Mod+O',
    altCombo: 'F5',
    browserReservedNote: 'Some browsers reserve Ctrl/Cmd+O for Open File; F5 works directly',
  },
  {
    id: 'output.resync',
    label: 'Update / Resync Output',
    description: 'Push an immediate fresh sync to Audience and Stage displays',
    category: 'output',
    defaultCombo: 'Mod+R',
    altCombo: 'Alt+R',
    browserReservedNote: 'Some browsers reserve Ctrl/Cmd+R for reload; Alt+R works everywhere',
  },
  {
    id: 'output.fullscreen',
    label: 'Toggle Fullscreen',
    description: 'Enter or exit fullscreen mode for clean presentation control',
    category: 'output',
    defaultCombo: 'F11',
    browserReservedNote: 'May be controlled by the OS window manager in some browsers',
  },

  // Navigation
  {
    id: 'nav.nextSlide',
    label: 'Next Slide',
    description: 'Advance to the next slide or next service segment',
    category: 'navigation',
    defaultCombo: 'ArrowRight',
    altCombo: 'Space',
  },
  {
    id: 'nav.prevSlide',
    label: 'Previous Slide',
    description: 'Step back to the previous slide or segment',
    category: 'navigation',
    defaultCombo: 'ArrowLeft',
    altCombo: 'PageUp',
  },
  {
    id: 'nav.firstSlide',
    label: 'First Slide',
    description: 'Jump to the opening slide of the active segment',
    category: 'navigation',
    defaultCombo: 'Home',
  },
  {
    id: 'nav.lastSlide',
    label: 'Last Slide',
    description: 'Jump to the final slide of the active segment',
    category: 'navigation',
    defaultCombo: 'End',
  },
  {
    id: 'nav.nextSegment',
    label: 'Next Service Item',
    description: 'Move down to the next segment in the Run of Show',
    category: 'navigation',
    defaultCombo: 'ArrowDown',
  },
  {
    id: 'nav.prevSegment',
    label: 'Previous Service Item',
    description: 'Move up to the previous segment in the Run of Show',
    category: 'navigation',
    defaultCombo: 'ArrowUp',
  },
  {
    id: 'scripture.prev',
    label: 'Previous Scripture Verse (Live)',
    description: 'Select the previous verse and project it directly to Main Output (Ctrl + ←)',
    category: 'navigation',
    defaultCombo: 'Mod+ArrowLeft',
  },
  {
    id: 'scripture.next',
    label: 'Next Scripture Verse (Live)',
    description: 'Select the next verse and project it directly to Main Output (Ctrl + →)',
    category: 'navigation',
    defaultCombo: 'Mod+ArrowRight',
  },
  {
    id: 'nav.view1',
    label: 'Open Booth',
    description: 'Switch workspace to the main Live Booth desk',
    category: 'navigation',
    defaultCombo: '1',
  },
  {
    id: 'nav.view2',
    label: 'Open Pacing',
    description: 'Switch workspace to Pacing & Timekeeper',
    category: 'navigation',
    defaultCombo: '2',
  },
  {
    id: 'nav.view3',
    label: 'Open Schedule',
    description: 'Switch workspace to Run of Show Schedule',
    category: 'navigation',
    defaultCombo: '3',
  },
  {
    id: 'nav.view4',
    label: 'Open Library',
    description: 'Switch workspace to Media & Slide Library',
    category: 'navigation',
    defaultCombo: '4',
  },
  {
    id: 'nav.view5',
    label: 'Open Bible Library',
    description: 'Switch workspace to Offline Bible Library',
    category: 'navigation',
    defaultCombo: '5',
  },
  {
    id: 'nav.view6',
    label: 'Open Translation',
    description: 'Switch workspace to Live Translation Studio',
    category: 'navigation',
    defaultCombo: '6',
  },
  {
    id: 'nav.view7',
    label: 'Open Mobile Control',
    description: 'Switch workspace to Mobile Remote Control',
    category: 'navigation',
    defaultCombo: '7',
  },
  {
    id: 'nav.boothTab1',
    label: 'Dock Tab: Scriptures',
    description: 'Switch Booth bottom dock to Scriptures',
    category: 'navigation',
    defaultCombo: 'Mod+1',
    browserReservedNote: 'Some browsers reserve Ctrl/Cmd+1–3 for switching browser tabs',
  },
  {
    id: 'nav.boothTab2',
    label: 'Dock Tab: Slides',
    description: 'Switch Booth bottom dock to Slides',
    category: 'navigation',
    defaultCombo: 'Mod+2',
    browserReservedNote: 'Some browsers reserve Ctrl/Cmd+1–3 for switching browser tabs',
  },
  {
    id: 'nav.boothTab3',
    label: 'Dock Tab: Songs',
    description: 'Switch Booth bottom dock to Songs',
    category: 'navigation',
    defaultCombo: 'Mod+3',
    browserReservedNote: 'Some browsers reserve Ctrl/Cmd+1–3 for switching browser tabs',
  },
  {
    id: 'nav.drawerPrev',
    label: 'Previous Dock Tab',
    description: 'Cycle backward through Scriptures, Slides, and Songs',
    category: 'navigation',
    defaultCombo: 'Mod+Alt+ArrowLeft',
  },
  {
    id: 'nav.drawerNext',
    label: 'Next Dock Tab',
    description: 'Cycle forward through Scriptures, Slides, and Songs',
    category: 'navigation',
    defaultCombo: 'Mod+Alt+ArrowRight',
  },
  {
    id: 'nav.categoryPrev',
    label: 'Previous Library Category',
    description: 'Cycle backward through All, Song, Scripture, and Deck filters',
    category: 'navigation',
    defaultCombo: 'Mod+ArrowUp',
  },
  {
    id: 'nav.categoryNext',
    label: 'Next Library Category',
    description: 'Cycle forward through All, Song, Scripture, and Deck filters',
    category: 'navigation',
    defaultCombo: 'Mod+ArrowDown',
  },
  {
    id: 'nav.search',
    label: 'Smart Search',
    description: 'Open Smart Match Search across songs, slides, and verses',
    category: 'navigation',
    defaultCombo: 'Mod+F',
    altCombo: '/',
  },
  {
    id: 'nav.quickSearch',
    label: 'Quick Ref / Cue Focus',
    description: 'Focus the quick Bible/phrase cue search box immediately',
    category: 'navigation',
    defaultCombo: 'Mod+G',
    altCombo: 'F8',
  },
  {
    id: 'nav.focusMode',
    label: 'Toggle Focus Mode',
    description: 'Hide sidebar distractions and expand the live desk',
    category: 'navigation',
    defaultCombo: 'Mod+Shift+F',
  },
  {
    id: 'nav.slideViewMode',
    label: 'Change Slide View',
    description: 'Cycle Booth bottom dock between Scriptures, Slides, and Songs',
    category: 'navigation',
    defaultCombo: 'Mod+Shift+V',
  },
  {
    id: 'nav.togglePanels',
    label: 'Toggle Side Panels',
    description: 'Expand or collapse the navigation sidebar rail',
    category: 'navigation',
    defaultCombo: 'Mod+T',
    altCombo: 'Alt+T',
    browserReservedNote: 'Ctrl/Cmd+T is reserved for new tab in browsers; use Alt+T',
  },

  // Song Section Jumps
  {
    id: 'song.verse',
    label: 'Jump to Verse',
    description: 'Type V, V1, V2… then Enter during a song, or bind a custom key',
    category: 'song',
    defaultCombo: 'V# + Enter',
  },
  {
    id: 'song.chorus',
    label: 'Jump to Chorus',
    description: 'Type C, C1, C2… then Enter during a song, or bind a custom key',
    category: 'song',
    defaultCombo: 'C# + Enter',
  },
  {
    id: 'song.preChorus',
    label: 'Jump to Pre-Chorus',
    description: 'Type P or P1… then Enter during a song, or bind a custom key',
    category: 'song',
    defaultCombo: 'P# + Enter',
  },
  {
    id: 'song.bridge',
    label: 'Jump to Bridge',
    description: 'Type B or B1… then Enter during a song, or bind a custom key',
    category: 'song',
    defaultCombo: 'B# + Enter',
  },
  {
    id: 'song.intro',
    label: 'Jump to Intro',
    description: 'Type I then Enter during a song, or bind a custom key',
    category: 'song',
    defaultCombo: 'I + Enter',
  },
  {
    id: 'song.outro',
    label: 'Jump to Outro',
    description: 'Type O then Enter during a song, or bind a custom key',
    category: 'song',
    defaultCombo: 'O + Enter',
  },
  {
    id: 'song.tag',
    label: 'Jump to Tag',
    description: 'Type T then Enter during a song, or bind a custom key',
    category: 'song',
    defaultCombo: 'T + Enter',
  },

  // Editing & Clipboard
  {
    id: 'edit.selectAll',
    label: 'Select All Segments',
    description: 'Select every segment in the active Run of Show queue',
    category: 'editing',
    defaultCombo: 'Mod+A',
  },
  {
    id: 'edit.copy',
    label: 'Copy Selected',
    description: 'Copy selected or active segment(s) to the clipboard',
    category: 'editing',
    defaultCombo: 'Mod+C',
  },
  {
    id: 'edit.cut',
    label: 'Cut Selected',
    description: 'Copy and remove selected or active segment(s) (undoable)',
    category: 'editing',
    defaultCombo: 'Mod+X',
  },
  {
    id: 'edit.paste',
    label: 'Paste Segments',
    description: 'Paste copied segments into the active Run of Show',
    category: 'editing',
    defaultCombo: 'Mod+V',
  },
  {
    id: 'edit.duplicate',
    label: 'Duplicate Selected',
    description: 'Duplicate the selected or active segment right into the queue',
    category: 'editing',
    defaultCombo: 'Mod+D',
  },
  {
    id: 'edit.delete',
    label: 'Delete Selected',
    description: 'Remove selected segments from the Run of Show (undoable)',
    category: 'editing',
    defaultCombo: 'Delete',
  },
  {
    id: 'edit.undo',
    label: 'Undo',
    description: 'Revert the last service schedule or clipboard edit',
    category: 'editing',
    defaultCombo: 'Mod+Z',
  },
  {
    id: 'edit.redo',
    label: 'Redo',
    description: 'Re-apply the most recently undone service edit',
    category: 'editing',
    defaultCombo: 'Mod+Y',
    altCombo: 'Mod+Shift+Z',
  },
  {
    id: 'edit.bold',
    label: 'Bold Text',
    description: 'Wrap selected text in **bold** while editing slide text',
    category: 'editing',
    defaultCombo: 'Mod+B',
    allowInInput: true,
    editorOnly: true,
  },
  {
    id: 'edit.italic',
    label: 'Italic Text',
    description: 'Wrap selected text in *italic* while editing slide text',
    category: 'editing',
    defaultCombo: 'Mod+I',
    allowInInput: true,
    editorOnly: true,
  },
  {
    id: 'edit.underline',
    label: 'Underline Text',
    description: 'Wrap selected text in __underline__ while editing slide text',
    category: 'editing',
    defaultCombo: 'Mod+U',
    allowInInput: true,
    editorOnly: true,
  },

  // General
  {
    id: 'general.newShow',
    label: 'New Slide Deck',
    description: 'Open the Slide & Lyric Builder to create a new deck',
    category: 'general',
    defaultCombo: 'Mod+N',
    altCombo: 'Alt+N',
    browserReservedNote: 'Ctrl/Cmd+N is reserved for new window in browsers; use Alt+N',
  },
  {
    id: 'general.save',
    label: 'Save Snapshot',
    description: 'Save a local backup snapshot of the current service immediately',
    category: 'general',
    defaultCombo: 'Mod+S',
    allowInInput: true,
  },
  {
    id: 'general.export',
    label: 'Export Service JSON',
    description: 'Download the active service plan and slides as a JSON file',
    category: 'general',
    defaultCombo: 'Mod+E',
  },
  {
    id: 'general.import',
    label: 'Import Audio / Slides',
    description: 'Open the Audio File Transcriber / Importer modal',
    category: 'general',
    defaultCombo: 'Mod+I',
  },
  {
    id: 'general.importClipboard',
    label: 'Import from Clipboard',
    description: 'Turn copied lyrics or notes into a new queued slide deck',
    category: 'general',
    defaultCombo: 'Mod+Alt+I',
  },
  {
    id: 'general.history',
    label: 'Action History',
    description: 'Open Settings → History to browse and revert past edits',
    category: 'general',
    defaultCombo: 'Mod+H',
  },
  {
    id: 'general.shortcuts',
    label: 'Keyboard Shortcuts',
    description: 'Open Settings → Shortcuts cheat sheet and key remapper',
    category: 'general',
    defaultCombo: 'Mod+/',
    altCombo: 'Mod+?',
    allowInInput: true,
  },
];

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

const KEY_NORMALIZE_MAP: Record<string, string> = {
  ' ': 'Space',
  Spacebar: 'Space',
  space: 'Space',
  Esc: 'Escape',
  esc: 'Escape',
  Left: 'ArrowLeft',
  left: 'ArrowLeft',
  Right: 'ArrowRight',
  right: 'ArrowRight',
  Up: 'ArrowUp',
  up: 'ArrowUp',
  Down: 'ArrowDown',
  down: 'ArrowDown',
  Del: 'Delete',
  del: 'Delete',
  Comma: ',',
  comma: ',',
  Period: '.',
  period: '.',
  Lt: '<',
  lt: '<',
  LessThan: '<',
  lessthan: '<',
  Gt: '>',
  gt: '>',
  GreaterThan: '>',
  greaterthan: '>',
  Slash: '/',
  slash: '/',
  Plus: '+',
  plus: '+',
  Minus: '-',
  minus: '-',
};

const IMPLIED_SHIFT_KEYS = new Set([
  '<',
  '>',
  '?',
  '!',
  '@',
  '#',
  '$',
  '%',
  '^',
  '&',
  '*',
  '(',
  ')',
  '_',
  '+',
  '{',
  '}',
  '|',
  ':',
  '"',
  '~',
]);

export function isSongJumpPatternCombo(combo: string | null | undefined): boolean {
  if (!combo) return false;
  return combo.includes('# + ') || /^[VCBPIOT]\s*\+\s*Enter$/i.test(combo.trim());
}

export function isModifierOnlyKey(key: string): boolean {
  return key === 'Control' || key === 'Meta' || key === 'Alt' || key === 'Shift';
}

export function eventToCombo(e: KeyboardEvent): string | null {
  if (isModifierOnlyKey(e.key)) return null;
  const parts: string[] = [];
  if (e.metaKey || e.ctrlKey) parts.push('Mod');
  if (e.altKey) parts.push('Alt');
  // Preserve Shift unless the key itself is already an implied shifted symbol (e.g. '<', '>', '?')
  if (e.shiftKey && !IMPLIED_SHIFT_KEYS.has(e.key)) parts.push('Shift');

  let key = KEY_NORMALIZE_MAP[e.key] ?? e.key;
  if (key.length === 1) {
    key = key.toUpperCase();
  }
  parts.push(key);
  return normalizeCombo(parts.join('+')) || null;
}

export function normalizeCombo(combo: string | null | undefined): string {
  if (!combo) return '';
  const cleaned = combo.trim();
  if (!cleaned) return '';
  if (isSongJumpPatternCombo(cleaned)) return cleaned;

  // Split on '+' while preserving a literal '+' key at the end (e.g. "Ctrl + +")
  const rawTokens = cleaned.endsWith('++')
    ? [...cleaned.slice(0, -2).split('+'), '+']
    : cleaned.split('+');

  let hasMod = false;
  let hasAlt = false;
  let hasShift = false;
  let mainKey = '';

  for (const part of rawTokens) {
    const trimmed = part.trim().replace(/^["'`]+|["'`]+$/g, '');
    if (!trimmed) continue;
    if (/^(cmd|command|ctrl|control|meta|mod)$/i.test(trimmed)) {
      hasMod = true;
      continue;
    }
    if (/^(opt|option|alt)$/i.test(trimmed)) {
      hasAlt = true;
      continue;
    }
    if (/^shift$/i.test(trimmed)) {
      hasShift = true;
      continue;
    }
    const mapped = KEY_NORMALIZE_MAP[trimmed] ?? KEY_NORMALIZE_MAP[trimmed.toLowerCase()] ?? trimmed;
    mainKey = mapped.length === 1 ? mapped.toUpperCase() : mapped;
  }

  if (!mainKey) return '';

  // Map Shift + , -> < and Shift + . -> > so manual "Ctrl+Shift+." and "Ctrl+>" match identically
  if (hasShift && mainKey === ',') {
    mainKey = '<';
    hasShift = false;
  } else if (hasShift && mainKey === '.') {
    mainKey = '>';
    hasShift = false;
  } else if (hasShift && IMPLIED_SHIFT_KEYS.has(mainKey)) {
    hasShift = false;
  }

  const out: string[] = [];
  if (hasMod) out.push('Mod');
  if (hasAlt) out.push('Alt');
  if (hasShift) out.push('Shift');
  out.push(mainKey);
  return out.join('+');
}

export function formatComboTokens(combo: string | null | undefined, mac = isMacPlatform()): string[] {
  if (!combo) return [];
  if (combo.includes('# + Enter') || combo.endsWith('+ Enter')) {
    return combo.split('+').map((t) => t.trim());
  }
  return combo.split('+').map((token) => {
    const t = token.trim();
    if (t === 'Mod') return mac ? '⌘' : 'Ctrl';
    if (t === 'Alt') return mac ? '⌥' : 'Alt';
    if (t === 'Shift') return mac ? '⇧' : 'Shift';
    if (t === 'ArrowLeft') return '←';
    if (t === 'ArrowRight') return '→';
    if (t === 'ArrowUp') return '↑';
    if (t === 'ArrowDown') return '↓';
    if (t === 'Escape') return 'Esc';
    if (t === 'Delete') return 'Del';
    return t;
  });
}

export function loadShortcutOverrides(): Partial<Record<ShortcutActionId, string | null>> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(SHORTCUT_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const normalized: Partial<Record<ShortcutActionId, string | null>> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (v === null) {
        normalized[k as ShortcutActionId] = null;
      } else if (typeof v === 'string') {
        const clean = normalizeCombo(v);
        if (clean) normalized[k as ShortcutActionId] = clean;
      }
    }
    return normalized;
  } catch {
    return {};
  }
}

export function saveShortcutOverrides(
  overrides: Partial<Record<ShortcutActionId, string | null>>,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SHORTCUT_OVERRIDES_KEY, JSON.stringify(overrides));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadShortcutPrefs(): ShortcutPrefs {
  if (typeof window === 'undefined') return DEFAULT_SHORTCUT_PREFS;
  try {
    const raw = window.localStorage.getItem(SHORTCUT_PREFS_KEY);
    if (!raw) return DEFAULT_SHORTCUT_PREFS;
    const parsed = JSON.parse(raw);
    return {
      showKeyHud: parsed?.showKeyHud !== false,
      confirmLockedJump: parsed?.confirmLockedJump !== false,
    };
  } catch {
    return DEFAULT_SHORTCUT_PREFS;
  }
}

export function saveShortcutPrefs(prefs: ShortcutPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SHORTCUT_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export function getEffectiveCombo(
  def: ShortcutDefinition,
  overrides: Partial<Record<ShortcutActionId, string | null>>,
): string | null {
  if (def.readOnlyPattern) return def.defaultCombo;
  if (Object.prototype.hasOwnProperty.call(overrides, def.id)) {
    return overrides[def.id] ?? null;
  }
  return def.defaultCombo;
}

export function detectShortcutConflicts(
  overrides: Partial<Record<ShortcutActionId, string | null>>,
): Map<ShortcutActionId, string[]> {
  const byCombo = new Map<string, ShortcutDefinition[]>();
  const register = (comboRaw: string | null | undefined, def: ShortcutDefinition) => {
    const combo = normalizeCombo(comboRaw);
    if (!combo || isSongJumpPatternCombo(combo)) return;
    const list = byCombo.get(combo) ?? [];
    if (!list.some((d) => d.id === def.id)) list.push(def);
    byCombo.set(combo, list);
  };

  for (const def of FREESHOW_SHORTCUTS) {
    const isCustom = Object.prototype.hasOwnProperty.call(overrides, def.id);
    register(getEffectiveCombo(def, overrides), def);
    if (!isCustom && def.altCombo) {
      register(def.altCombo, def);
    }
  }

  const conflicts = new Map<ShortcutActionId, string[]>();
  byCombo.forEach((defs) => {
    if (defs.length < 2) return;
    for (const def of defs) {
      const defIsEditorOnly = Boolean(def.editorOnly);
      const others = defs
        .filter((d) => {
          if (d.id === def.id) return false;
          // Inline rich-text Mod+B/I/U only run inside text inputs, never shadowing global shortcuts
          return defIsEditorOnly === Boolean(d.editorOnly);
        })
        .map((d) => d.label);
      if (others.length > 0) {
        const existing = new Set(conflicts.get(def.id) ?? []);
        others.forEach((label) => existing.add(label));
        conflicts.set(def.id, Array.from(existing));
      }
    }
  });
  return conflicts;
}

const SONG_PREFIX_PATTERNS: Array<{ code: string; regex: RegExp }> = [
  { code: 'P', regex: /\bpre[\s-]*chorus\b/i },
  { code: 'V', regex: /\bverse\b|\bv(?=\d|\b)/i },
  { code: 'C', regex: /\bchorus\b|\bc(?=\d|\b)/i },
  { code: 'B', regex: /\bbridge\b|\bb(?=\d|\b)/i },
  { code: 'I', regex: /\bintro\b|\bintroduction\b/i },
  { code: 'O', regex: /\boutro\b|\bending\b/i },
  { code: 'T', regex: /\btag\b|\binterlude\b|\bcoda\b/i },
];

export function isValidSongJumpPrefix(text: string): boolean {
  return /^[VCBPIOT]\d{0,2}$/i.test(text.trim());
}

/**
 * Resolves FreeShow-style song jumps like V, V1, V2, C, C2, P, B, I, O, T to a slide index.
 */
export function resolveSongJumpTarget(token: string, slides: SlideItem[]): number {
  const match = token.trim().toUpperCase().match(/^([VCBPIOT])(\d*)$/);
  if (!match || slides.length === 0) return -1;
  const [, letter, numStr] = match;
  const targetNum = numStr ? Number(numStr) : 1;
  const spec = SONG_PREFIX_PATTERNS.find((p) => p.code === letter);
  if (!spec) return -1;

  const matchingIndices: number[] = [];
  for (let i = 0; i < slides.length; i++) {
    const labelText = `${slides[i].label || ''} ${slides[i].heading || ''}`;
    // Prevent "Pre-Chorus" from matching "Chorus"
    if (letter === 'C' && /\bpre[\s-]*chorus\b/i.test(labelText)) continue;
    if (spec.regex.test(labelText)) {
      const numMatch = labelText.match(new RegExp(`${spec.regex.source}[^\\d]*(\\d+)`, 'i'));
      if (numMatch && Number(numMatch[1]) === targetNum) {
        return i;
      }
      matchingIndices.push(i);
    }
  }

  if (matchingIndices.length >= targetNum) {
    return matchingIndices[targetNum - 1];
  }
  return matchingIndices[0] ?? -1;
}

/**
 * Applies Markdown inline formatting around the active selection inside an input or textarea.
 */
export function applyInlineFormatting(
  el: HTMLInputElement | HTMLTextAreaElement,
  marker: '**' | '*' | '__',
): boolean {
  const start = el.selectionStart;
  const end = el.selectionEnd;
  if (start === null || end === null) return false;
  const value = el.value;
  const selected = value.slice(start, end);
  const replacement = selected ? `${marker}${selected}${marker}` : `${marker}${marker}`;
  const next = value.slice(0, start) + replacement + value.slice(end);

  const prototype =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
  if (setter) {
    setter.call(el, next);
  } else {
    el.value = next;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  const cursorStart = selected ? start + marker.length : start + marker.length;
  const cursorEnd = selected ? end + marker.length : start + marker.length;
  el.setSelectionRange(cursorStart, cursorEnd);
  return true;
}
