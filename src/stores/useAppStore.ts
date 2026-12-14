import { create } from 'zustand';
import { loadServerState, saveServerState } from '../services/bridge.ts';
import type {
  ActionAuditEntry,
  AppScreen,
  AppSettings,
  AwayMonitorEvent,
  AwayMonitorReport,
  ChatMessage,
  Conversation,
  GeneratedDocument,
  MemoryItem,
  ModelOption,
  OrbState,
  ProviderStatus,
  ReminderItem,
  TokenUsage,
  ToolCallInvocation,
  UserProfile,
  WorkspaceTab,
} from '../types/index.ts';

const LOCAL_STORAGE_KEY = 'nameless_desktop_state_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  ai: {
    provider: 'openrouter',
    openrouterModel: 'openai/gpt-4o-mini',
    customModelId: '',
    ollamaModel: 'llama3.2',
    fallbackToOllama: false,
    systemPersonality:
      'You are Nameless, a calm, concise, high-precision Windows desktop AI companion created by Nameless Labs. Give direct, actionable answers suitable for both reading and spoken voice playback. When computer actions are requested, use the available typed tools rather than inventing results.',
    temperature: 0.6,
    timeoutSeconds: 45,
    maxRetries: 2,
  },
  voice: {
    enabled: true,
    muted: false,
    showLiveTranscript: true,
    autoSpeakResponses: true,
    voiceName: '',
    rate: 1.05,
    pitch: 1.0,
    microphoneDeviceId: '',
    continuousListening: false,
    wakePhraseEnabled: false,
    wakePhrase: 'Hey Nameless',
  },
  shortcut: {
    accelerator: 'Ctrl+Shift+Q',
    activateVoiceOnSummon: true,
    conflictWarning: null,
  },
  desktop: {
    assistantName: 'Nameless',
    onboardingCompleted: false,
    theme: 'obsidian',
    orbSize: 'standard',
    startWithWindows: false,
    minimizeToTray: true,
    nativeNotifications: true,
    orbAlwaysOnTop: true,
    orbCompactMode: false,
    accentIntensity: 'balanced',
    awayMonitorEnabled: true,
  },
  privacy: {
    authorizedFolders: ['./nameless-workspace'],
    requireApprovalForElevated: true,
    requireApprovalForSensitive: true,
    toolApprovalOverrides: {},
    allowMemorySuggestions: true,
    syncPreferencesToCloud: false,
    syncMemoriesToCloud: false,
  },
};

function createEmptyConversation(): Conversation {
  const now = new Date().toISOString();
  return {
    id: `conv_${Date.now()}`,
    title: 'New Conversation',
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

interface AppStore {
  hydrated: boolean;
  activeScreen: AppScreen;
  activeWorkspaceTab: WorkspaceTab;
  orbOpen: boolean;
  orbState: OrbState;
  orbStatusText: string;
  orbError: string | null;
  liveTranscript: string;
  audioBands: number[];
  audioRms: number;
  activeToolLabel: string | null;

  providerStatus: ProviderStatus | null;
  availableModels: { openrouter: ModelOption[]; ollama: ModelOption[] };

  conversations: Conversation[];
  activeConversationId: string;
  memories: MemoryItem[];
  reminders: ReminderItem[];
  documents: GeneratedDocument[];
  auditHistory: ActionAuditEntry[];
  usageHistory: TokenUsage[];
  settings: AppSettings;
  userProfile: UserProfile;

  awayModeActive: boolean;
  awayStartedAt: string | null;
  awayLiveEvents: AwayMonitorEvent[];
  awayReports: AwayMonitorReport[];
  latestAwayReport: AwayMonitorReport | null;

  hydrate: () => Promise<void>;
  setAwayMode: (active: boolean) => void;
  pushAwayEvent: (ev: Omit<AwayMonitorEvent, 'id' | 'timestamp'>) => void;
  finalizeAwayReport: (report: AwayMonitorReport) => void;
  dismissLatestAwayReport: () => void;
  setActiveScreen: (screen: AppScreen) => void;
  setActiveWorkspaceTab: (tab: WorkspaceTab) => void;
  setOrbOpen: (open: boolean) => void;
  setOrbState: (state: OrbState, statusText?: string, error?: string | null) => void;
  setLiveTranscript: (text: string) => void;
  setAudioTelemetry: (bands: number[], rms: number) => void;
  setActiveToolLabel: (label: string | null) => void;
  setProviderStatus: (status: ProviderStatus) => void;
  setAvailableModels: (models: { openrouter: ModelOption[]; ollama: ModelOption[] }) => void;

  createConversation: () => string;
  selectConversation: (id: string) => void;
  deleteConversation: (id: string) => void;
  addMessage: (conversationId: string, msg: ChatMessage) => void;
  appendMessageDelta: (conversationId: string, messageId: string, delta: string) => void;
  updateMessage: (conversationId: string, messageId: string, patch: Partial<ChatMessage>) => void;
  updateToolCall: (
    conversationId: string,
    messageId: string,
    toolCallId: string,
    patch: Partial<ToolCallInvocation>,
  ) => void;

  addMemory: (item: Omit<MemoryItem, 'id' | 'createdAt' | 'updatedAt'>) => void;
  deleteMemory: (id: string) => void;
  addReminder: (item: Omit<ReminderItem, 'id' | 'createdAt' | 'completed'>) => ReminderItem;
  toggleReminder: (id: string) => void;
  deleteReminder: (id: string) => void;
  addDocument: (doc: Omit<GeneratedDocument, 'id' | 'createdAt' | 'updatedAt'>) => GeneratedDocument;
  deleteDocument: (id: string) => void;
  addAuditEntry: (entry: Omit<ActionAuditEntry, 'id' | 'timestamp'>) => void;
  recordUsage: (usage: TokenUsage) => void;
  updateSettings: (updater: (prev: AppSettings) => AppSettings) => void;
  setUserProfile: (profile: UserProfile) => void;
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePersist(getState: () => AppStore) {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    const s = getState();
    const snapshot = {
      conversations: s.conversations.slice(0, 40),
      activeConversationId: s.activeConversationId,
      memories: s.memories,
      reminders: s.reminders,
      documents: s.documents,
      auditHistory: s.auditHistory.slice(0, 150),
      usageHistory: s.usageHistory.slice(0, 200),
      awayReports: s.awayReports.slice(0, 20),
      settings: s.settings,
      userProfile: s.userProfile,
    };
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // ignore quota errors
    }
    void saveServerState(snapshot);
  }, 400);
}

const initialConv = createEmptyConversation();

export const useAppStore = create<AppStore>((set, get) => ({
  hydrated: false,
  activeScreen: 'assistant',
  activeWorkspaceTab: 'files',
  orbOpen: true,
  orbState: 'idle',
  orbStatusText: 'Ready · Ctrl+Shift+Q',
  orbError: null,
  liveTranscript: '',
  audioBands: new Array(24).fill(0.06),
  audioRms: 0,
  activeToolLabel: null,

  providerStatus: null,
  availableModels: { openrouter: [], ollama: [] },

  conversations: [initialConv],
  activeConversationId: initialConv.id,
  memories: [
    {
      id: 'mem_default_1',
      category: 'preference',
      content: 'Prefer concise, direct answers suitable for spoken desktop responses.',
      source: 'user_approved',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ],
  reminders: [],
  documents: [],
  auditHistory: [],
  usageHistory: [],
  settings: DEFAULT_SETTINGS,
  userProfile: {
    id: 'local_guest',
    email: 'guest@local.device',
    displayName: 'Local Guest',
    mode: 'guest',
  },

  awayModeActive: false,
  awayStartedAt: null,
  awayLiveEvents: [],
  awayReports: [],
  latestAwayReport: null,

  setAwayMode: (active) =>
    set((s) => ({
      awayModeActive: active,
      awayStartedAt: active ? new Date().toISOString() : null,
      awayLiveEvents: active ? [] : s.awayLiveEvents,
      latestAwayReport: active ? null : s.latestAwayReport,
    })),

  pushAwayEvent: (ev) =>
    set((s) => ({
      awayLiveEvents: [
        {
          ...ev,
          id: `away_ev_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          timestamp: new Date().toISOString(),
        },
        ...s.awayLiveEvents,
      ].slice(0, 50),
    })),

  finalizeAwayReport: (report) => {
    set((s) => ({
      awayModeActive: false,
      awayStartedAt: null,
      awayLiveEvents: [],
      latestAwayReport: report,
      awayReports: [report, ...s.awayReports].slice(0, 20),
    }));
    schedulePersist(get);
  },

  dismissLatestAwayReport: () => set({ latestAwayReport: null }),

  hydrate: async () => {
    let parsed: Record<string, unknown> = {};
    try {
      const serverData = await loadServerState();
      if (serverData && Object.keys(serverData).length > 0) {
        parsed = serverData;
      } else {
        const localRaw = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (localRaw) parsed = JSON.parse(localRaw) as Record<string, unknown>;
      }
    } catch {
      // keep defaults
    }

    set((state) => {
      const convs =
        Array.isArray(parsed.conversations) && parsed.conversations.length > 0
          ? (parsed.conversations as Conversation[])
          : state.conversations;
      const activeId =
        typeof parsed.activeConversationId === 'string' &&
        convs.some((c) => c.id === parsed.activeConversationId)
          ? parsed.activeConversationId
          : convs[0].id;

      const savedSettings = (parsed.settings as Partial<AppSettings> | undefined) ?? {};
      const mergedSettings: AppSettings = {
        ai: { ...DEFAULT_SETTINGS.ai, ...(savedSettings.ai ?? {}) },
        voice: { ...DEFAULT_SETTINGS.voice, ...(savedSettings.voice ?? {}) },
        shortcut: { ...DEFAULT_SETTINGS.shortcut, ...(savedSettings.shortcut ?? {}) },
        desktop: { ...DEFAULT_SETTINGS.desktop, ...(savedSettings.desktop ?? {}) },
        privacy: { ...DEFAULT_SETTINGS.privacy, ...(savedSettings.privacy ?? {}) },
      };

      return {
        hydrated: true,
        conversations: convs,
        activeConversationId: activeId,
        memories: Array.isArray(parsed.memories) ? (parsed.memories as MemoryItem[]) : state.memories,
        reminders: Array.isArray(parsed.reminders) ? (parsed.reminders as ReminderItem[]) : state.reminders,
        documents: Array.isArray(parsed.documents)
          ? (parsed.documents as GeneratedDocument[])
          : state.documents,
        auditHistory: Array.isArray(parsed.auditHistory)
          ? (parsed.auditHistory as ActionAuditEntry[])
          : state.auditHistory,
        usageHistory: Array.isArray(parsed.usageHistory)
          ? (parsed.usageHistory as TokenUsage[])
          : state.usageHistory,
        awayReports: Array.isArray(parsed.awayReports)
          ? (parsed.awayReports as AwayMonitorReport[])
          : state.awayReports,
        settings: mergedSettings,
        userProfile: parsed.userProfile && typeof parsed.userProfile === 'object'
          ? (parsed.userProfile as UserProfile)
          : state.userProfile,
      };
    });
  },

  setActiveScreen: (screen) => set({ activeScreen: screen }),
  setActiveWorkspaceTab: (tab) => set({ activeWorkspaceTab: tab }),
  setOrbOpen: (open) => set({ orbOpen: open }),
  setOrbState: (orbState, statusText, error = null) =>
    set((s) => ({
      orbState,
      orbStatusText: statusText ?? s.orbStatusText,
      orbError: error,
    })),
  setLiveTranscript: (liveTranscript) => set({ liveTranscript }),
  setAudioTelemetry: (audioBands, audioRms) => set({ audioBands, audioRms }),
  setActiveToolLabel: (activeToolLabel) => set({ activeToolLabel }),
  setProviderStatus: (providerStatus) => set({ providerStatus }),
  setAvailableModels: (availableModels) => set({ availableModels }),

  createConversation: () => {
    const conv = createEmptyConversation();
    set((s) => ({
      conversations: [conv, ...s.conversations],
      activeConversationId: conv.id,
    }));
    schedulePersist(get);
    return conv.id;
  },

  selectConversation: (id) => set({ activeConversationId: id }),

  deleteConversation: (id) => {
    set((s) => {
      const remaining = s.conversations.filter((c) => c.id !== id);
      if (remaining.length === 0) {
        const fresh = createEmptyConversation();
        return { conversations: [fresh], activeConversationId: fresh.id };
      }
      const nextActive = s.activeConversationId === id ? remaining[0].id : s.activeConversationId;
      return { conversations: remaining, activeConversationId: nextActive };
    });
    schedulePersist(get);
  },

  addMessage: (conversationId, msg) => {
    set((s) => ({
      conversations: s.conversations.map((c) => {
        if (c.id !== conversationId) return c;
        const isFirstUser = c.messages.length === 0 && msg.role === 'user';
        return {
          ...c,
          title: isFirstUser ? msg.content.slice(0, 52) : c.title,
          updatedAt: msg.createdAt,
          messages: [...c.messages, msg],
        };
      }),
    }));
    schedulePersist(get);
  },

  appendMessageDelta: (conversationId, messageId, delta) => {
    set((s) => ({
      conversations: s.conversations.map((c) => {
        if (c.id !== conversationId) return c;
        return {
          ...c,
          updatedAt: new Date().toISOString(),
          messages: c.messages.map((m) =>
            m.id === messageId ? { ...m, content: m.content + delta } : m,
          ),
        };
      }),
    }));
  },

  updateMessage: (conversationId, messageId, patch) => {
    set((s) => ({
      conversations: s.conversations.map((c) => {
        if (c.id !== conversationId) return c;
        return {
          ...c,
          updatedAt: new Date().toISOString(),
          messages: c.messages.map((m) => (m.id === messageId ? { ...m, ...patch } : m)),
        };
      }),
    }));
    schedulePersist(get);
  },

  updateToolCall: (conversationId, messageId, toolCallId, patch) => {
    set((s) => ({
      conversations: s.conversations.map((c) => {
        if (c.id !== conversationId) return c;
        return {
          ...c,
          messages: c.messages.map((m) => {
            if (m.id !== messageId || !m.toolCalls) return m;
            return {
              ...m,
              toolCalls: m.toolCalls.map((tc) => (tc.id === toolCallId ? { ...tc, ...patch } : tc)),
            };
          }),
        };
      }),
    }));
    schedulePersist(get);
  },

  addMemory: (item) => {
    const now = new Date().toISOString();
    const next: MemoryItem = {
      ...item,
      id: `mem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: now,
      updatedAt: now,
    };
    set((s) => ({ memories: [next, ...s.memories] }));
    schedulePersist(get);
  },

  deleteMemory: (id) => {
    set((s) => ({ memories: s.memories.filter((m) => m.id !== id) }));
    schedulePersist(get);
  },

  addReminder: (item) => {
    const next: ReminderItem = {
      ...item,
      id: `rem_${Date.now()}`,
      completed: false,
      createdAt: new Date().toISOString(),
    };
    set((s) => ({ reminders: [next, ...s.reminders] }));
    schedulePersist(get);
    return next;
  },

  toggleReminder: (id) => {
    set((s) => ({
      reminders: s.reminders.map((r) => (r.id === id ? { ...r, completed: !r.completed } : r)),
    }));
    schedulePersist(get);
  },

  deleteReminder: (id) => {
    set((s) => ({ reminders: s.reminders.filter((r) => r.id !== id) }));
    schedulePersist(get);
  },

  addDocument: (doc) => {
    const now = new Date().toISOString();
    const next: GeneratedDocument = {
      ...doc,
      id: `doc_${Date.now()}`,
      createdAt: now,
      updatedAt: now,
    };
    set((s) => ({ documents: [next, ...s.documents] }));
    schedulePersist(get);
    return next;
  },

  deleteDocument: (id) => {
    set((s) => ({ documents: s.documents.filter((d) => d.id !== id) }));
    schedulePersist(get);
  },

  addAuditEntry: (entry) => {
    const next: ActionAuditEntry = {
      ...entry,
      id: `audit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
    };
    set((s) => ({ auditHistory: [next, ...s.auditHistory].slice(0, 150) }));
    schedulePersist(get);
  },

  recordUsage: (usage) => {
    set((s) => ({ usageHistory: [usage, ...s.usageHistory].slice(0, 200) }));
    schedulePersist(get);
  },

  updateSettings: (updater) => {
    set((s) => ({ settings: updater(s.settings) }));
    schedulePersist(get);
  },

  setUserProfile: (userProfile) => {
    set({ userProfile });
    schedulePersist(get);
  },
}));
