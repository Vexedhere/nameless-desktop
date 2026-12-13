import type { ToolDefinition, ToolName } from '../types/index.ts';

export const TOOL_CATALOG: ToolDefinition[] = [
  {
    name: 'get_system_info',
    label: 'System Information',
    description: 'Inspect host OS, CPU model, core count, memory utilization, and system uptime.',
    risk: 'safe',
    defaultRequireApproval: false,
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'get_battery_status',
    label: 'Battery Status',
    description: 'Check current battery charge percentage and AC power connection state.',
    risk: 'safe',
    defaultRequireApproval: false,
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'search_files',
    label: 'Search Authorized Files',
    description: 'Search files and folders strictly inside user-authorized workspace directories.',
    risk: 'safe',
    defaultRequireApproval: false,
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Filename or partial path search query (empty returns all workspace files).',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'read_document',
    label: 'Read Permitted Document',
    description: 'Read text contents of a specific file inside an authorized workspace folder.',
    risk: 'safe',
    defaultRequireApproval: false,
    parameters: {
      type: 'object',
      properties: {
        relativePath: {
          type: 'string',
          description: 'Relative path inside the authorized workspace directory.',
        },
      },
      required: ['relativePath'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_reminder',
    label: 'Create Reminder',
    description: 'Schedule a persistent desktop reminder with title, due time, and optional notes.',
    risk: 'safe',
    defaultRequireApproval: false,
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Concise reminder title.' },
        dueAt: { type: 'string', description: 'ISO timestamp or human-readable due time.' },
        notes: { type: 'string', description: 'Optional context for the reminder.' },
      },
      required: ['title', 'dueAt'],
      additionalProperties: false,
    },
  },
  {
    name: 'open_website',
    label: 'Open Website',
    description: 'Validate and open an external http/https website URL.',
    risk: 'elevated',
    defaultRequireApproval: true,
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Valid http or https URL to open.' },
      },
      required: ['url'],
      additionalProperties: false,
    },
  },
  {
    name: 'open_application',
    label: 'Open Installed Application',
    description: 'Launch an approved Windows application from the validated allowlist (no arbitrary shell commands).',
    risk: 'elevated',
    defaultRequireApproval: true,
    windowsNativeOnly: true,
    parameters: {
      type: 'object',
      properties: {
        appName: {
          type: 'string',
          enum: [
            'notepad',
            'calculator',
            'explorer',
            'settings',
            'terminal',
            'vscode',
            'chrome',
            'edge',
            'spotify',
            'task manager',
          ],
          description: 'Allowlisted Windows application name.',
        },
      },
      required: ['appName'],
      additionalProperties: false,
    },
  },
  {
    name: 'adjust_volume',
    label: 'Adjust System Volume',
    description: 'Increase, decrease, or toggle mute on Windows master audio output.',
    risk: 'elevated',
    defaultRequireApproval: true,
    windowsNativeOnly: true,
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['up', 'down', 'mute'] },
        steps: { type: 'number', minimum: 1, maximum: 15, description: 'Number of volume steps.' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'control_media',
    label: 'Control Media Playback',
    description: 'Send Windows media transport controls (play/pause, next, previous, stop).',
    risk: 'elevated',
    defaultRequireApproval: true,
    windowsNativeOnly: true,
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['play_pause', 'next', 'previous', 'stop'] },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'take_screenshot',
    label: 'Capture Screenshot',
    description: 'Explicitly capture the primary display after user approval (never runs silently).',
    risk: 'sensitive',
    defaultRequireApproval: true,
    windowsNativeOnly: true,
    parameters: {
      type: 'object',
      properties: {
        reason: { type: 'string', description: 'Short explanation shown to the user before capture.' },
      },
      required: ['reason'],
      additionalProperties: false,
    },
  },
  {
    name: 'organize_files',
    label: 'Organize Approved Files',
    description: 'Move a file inside the authorized workspace into a target subfolder after explicit user approval.',
    risk: 'sensitive',
    defaultRequireApproval: true,
    parameters: {
      type: 'object',
      properties: {
        sourcePath: { type: 'string', description: 'Relative path of the file to move.' },
        targetFolder: { type: 'string', description: 'Relative subfolder inside the authorized workspace.' },
      },
      required: ['sourcePath', 'targetFolder'],
      additionalProperties: false,
    },
  },
  {
    name: 'diagnose_windows_error',
    label: 'Diagnose Windows Error',
    description: 'Inspect host system metrics and diagnose Windows error codes, update failures, or performance issues.',
    risk: 'safe',
    defaultRequireApproval: false,
    parameters: {
      type: 'object',
      properties: {
        symptom: {
          type: 'string',
          description: 'Windows error code (e.g. 0x80070005) or symptom description.',
        },
      },
      required: ['symptom'],
      additionalProperties: false,
    },
  },
  {
    name: 'open_and_search',
    label: 'Open Browser & Search',
    description:
      'Multi-step desktop workflow: open Chrome, Edge, or the default browser to YouTube, Google, GitHub, Amazon, Wikipedia, Reddit, or Google Maps and execute a search query (e.g. "open Chrome and YouTube and search for MacBook").',
    risk: 'elevated',
    defaultRequireApproval: true,
    parameters: {
      type: 'object',
      properties: {
        browser: {
          type: 'string',
          enum: ['chrome', 'edge', 'default'],
          description: 'Approved browser to launch.',
        },
        platform: {
          type: 'string',
          enum: ['youtube', 'google', 'github', 'amazon', 'wikipedia', 'reddit', 'maps'],
          description: 'Target search platform.',
        },
        query: {
          type: 'string',
          description: 'Search query to look up on the platform.',
        },
      },
      required: ['platform', 'query'],
      additionalProperties: false,
    },
  },
];

export const TOOL_MAP: Record<ToolName, ToolDefinition> = TOOL_CATALOG.reduce(
  (acc, tool) => {
    acc[tool.name] = tool;
    return acc;
  },
  {} as Record<ToolName, ToolDefinition>,
);

export function formatToolPreview(toolName: ToolName, args: Record<string, unknown>): string {
  switch (toolName) {
    case 'open_application':
      return `Launch approved Windows application "${String(args.appName ?? '')}"`;
    case 'open_website':
      return `Open external website ${String(args.url ?? '')}`;
    case 'search_files':
      return args.query
        ? `Search authorized workspace files matching "${String(args.query)}"`
        : 'List all files in the authorized workspace';
    case 'read_document':
      return `Read file "${String(args.relativePath ?? '')}" from authorized workspace`;
    case 'take_screenshot':
      return `Capture primary monitor screenshot (${String(args.reason ?? 'user requested')})`;
    case 'adjust_volume':
      return args.action === 'mute'
        ? 'Toggle Windows system audio mute'
        : `Adjust Windows volume ${String(args.action)} by ${String(args.steps ?? 2)} steps`;
    case 'control_media':
      return `Send media playback command: ${String(args.action ?? 'play_pause')}`;
    case 'get_battery_status':
      return 'Read system battery and power adapter status';
    case 'get_system_info':
      return 'Inspect host OS, CPU, RAM, and uptime metrics';
    case 'create_reminder':
      return `Create reminder "${String(args.title ?? '')}" due ${String(args.dueAt ?? '')}`;
    case 'organize_files':
      return `Move "${String(args.sourcePath ?? '')}" into folder "${String(args.targetFolder ?? '')}"`;
    case 'diagnose_windows_error':
      return `Diagnose Windows error / symptom: "${String(args.symptom ?? 'general system check')}"`;
    case 'open_and_search':
      return `Open ${String(args.browser || 'chrome')} → ${String(args.platform || 'youtube')} and search for "${String(args.query ?? '')}"`;
    default:
      return `Execute ${toolName}`;
  }
}

export function getOpenAIToolSchemas() {
  return TOOL_CATALOG.map((tool) => ({
    type: 'function' as const,
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  }));
}
