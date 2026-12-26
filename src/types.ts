export type SegmentType = 'scripture' | 'lyrics' | 'slide' | 'sermon' | 'announcement';
export type LibraryCategory = 'song' | 'scripture' | 'deck';
export type ServiceStatus = 'draft' | 'live' | 'completed';
export type ScreenMode = 'live' | 'clear' | 'black' | 'logo';
export type ThemeMode = 'dark' | 'light';
export type WorkspaceView =
  | 'booth'
  | 'pacing'
  | 'schedule'
  | 'library'
  | 'bible'
  | 'translate'
  | 'remote'
  | 'settings';

export interface OutputLayersState {
  clearBackground: boolean;
  clearSlideText: boolean;
  clearOverlays: boolean;
  audioMuted: boolean;
  outputLocked: boolean;
}

export type ShortcutCategory = 'output' | 'navigation' | 'song' | 'editing' | 'general';

export type SettingsTab = 'general' | 'displays' | 'shortcuts' | 'history';

export type DisplayConnectorType =
  | 'hdmi'
  | 'displayport'
  | 'usbc'
  | 'vga'
  | 'dvi'
  | 'internal'
  | 'wireless'
  | 'unknown';

export type DisplayOrientation =
  | 'landscape'
  | 'portrait'
  | 'landscape-flipped'
  | 'portrait-flipped';

export type DisplayProjectionMode = 'extended' | 'mirrored';
export type DisplayAspectFitMode = 'contain' | 'cover' | 'fill';
export type DisplayTopology = 'single' | 'extended' | 'mirrored';

export type DisplayErrorCode =
  | 'no-external-display'
  | 'unsupported-resolution'
  | 'display-disconnected'
  | 'projection-failure'
  | 'wireless-failure'
  | 'audio-unavailable'
  | 'display-unavailable';

export interface DisplayModeInfo {
  width: number;
  height: number;
  refreshRateHz: number;
}

export interface DisplaySettingsState {
  selectedAudienceDisplayId: string | null;
  selectedStageDisplayId: string | null;
  projectionMode: DisplayProjectionMode;
  aspectFitMode: DisplayAspectFitMode;
  preferFullscreen: boolean;
  audioOutputDeviceId: string;
  autoRecoverOnDisconnect: boolean;
  wirelessConsentGranted: boolean;
}

export interface AudioOutputDeviceInfo {
  deviceId: string;
  label: string;
  isDefault: boolean;
  isDisplayAudio: boolean;
}

export type WirelessCastStatus = 'idle' | 'connecting' | 'connected' | 'error';

export type AudienceControlCommand =
  | 'next-slide'
  | 'prev-slide'
  | 'toggle-fullscreen'
  | 'exit-fullscreen';

export interface ServiceHistoryEntry {
  id: string;
  label: string;
  timestamp: number;
  segmentCountBefore: number;
  segmentCountAfter: number;
  before: ServiceSegment[];
  after: ServiceSegment[];
}

export type MediaFileKind = 'image' | 'video' | 'pdf' | 'audio' | 'other';

export interface MediaSlideRef {
  id: string;
  kind: MediaFileKind;
  mimeType: string;
  name: string;
  streamUrl?: string;
  pdfPage?: number;
  pdfTotalPages?: number;
  durationSec?: number;
}

export interface MediaPlaybackSync {
  mediaId: string;
  playing: boolean;
  muted: boolean;
  loop: boolean;
  seekSec?: number;
  updatedAtMs: number;
}

export interface StoredMediaRecord {
  id: string;
  name: string;
  originalName: string;
  kind: MediaFileKind;
  mimeType: string;
  sizeBytes: number;
  createdAt: number;
  updatedAt: number;
  width?: number;
  height?: number;
  durationSec?: number;
  pageCount?: number;
  thumbnailDataUrl?: string;
  blob: Blob;
}

export type StoredMediaMeta = Omit<StoredMediaRecord, 'blob'>;

export interface SlideItem {
  id: string;
  label: string;
  heading: string;
  body: string;
  footer: string;
  mediaRef?: MediaSlideRef;
}

export interface ServiceSegment {
  id: string;
  serviceId: string;
  ownerId: string;
  orderIndex: number;
  type: SegmentType;
  title: string;
  speaker: string;
  plannedDurationSec: number;
  actualDurationSec: number;
  stageNotes: string;
  slides: SlideItem[];
}

export interface ServicePlan {
  id: string;
  ownerId: string;
  title: string;
  dateLabel: string;
  targetEndTime: string;
  status: ServiceStatus;
}

export interface LibraryItem {
  id: string;
  ownerId: string;
  category: LibraryCategory;
  title: string;
  subtitle: string;
  slides: SlideItem[];
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  preferredTheme: ThemeMode;
  defaultTargetLang: string;
}

export interface ActiveProjectionPayload {
  serviceTitle: string;
  segmentId: string;
  segmentTitle: string;
  segmentType: SegmentType;
  slideIndex: number;
  totalSlides: number;
  slide: SlideItem | null;
  nextSlide: SlideItem | null;
  nextSegmentTitle: string | null;
  screenMode: ScreenMode;
  stageNotes: string;
  segmentRemainingSec: number;
  segmentPlannedSec: number;
  serviceVarianceSec: number;
  isServiceRunning: boolean;
  showTranslatedCaptions: boolean;
  translatedCaption: string;
  sourceCaption: string;
  mediaSync?: MediaPlaybackSync;
  outputLayers?: OutputLayersState;
  aspectFitMode?: DisplayAspectFitMode;
  audioOutputDeviceId?: string;
  backgroundMedia?: MediaSlideRef | null;
  backgroundOverlayOpacity?: number;
  monitorPreview?: {
    title: string;
    slide: SlideItem;
    source: 'scripture' | 'manual';
  } | null;
  updatedAtMs: number;
}

export interface CueSuggestion {
  id: string;
  title: string;
  subtitle: string;
  type: SegmentType;
  slide: SlideItem;
  slides?: SlideItem[];
  segmentId?: string;
  slideIndex?: number;
  reason: string;
  confidence: number;
  source: 'transcript' | 'semantic' | 'catalog';
  bibleRef?: {
    translationCode: string;
    bookNumber: number;
    chapterNumber: number;
    verseNumber: number;
  };
}

export interface PacingRecommendation {
  summary: string;
  statusLabel: string;
  adjustments: Array<{
    segmentId: string;
    segmentTitle: string;
    currentDurationSec: number;
    recommendedDurationSec: number;
    rationale: string;
  }>;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: string;
  suggestedSlides?: {
    title: string;
    type: SegmentType;
    slides: SlideItem[];
  };
}

export type BibleTestamentId = 'OT' | 'NT';
export type BibleHighlightColor = 'lime' | 'amber' | 'sky';

export interface BibleBookMeta {
  bookNumber: number;
  code: string;
  name: string;
  testament: BibleTestamentId;
  chaptersCount: number;
  aliases: string[];
}

export interface BibleCatalogEntry {
  code: string;
  name: string;
  language: string;
  licenseType: 'public-domain' | 'open-license' | 'licensed-import';
  licenseNote: string;
  bundlePath?: string;
  autoInstall?: boolean;
}

export interface InstalledBibleTranslation {
  id: string;
  code: string;
  name: string;
  language: string;
  licenseType: string;
  licenseNote: string;
  isDefault: boolean;
  installedAt: number;
  verseCount: number;
}

export interface BibleVerseRecord {
  translationId: string;
  bookNumber: number;
  chapterNumber: number;
  verseNumber: number;
  refKey: string;
  text: string;
}

export interface BibleSearchHit {
  translationId: string;
  translationCode: string;
  bookNumber: number;
  bookName: string;
  testamentId: BibleTestamentId;
  chapterNumber: number;
  verseNumber: number;
  refKey: string;
  text: string;
  isReferenceMatch?: boolean;
}

export interface BibleBookmarkRecord {
  id: string;
  translationId: string;
  bookNumber: number;
  chapterNumber: number;
  verseNumber: number;
  refKey: string;
  label: string;
  createdAt: number;
}

export interface BibleHighlightRecord {
  translationId: string;
  bookNumber: number;
  chapterNumber: number;
  verseNumber: number;
  color: BibleHighlightColor;
  updatedAt: number;
}

export interface BibleUserPrefs {
  preferredTranslation: string;
  lastBookNumber: number;
  lastChapterNumber: number;
  fontSizePx: number;
  showVerseNumbers: boolean;
  includeTranslationInSlide: boolean;
  versesPerSlide: 1 | 2 | 3 | 4;
}

export type RemotePermissionMode = 'full' | 'limited';
export type RemoteDeviceStatus = 'pending' | 'approved' | 'rejected' | 'disconnected';
export type RemoteDeviceKind = 'iphone' | 'android' | 'tablet' | 'browser';

export interface RemoteNetworkAddress {
  interfaceName: string;
  address: string;
  url: string;
}

export interface RemoteNetworkInfo {
  port: number;
  preferredOrigin: string;
  lanAddresses: RemoteNetworkAddress[];
}

export interface RemoteDeviceRecord {
  id: string;
  name: string;
  deviceType: RemoteDeviceKind;
  userAgent: string;
  ipAddress: string;
  status: RemoteDeviceStatus;
  permission: RemotePermissionMode;
  online: boolean;
  pairedAt: number;
  lastSeenAt: number;
}

export interface RemoteQueueSegmentSummary {
  id: string;
  title: string;
  type: SegmentType;
  speaker: string;
  plannedDurationSec: number;
  slides: SlideItem[];
}

export interface RemoteBibleTranslationSummary {
  code: string;
  name: string;
  language: string;
  isDefault: boolean;
  verseCount: number;
}

export interface RemoteSyncedState {
  serviceTitle: string;
  serviceDateLabel: string;
  targetEndTime: string;
  isServiceRunning: boolean;
  screenMode: ScreenMode;
  activeSegmentIdx: number;
  activeSlideIdx: number;
  isAdHoc: boolean;
  adHocTitle: string | null;
  adHocSlides: SlideItem[];
  adHocSlideIndex: number;
  activeSlide: SlideItem | null;
  nextSlide: SlideItem | null;
  nextSegmentTitle: string | null;
  segmentRemainingSec: number;
  serviceVarianceSec: number;
  segments: RemoteQueueSegmentSummary[];
  bibleTranslations: RemoteBibleTranslationSummary[];
  activeBibleTranslation: string;
  activeScriptureRef: string | null;
  updatedAtMs: number;
}

export type RemoteCommandAction =
  | 'slide:next'
  | 'slide:prev'
  | 'slide:goto'
  | 'service:play'
  | 'service:pause'
  | 'service:end'
  | 'output:mode'
  | 'output:toggle_hide'
  | 'queue:select'
  | 'queue:reorder'
  | 'queue:remove'
  | 'scripture:project'
  | 'scripture:queue';

