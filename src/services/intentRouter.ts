import type { ToolName } from '../types/index.ts';

export type ParsedIntent =
  | { type: 'tool'; toolName: ToolName; args: Record<string, unknown> }
  | { type: 'start_away' }
  | { type: 'stop_away' }
  | null;

const PLATFORMS = ['youtube', 'google', 'github', 'amazon', 'wikipedia', 'reddit', 'maps'] as const;

export function parseDirectDesktopIntent(input: string): ParsedIntent {
  const raw = input.trim();
  const lower = raw.toLowerCase();

  // Away Monitor start / stop intents
  if (
    /\b(monitor (my )?pc|away mode|start away|i'?m (stepping|going) away|watch my pc)\b/i.test(lower)
  ) {
    return { type: 'start_away' };
  }
  if (/\b(i'?m back|stop away|end away|away report|what happened while)\b/i.test(lower)) {
    return { type: 'stop_away' };
  }

  // Multi-step browser + platform + search workflow (e.g. "open chrome and youtube and search for macbook")
  const searchMatch = raw.match(
    /(?:search(?:\s+for)?|look\s+up|find)\s+(.+)$/i,
  );
  const matchedPlatform = PLATFORMS.find((p) => lower.includes(p));
  const browser = lower.includes('edge')
    ? 'edge'
    : lower.includes('chrome')
      ? 'chrome'
      : 'default';

  if (searchMatch && (matchedPlatform || lower.includes('chrome') || lower.includes('edge') || lower.includes('browser'))) {
    const query = searchMatch[1].replace(/^(for|about)\s+/i, '').replace(/[.!?]+$/, '').trim();
    if (query) {
      return {
        type: 'tool',
        toolName: 'open_and_search',
        args: {
          browser: browser === 'default' ? 'chrome' : browser,
          platform: matchedPlatform || 'google',
          query,
        },
      };
    }
  }

  // Direct open website URL
  const urlMatch = raw.match(/https?:\/\/[^\s]+/i);
  if (urlMatch && /\b(open|go to|visit|launch)\b/i.test(lower)) {
    return {
      type: 'tool',
      toolName: 'open_website',
      args: { url: urlMatch[0] },
    };
  }

  // Direct open named platform without query (e.g. "open youtube")
  if (/\b(open|launch)\b/i.test(lower) && matchedPlatform && !searchMatch) {
    const homeUrls: Record<string, string> = {
      youtube: 'https://www.youtube.com',
      google: 'https://www.google.com',
      github: 'https://github.com',
      amazon: 'https://www.amazon.com',
      wikipedia: 'https://en.wikipedia.org',
      reddit: 'https://www.reddit.com',
      maps: 'https://www.google.com/maps',
    };
    return {
      type: 'tool',
      toolName: 'open_website',
      args: { url: homeUrls[matchedPlatform] },
    };
  }

  // Approved Windows apps
  const appKeywords = [
    'notepad',
    'calculator',
    'explorer',
    'settings',
    'terminal',
    'vscode',
    'visual studio code',
    'chrome',
    'edge',
    'spotify',
    'task manager',
  ];
  if (/^(open|launch|start)\s+/i.test(lower)) {
    const matchedApp = appKeywords.find((a) => lower.includes(a));
    if (matchedApp) {
      return {
        type: 'tool',
        toolName: 'open_application',
        args: { appName: matchedApp === 'visual studio code' ? 'vscode' : matchedApp },
      };
    }
  }

  // Volume controls
  if (/\b(volume up|increase volume|turn (up )?volume|louder)\b/i.test(lower)) {
    return { type: 'tool', toolName: 'adjust_volume', args: { action: 'up', steps: 3 } };
  }
  if (/\b(volume down|decrease volume|lower volume|quieter)\b/i.test(lower)) {
    return { type: 'tool', toolName: 'adjust_volume', args: { action: 'down', steps: 3 } };
  }
  if (/\b(mute (system|audio|volume)|unmute (system|audio|volume))\b/i.test(lower)) {
    return { type: 'tool', toolName: 'adjust_volume', args: { action: 'mute', steps: 1 } };
  }

  // Media controls
  if (/\b(pause|play|resume)\s*(music|media|video|playback)?\b/i.test(lower) && lower.length < 28) {
    return { type: 'tool', toolName: 'control_media', args: { action: 'play_pause' } };
  }
  if (/\b(next track|skip song|next song)\b/i.test(lower)) {
    return { type: 'tool', toolName: 'control_media', args: { action: 'next' } };
  }
  if (/\b(previous track|previous song|last song)\b/i.test(lower)) {
    return { type: 'tool', toolName: 'control_media', args: { action: 'previous' } };
  }

  // Battery & System Info
  if (/\b(battery|charge level|power status)\b/i.test(lower)) {
    return { type: 'tool', toolName: 'get_battery_status', args: {} };
  }
  if (/\b(system info|pc specs|cpu|ram usage|memory usage)\b/i.test(lower)) {
    return { type: 'tool', toolName: 'get_system_info', args: {} };
  }

  // Screenshot
  if (/\b(take a? ?screenshot|capture screen)\b/i.test(lower)) {
    return {
      type: 'tool',
      toolName: 'take_screenshot',
      args: { reason: 'Voice requested primary screen capture' },
    };
  }

  // Windows Error Diagnostics
  if (/\b(diagnose|windows error|bsod|0x800)\b/i.test(lower)) {
    return {
      type: 'tool',
      toolName: 'diagnose_windows_error',
      args: { symptom: raw },
    };
  }

  // Reminders
  const remMatch = raw.match(/remind\s+me\s+(?:to\s+)?(.+)/i);
  if (remMatch && remMatch[1].trim()) {
    return {
      type: 'tool',
      toolName: 'create_reminder',
      args: { title: remMatch[1].trim(), dueAt: 'Today' },
    };
  }

  // File search
  const fileMatch = raw.match(/(?:search|find)\s+(?:my\s+)?files?(?:\s+for)?\s*(.*)/i);
  if (fileMatch) {
    return {
      type: 'tool',
      toolName: 'search_files',
      args: { query: (fileMatch[1] || '').trim() },
    };
  }

  return null;
}
