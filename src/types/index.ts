export type OrbState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'executing'
  | 'error';

export type AppScreen = 'assistant' | 'workspace' | 'settings' | 'about';

export type ThemePreset =
  | 'obsidian'
  | 'carbon'
  | 'titanium'
  | 'cobalt'
  | 'emerald'
  | 'amber'
  | 'crimson'
  | 'nordic'
  | 'sandstone'
  | 'bronze';

export type WorkspaceTab =
  | 'files'
  | 'tasks'
  | 'documents'
  | 'memory'
  | 'activity';

export type AIProviderId = 'openrouter' | 'ollama';

export type ToolRiskLevel = 'safe' | 'elevated' | 'sensitive';

export type ToolName =
  | 'open_application'
  | 'open_website'
  | 'search_files'
  | 'read_document'
  | 'take_screenshot'
  | 'adjust_volume'
  | 'control_media'
  | 'get_battery_status'
  | 'get_system_info'
  | 'create_reminder'
  | 'organize_files'
  | 'diagnose_windows_error'
  | 'open_and_search';

export interface ToolDefinition {
  name: ToolName;
  label: string;
  description: string;
  risk: ToolRiskLevel;
  defaultRequireApproval: boolean;
  windowsNativeOnly?: boolean;
  parameters: Record<string, unknown>;
}

export interface ToolCallInvocation {
  id: string;
  toolName: ToolName;
  args: Record<string, unknown>;
  status: 'pending_approval' | 'running' | 'completed' | 'denied' | 'failed';
  risk: ToolRiskLevel;
  previewSummary: string;
  result?: unknown;
  error?: string;
  executedAt?: string;
  durationMs?: number;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  model: string;
  provider: AIProviderId;
  timestamp: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
  model?: string;
  provider?: AIProviderId;
  usage?: TokenUsage;
  toolCalls?: ToolCallInvocation[];
  isVoiceInput?: boolean;
  error?: string;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface MemoryItem {
  id: string;
  category: 'preference' | 'fact' | 'workflow' | 'context';
  content: string;
  source: 'user_approved' | 'manual';
  createdAt: string;
  updatedAt: string;
  syncedToCloud?: boolean;
}

export interface ReminderItem {
  id: string;
  title: string;
  dueAt: string;
  notes?: string;
  completed: boolean;
  createdAt: string;
}

export interface GeneratedDocument {
  id: string;
  title: string;
  format: 'markdown' | 'text' | 'json';
  content: string;
  createdAt: string;
  updatedAt: string;
  conversationId?: string;
}

export interface ActionAuditEntry {
  id: string;
  toolName: ToolName;
  args: Record<string, unknown>;
  status: 'approved_and_executed' | 'auto_executed' | 'denied' | 'failed';
  summary: string;
  resultSummary?: string;
  error?: string;
  timestamp: string;
  durationMs?: number;
}

export interface WorkspaceFileEntry {
  name: string;
  relativePath: string;
  isDirectory: boolean;
  sizeBytes: number;
  modifiedAt: string;
  extension: string;
}

export interface ProviderStatus {
  runtime: 'tauri-windows' | 'web-express';
  openrouter: {
    configured: boolean;
    defaultModel: string;
  };
  ollama: {
    reachable: boolean;
    baseUrl: string;
    models: string[];
  };
  supabase: {
    configured: boolean;
  };
  authorizedRoot: string;
}

export interface ModelOption {
  id: string;
  name: string;
  provider: AIProviderId;
  contextLength?: number;
  pricingNote?: string;
}

export interface ShortcutConfig {
  accelerator: string;
  activateVoiceOnSummon: boolean;
  conflictWarning?: string | null;
}

export interface VoiceSettings {
  enabled: boolean;
  muted: boolean;
  showLiveTranscript: boolean;
  autoSpeakResponses: boolean;
  voiceName: string;
  rate: number;
  pitch: number;
  microphoneDeviceId: string;
  continuousListening: boolean;
  wakePhraseEnabled: boolean;
  wakePhrase: string;
}

export type OrbSize = 'compact' | 'standard' | 'large';

export interface DesktopSettings {
  assistantName: string;
  onboardingCompleted: boolean;
  theme: ThemePreset;
  orbSize: OrbSize;
  startWithWindows: boolean;
  minimizeToTray: boolean;
  nativeNotifications: boolean;
  orbAlwaysOnTop: boolean;
  orbCompactMode: boolean;
  accentIntensity: 'subtle' | 'balanced';
  awayMonitorEnabled: boolean;
}

export interface AwayMonitorEvent {
  id: string;
  timestamp: string;
  kind: 'file_added' | 'file_modified' | 'file_removed' | 'cpu_spike' | 'memory_spike' | 'focus_activity' | 'battery_change';
  detail: string;
}

export interface AwayMonitorReport {
  id: string;
  startedAt: string;
  endedAt: string;
  durationSeconds: number;
  peakCpuPercent: number;
  peakMemoryPercent: number;
  events: AwayMonitorEvent[];
  summary: string;
}

export interface PrivacySettings {
  authorizedFolders: string[];
  requireApprovalForElevated: boolean;
  requireApprovalForSensitive: boolean;
  toolApprovalOverrides: Partial<Record<ToolName, boolean>>;
  allowMemorySuggestions: boolean;
  syncPreferencesToCloud: boolean;
  syncMemoriesToCloud: boolean;
}

export interface AISettings {
  provider: AIProviderId;
  openrouterModel: string;
  customModelId: string;
  ollamaModel: string;
  fallbackToOllama: boolean;
  systemPersonality: string;
  temperature: number;
  timeoutSeconds: number;
  maxRetries: number;
}

export interface AppSettings {
  ai: AISettings;
  voice: VoiceSettings;
  shortcut: ShortcutConfig;
  desktop: DesktopSettings;
  privacy: PrivacySettings;
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  mode: 'supabase' | 'guest';
  lastSyncedAt?: string;
}
