import type { Archetype } from './types';

export type DeviceClass = 'phone' | 'tablet' | 'laptop' | 'desktop';

export type BrowserDeviceFacts = {
  userAgent: string;
  platform: string;
  uaModel: string;
  uaPlatform: string;
  uaPlatformVersion: string;
  uaArch: string;
  uaMobile: boolean | null;
  screenWidth: number | null;
  screenHeight: number | null;
  pixelRatio: number | null;
  maxTouchPoints: number | null;
  hardwareConcurrency: number | null;
  deviceMemoryGb: number | null;
  timezone: string;
  language: string;
};

export type BrowserDeviceSummary = {
  defaultName: string;
  deviceClass: DeviceClass;
  deviceClassLabel: string;
  os: string;
  arch: string;
  model: string;
  deviceLabel: string;
  archetype: Archetype;
  screen: string;
  timezone: string;
};

type NavigatorUADataLike = {
  platform?: string;
  mobile?: boolean;
  getHighEntropyValues?: (hints: string[]) => Promise<{
    model?: string;
    platform?: string;
    platformVersion?: string;
    architecture?: string;
  }>;
};

type NavigatorWithExtras = Navigator & {
  userAgentData?: NavigatorUADataLike;
  deviceMemory?: number;
};

const EMPTY_FACTS: BrowserDeviceFacts = {
  userAgent: '',
  platform: '',
  uaModel: '',
  uaPlatform: '',
  uaPlatformVersion: '',
  uaArch: '',
  uaMobile: null,
  screenWidth: null,
  screenHeight: null,
  pixelRatio: null,
  maxTouchPoints: null,
  hardwareConcurrency: null,
  deviceMemoryGb: null,
  timezone: '',
  language: '',
};

/** Reads real browser-reported device facts safely; returns empty values when unavailable. */
export function collectBrowserFacts(): BrowserDeviceFacts {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return EMPTY_FACTS;
  const nav = navigator as NavigatorWithExtras;
  const uaData = nav.userAgentData;
  let timezone = '';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  } catch {
    timezone = '';
  }
  const scr = typeof window.screen !== 'undefined' ? window.screen : null;
  return {
    userAgent: (nav.userAgent ?? '').slice(0, 400),
    platform: (nav.platform ?? '').slice(0, 80),
    uaModel: '',
    uaPlatform: (uaData?.platform ?? '').slice(0, 80),
    uaPlatformVersion: '',
    uaArch: '',
    uaMobile: typeof uaData?.mobile === 'boolean' ? uaData.mobile : null,
    screenWidth: scr && Number.isFinite(scr.width) && scr.width > 0 ? Math.round(scr.width) : null,
    screenHeight: scr && Number.isFinite(scr.height) && scr.height > 0 ? Math.round(scr.height) : null,
    pixelRatio: Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0 ? Math.round(window.devicePixelRatio * 100) / 100 : null,
    maxTouchPoints: Number.isFinite(nav.maxTouchPoints) ? Math.max(0, Math.min(64, Math.round(nav.maxTouchPoints))) : null,
    hardwareConcurrency: Number.isFinite(nav.hardwareConcurrency) && nav.hardwareConcurrency > 0 ? Math.round(nav.hardwareConcurrency) : null,
    deviceMemoryGb: typeof nav.deviceMemory === 'number' && Number.isFinite(nav.deviceMemory) && nav.deviceMemory > 0 ? nav.deviceMemory : null,
    timezone: timezone.slice(0, 80),
    language: (nav.language ?? '').slice(0, 32),
  };
}

/** Reads optional Chromium Client Hints high-entropy values; gracefully returns `{}` elsewhere. */
export async function readHighEntropyHints(): Promise<Partial<Pick<BrowserDeviceFacts, 'uaModel' | 'uaPlatform' | 'uaPlatformVersion' | 'uaArch'>>> {
  if (typeof navigator === 'undefined') return {};
  const uaData = (navigator as NavigatorWithExtras).userAgentData;
  if (!uaData?.getHighEntropyValues) return {};
  try {
    const res = await uaData.getHighEntropyValues(['model', 'platform', 'platformVersion', 'architecture']);
    return {
      ...(typeof res.model === 'string' && res.model.trim() ? { uaModel: res.model.trim().slice(0, 80) } : {}),
      ...(typeof res.platform === 'string' && res.platform.trim() ? { uaPlatform: res.platform.trim().slice(0, 80) } : {}),
      ...(typeof res.platformVersion === 'string' && res.platformVersion.trim() ? { uaPlatformVersion: res.platformVersion.trim().slice(0, 40) } : {}),
      ...(typeof res.architecture === 'string' && res.architecture.trim() ? { uaArch: res.architecture.trim().slice(0, 32) } : {}),
    };
  } catch {
    return {};
  }
}

const CLASS_LABEL: Record<DeviceClass, string> = {
  phone: 'Phone',
  tablet: 'Tablet',
  laptop: 'Laptop',
  desktop: 'Desktop',
};

const CLASS_ARCHETYPE: Record<DeviceClass, Archetype> = {
  phone: 'sbc',
  tablet: 'sbc',
  laptop: 'minipc',
  desktop: 'tower',
};

function cleanUaVersion(raw: string): string {
  return raw.replace(/_/g, '.').replace(/\.0(?:\.0)*$/, '').trim();
}

function parseAndroidModel(ua: string): string {
  const m = /Android[^;)]*;\s*([^;)]+?)\s+Build\//i.exec(ua);
  const candidate = m?.[1]?.trim() ?? '';
  if (!candidate || candidate === 'K' || /^wv$/i.test(candidate)) return '';
  return candidate.replace(/\s+/g, ' ').slice(0, 60);
}

function inferArch(facts: BrowserDeviceFacts): string {
  const uaArch = facts.uaArch.trim();
  if (uaArch) return uaArch.toLowerCase();
  const s = `${facts.userAgent} ${facts.platform}`.toLowerCase();
  if (/arm64|aarch64|iphone|ipad/.test(s)) return 'arm64';
  if (/\barmv\d|\barm\b/.test(s)) return 'arm';
  if (/x86_64|win64|wow64|amd64/.test(s)) return 'x86_64';
  if (/i[3-6]86|x86/.test(s)) return 'x86';
  return '';
}

/** Pure classifier turning real browser-reported facts into LabPal host metadata. */
export function describeBrowserDevice(facts: BrowserDeviceFacts, opts?: { fallbackLabel?: string }): BrowserDeviceSummary {
  const ua = facts.userAgent || '';
  const platform = (facts.uaPlatform || facts.platform || '').toLowerCase();
  const touch = (facts.maxTouchPoints ?? 0) > 1;
  const screen = facts.screenWidth && facts.screenHeight && facts.screenWidth > 0 && facts.screenHeight > 0 ? `${facts.screenWidth}×${facts.screenHeight}` : '';
  const timezone = (facts.timezone ?? '').trim();

  let os = 'Browser device';
  let deviceClass: DeviceClass = facts.uaMobile ? 'phone' : 'desktop';
  let deviceLabel = 'Browser device';

  if (/iPhone/i.test(ua)) {
    const v = /OS (\d+(?:[._]\d+){0,2})/i.exec(ua)?.[1];
    os = v ? `iOS ${cleanUaVersion(v)}` : 'iOS';
    deviceClass = 'phone';
    deviceLabel = 'Apple iPhone';
  } else if (/iPad/i.test(ua) || (/MacIntel/i.test(facts.platform) && touch) || (/Macintosh/i.test(ua) && touch)) {
    const v = /(?:CPU OS|OS) (\d+(?:[._]\d+){0,2})/i.exec(ua)?.[1];
    os = v ? `iPadOS ${cleanUaVersion(v)}` : 'iPadOS';
    deviceClass = 'tablet';
    deviceLabel = 'Apple iPad';
  } else if (/Android/i.test(ua) || platform.includes('android')) {
    const v = /Android\s+(\d+(?:\.\d+){0,2})/i.exec(ua)?.[1] || (facts.uaPlatformVersion ? cleanUaVersion(facts.uaPlatformVersion) : '');
    os = v ? `Android ${v}` : 'Android';
    const isPhone = facts.uaMobile === true || (facts.uaMobile === null && /Mobile/i.test(ua));
    deviceClass = isPhone ? 'phone' : 'tablet';
    const hintModel = facts.uaModel.trim();
    const uaModel = parseAndroidModel(ua);
    deviceLabel = hintModel || uaModel || (isPhone ? 'Android phone' : 'Android tablet');
  } else if (/CrOS/i.test(ua) || platform.includes('chrome')) {
    os = 'ChromeOS';
    deviceClass = 'laptop';
    deviceLabel = facts.uaModel.trim() || 'Chromebook';
  } else if (/Windows/i.test(ua) || platform.includes('win')) {
    const major = Number(facts.uaPlatformVersion.split('.')[0] ?? '');
    if (Number.isFinite(major) && major >= 13) os = 'Windows 11';
    else if (/Windows NT 10\.0/i.test(ua)) os = 'Windows 10';
    else if (/Windows NT 6\.3/i.test(ua)) os = 'Windows 8.1';
    else os = 'Windows';
    deviceClass = 'desktop';
    deviceLabel = facts.uaModel.trim() || 'Windows PC';
  } else if (/Mac OS X|Macintosh/i.test(ua) || platform.includes('mac')) {
    const v = /Mac OS X (\d+(?:[._]\d+){0,2})/i.exec(ua)?.[1];
    const ver = facts.uaPlatformVersion ? cleanUaVersion(facts.uaPlatformVersion) : v ? cleanUaVersion(v) : '';
    os = ver ? `macOS ${ver}` : 'macOS';
    deviceClass = 'desktop';
    deviceLabel = facts.uaModel.trim() || 'Apple Mac';
  } else if (/Linux/i.test(ua) || platform.includes('linux')) {
    os = 'Linux';
    deviceClass = 'desktop';
    deviceLabel = facts.uaModel.trim() || 'Linux device';
  }

  const deviceClassLabel = CLASS_LABEL[deviceClass];
  const archetype = CLASS_ARCHETYPE[deviceClass];
  const arch = inferArch(facts);
  const defaultName = opts?.fallbackLabel?.trim() || deviceLabel;
  const model = [deviceLabel, deviceClassLabel, screen, timezone].filter(Boolean).join(' · ').slice(0, 200);

  return {
    defaultName,
    deviceClass,
    deviceClassLabel,
    os: os.slice(0, 200),
    arch: arch.slice(0, 32),
    model,
    deviceLabel,
    archetype,
    screen,
    timezone,
  };
}
