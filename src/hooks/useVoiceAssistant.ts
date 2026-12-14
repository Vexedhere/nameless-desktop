import { useCallback, useEffect, useRef } from 'react';
import { awayMonitor } from '../services/awayMonitor.ts';
import {
  executeComputerTool,
  hideNativeOrbWindow,
  isTauriRuntime,
  notifyDesktop,
  streamChat,
} from '../services/bridge.ts';
import { parseDirectDesktopIntent } from '../services/intentRouter.ts';
import { formatToolPreview, TOOL_MAP } from '../services/toolCatalog.ts';
import { voiceEngine } from '../services/voiceEngine.ts';
import { useAppStore } from '../stores/useAppStore.ts';
import type { ChatMessage, ReminderItem, ToolCallInvocation, ToolName } from '../types/index.ts';

function matchesShortcutEvent(e: KeyboardEvent, accelerator: string): boolean {
  const parts = accelerator.split('+').map((p) => p.trim().toLowerCase());
  const needsCtrl = parts.includes('ctrl') || parts.includes('control');
  const needsShift = parts.includes('shift');
  const needsAlt = parts.includes('alt');
  const needsMeta = parts.includes('meta') || parts.includes('cmd') || parts.includes('super');
  const keyPart = parts.find(
    (p) => !['ctrl', 'control', 'shift', 'alt', 'meta', 'cmd', 'super'].includes(p),
  );

  if (!keyPart) return false;
  const pressedKey = e.key === ' ' ? 'space' : e.key.toLowerCase();
  return (
    e.ctrlKey === needsCtrl &&
    e.shiftKey === needsShift &&
    e.altKey === needsAlt &&
    e.metaKey === needsMeta &&
    pressedKey === keyPart
  );
}

export function useVoiceAssistant() {
  const abortControllerRef = useRef<AbortController | null>(null);
  const store = useAppStore;

  const interruptAll = useCallback(() => {
    voiceEngine.cancelSpeech();
    voiceEngine.stopListening();
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    const s = store.getState();
    s.setLiveTranscript('');
    s.setActiveToolLabel(null);
    s.setOrbState('idle', `Ready · ${s.settings.shortcut.accelerator}`, null);
  }, [store]);

  const speakResponseIfEnabled = useCallback(
    (text: string) => {
      const s = store.getState();
      if (
        !s.settings.voice.enabled ||
        s.settings.voice.muted ||
        !s.settings.voice.autoSpeakResponses ||
        !text.trim()
      ) {
        s.setOrbState('idle', `Ready · ${s.settings.shortcut.accelerator}`, null);
        return;
      }
      voiceEngine.speak(text, {
        voiceName: s.settings.voice.voiceName,
        rate: s.settings.voice.rate,
        pitch: s.settings.voice.pitch,
        onStart: () => {
          store.getState().setOrbState('speaking', 'Speaking — tap orb or Esc to interrupt', null);
        },
        onEnd: () => {
          const latest = store.getState();
          if (latest.orbState === 'speaking') {
            latest.setOrbState('idle', `Ready · ${latest.settings.shortcut.accelerator}`, null);
          }
        },
        onError: (err) => {
          store.getState().setOrbState('error', 'Voice playback error', err);
        },
      });
    },
    [store],
  );

  const shouldRequireApproval = useCallback(
    (toolName: ToolName): boolean => {
      const { privacy } = store.getState().settings;
      if (toolName in privacy.toolApprovalOverrides) {
        return Boolean(privacy.toolApprovalOverrides[toolName]);
      }
      const def = TOOL_MAP[toolName];
      if (!def) return true;
      if (def.risk === 'sensitive') return privacy.requireApprovalForSensitive;
      if (def.risk === 'elevated') return privacy.requireApprovalForElevated;
      return def.defaultRequireApproval;
    },
    [store],
  );

  const startAwayMonitor = useCallback(async () => {
    const s = store.getState();
    s.setAwayMode(true);
    s.setOrbState('idle', 'Away Monitor active — watching PC telemetry & workspace', null);
    await awayMonitor.start((ev) => {
      store.getState().pushAwayEvent(ev);
    });
    const name = s.settings.desktop.assistantName || 'Nameless';
    speakResponseIfEnabled(
      `Away Monitor armed. ${name} is watching your PC and authorized workspace while you are away.`,
    );
  }, [speakResponseIfEnabled, store]);

  const stopAwayMonitorAndReport = useCallback(async () => {
    const s = store.getState();
    if (!s.awayModeActive) return;
    const report = await awayMonitor.stopAndBuildReport();
    s.finalizeAwayReport(report);
    s.setOrbState('idle', 'Welcome back — Away Report ready', null);
    if (s.settings.desktop.nativeNotifications) {
      void notifyDesktop('Away Activity Report', report.summary);
    }
    speakResponseIfEnabled(`Welcome back. ${report.summary}`);
  }, [speakResponseIfEnabled, store]);

  const runToolInvocation = useCallback(
    async (
      conversationId: string,
      messageId: string,
      invocation: ToolCallInvocation,
      approvedExplicitly: boolean,
    ) => {
      const s = store.getState();
      const def = TOOL_MAP[invocation.toolName];
      s.setActiveToolLabel(def?.label || invocation.toolName);
      s.setOrbState('executing', `Running ${def?.label || invocation.toolName}...`, null);
      s.updateToolCall(conversationId, messageId, invocation.id, { status: 'running' });

      const exec = await executeComputerTool(
        invocation.toolName,
        invocation.args,
        s.settings.privacy.authorizedFolders,
      );

      if (exec.ok) {
        if (invocation.toolName === 'create_reminder' && exec.result && typeof exec.result === 'object') {
          const r = exec.result as Partial<ReminderItem>;
          s.addReminder({
            title: String(r.title || invocation.args.title || 'Reminder'),
            dueAt: String(r.dueAt || invocation.args.dueAt || 'Today'),
            notes: r.notes ? String(r.notes) : undefined,
          });
          if (s.settings.desktop.nativeNotifications) {
            void notifyDesktop('Reminder scheduled', String(r.title || invocation.args.title));
          }
        }

        s.updateToolCall(conversationId, messageId, invocation.id, {
          status: 'completed',
          result: exec.result,
          executedAt: new Date().toISOString(),
          durationMs: exec.durationMs,
        });

        s.addAuditEntry({
          toolName: invocation.toolName,
          args: invocation.args,
          status: approvedExplicitly ? 'approved_and_executed' : 'auto_executed',
          summary: invocation.previewSummary,
          resultSummary:
            typeof exec.result === 'string'
              ? exec.result
              : JSON.stringify(exec.result).slice(0, 180),
          durationMs: exec.durationMs,
        });

        s.setActiveToolLabel(null);
        s.setOrbState('idle', `Completed ${def?.label || invocation.toolName}`, null);

        if (exec.result && typeof exec.result === 'object' && 'message' in exec.result) {
          speakResponseIfEnabled(String((exec.result as { message?: unknown }).message || 'Done.'));
        }
        return exec.result;
      } else {
        s.updateToolCall(conversationId, messageId, invocation.id, {
          status: 'failed',
          error: exec.error || 'Tool execution failed',
          executedAt: new Date().toISOString(),
          durationMs: exec.durationMs,
        });

        s.addAuditEntry({
          toolName: invocation.toolName,
          args: invocation.args,
          status: 'failed',
          summary: invocation.previewSummary,
          error: exec.error,
          durationMs: exec.durationMs,
        });

        s.setActiveToolLabel(null);
        s.setOrbState('error', 'Action failed', exec.error || 'Execution error');
        return null;
      }
    },
    [speakResponseIfEnabled, store],
  );

  const denyToolInvocation = useCallback(
    (conversationId: string, messageId: string, invocation: ToolCallInvocation) => {
      const s = store.getState();
      s.updateToolCall(conversationId, messageId, invocation.id, {
        status: 'denied',
        executedAt: new Date().toISOString(),
      });
      s.addAuditEntry({
        toolName: invocation.toolName,
        args: invocation.args,
        status: 'denied',
        summary: invocation.previewSummary,
      });
      s.setOrbState('idle', 'Action canceled', null);
    },
    [store],
  );

  const invokeDirectTool = useCallback(
    async (toolName: ToolName, args: Record<string, unknown>) => {
      const s = store.getState();
      const def = TOOL_MAP[toolName];
      if (!def) return;
      const convId = s.activeConversationId;
      const msgId = `msg_tool_${Date.now()}`;
      const requiresApproval = shouldRequireApproval(toolName);
      const tc: ToolCallInvocation = {
        id: `tc_${Date.now()}`,
        toolName,
        args,
        status: requiresApproval ? 'pending_approval' : 'running',
        risk: def.risk,
        previewSummary: formatToolPreview(toolName, args),
      };

      s.addMessage(convId, {
        id: msgId,
        role: 'assistant',
        content: requiresApproval
          ? `Ready to run ${def.label}. Please approve below.`
          : `Running ${def.label}...`,
        createdAt: new Date().toISOString(),
        toolCalls: [tc],
      });

      if (!requiresApproval) {
        await runToolInvocation(convId, msgId, tc, false);
      } else {
        s.setOrbState('executing', `Confirm ${def.label}`, null);
        speakResponseIfEnabled(`Please confirm: ${tc.previewSummary}`);
      }
    },
    [runToolInvocation, shouldRequireApproval, speakResponseIfEnabled, store],
  );

  const sendMessage = useCallback(
    async (rawText: string, options?: { isVoiceInput?: boolean }) => {
      const trimmed = rawText.trim();
      if (!trimmed) return;

      voiceEngine.cancelSpeech();

      const s = store.getState();
      const conversationId = s.activeConversationId;
      const now = new Date().toISOString();

      const userMsg: ChatMessage = {
        id: `msg_u_${Date.now()}`,
        role: 'user',
        content: trimmed,
        createdAt: now,
        isVoiceInput: options?.isVoiceInput,
      };
      s.addMessage(conversationId, userMsg);

      // Fast direct desktop intent routing (Chrome/YouTube search, Away Mode, media, battery, reminders, etc.)
      const directIntent = parseDirectDesktopIntent(trimmed);
      if (directIntent) {
        if (directIntent.type === 'start_away') {
          await startAwayMonitor();
          return;
        }
        if (directIntent.type === 'stop_away') {
          await stopAwayMonitorAndReport();
          return;
        }
        if (directIntent.type === 'tool') {
          await invokeDirectTool(directIntent.toolName, directIntent.args);
          return;
        }
      }

      const assistantMsgId = `msg_a_${Date.now() + 1}`;
      const selectedModel =
        s.settings.ai.provider === 'openrouter'
          ? s.settings.ai.customModelId.trim() || s.settings.ai.openrouterModel
          : s.settings.ai.ollamaModel;

      const assistantPlaceholder: ChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        createdAt: new Date().toISOString(),
        model: selectedModel,
        provider: s.settings.ai.provider,
        toolCalls: [],
      };
      s.addMessage(conversationId, assistantPlaceholder);
      s.setOrbState('thinking', `Thinking (${selectedModel})...`, null);

      const aiName = s.settings.desktop.assistantName || 'Nameless';
      const memoryContext =
        s.memories.length > 0
          ? `\n\nUser-approved memories:\n${s.memories
              .slice(0, 12)
              .map((m) => `- [${m.category}] ${m.content}`)
              .join('\n')}`
          : '';

      const conv = store.getState().conversations.find((c) => c.id === conversationId);
      const historyMessages = (conv?.messages ?? [])
        .filter((m) => m.id !== assistantMsgId && m.content.trim())
        .slice(-14)
        .map((m) => ({ role: m.role, content: m.content }));

      const apiMessages = [
        {
          role: 'system',
          content: `Your name is ${aiName}. ${s.settings.ai.systemPersonality}${memoryContext}`,
        },
        ...historyMessages,
      ];

      const controller = new AbortController();
      abortControllerRef.current = controller;

      let pendingToolCalls: ToolCallInvocation[] = [];

      try {
        const result = await streamChat({
          provider: s.settings.ai.provider,
          model: selectedModel,
          ollamaModel: s.settings.ai.ollamaModel,
          fallbackToOllama: s.settings.ai.fallbackToOllama,
          messages: apiMessages,
          temperature: s.settings.ai.temperature,
          timeoutSeconds: s.settings.ai.timeoutSeconds,
          maxRetries: s.settings.ai.maxRetries,
          enableTools: true,
          signal: controller.signal,
          onDelta: (chunk, meta) => {
            store.getState().appendMessageDelta(conversationId, assistantMsgId, chunk);
            if (meta.provider !== s.settings.ai.provider || meta.model !== selectedModel) {
              store.getState().updateMessage(conversationId, assistantMsgId, {
                provider: meta.provider,
                model: meta.model,
              });
            }
          },
          onToolCalls: (calls) => {
            pendingToolCalls = calls
              .filter((c) => c.name in TOOL_MAP)
              .map((c) => {
                const def = TOOL_MAP[c.name];
                const requiresApproval = shouldRequireApproval(c.name);
                return {
                  id: c.id,
                  toolName: c.name,
                  args: c.args,
                  status: requiresApproval ? 'pending_approval' : 'running',
                  risk: def.risk,
                  previewSummary: formatToolPreview(c.name, c.args),
                };
              });
            store.getState().updateMessage(conversationId, assistantMsgId, {
              toolCalls: pendingToolCalls,
            });
          },
          onUsage: (usage) => {
            store.getState().recordUsage(usage);
            store.getState().updateMessage(conversationId, assistantMsgId, { usage });
          },
        });

        if (pendingToolCalls.length > 0) {
          for (const tc of pendingToolCalls) {
            if (tc.status === 'running') {
              await runToolInvocation(conversationId, assistantMsgId, tc, false);
            } else {
              store
                .getState()
                .setOrbState('executing', `Confirm ${TOOL_MAP[tc.toolName]?.label}`, null);
            }
          }
        }

        if (result.fullText.trim()) {
          speakResponseIfEnabled(result.fullText);
        } else if (pendingToolCalls.some((t) => t.status === 'pending_approval')) {
          store.getState().updateMessage(conversationId, assistantMsgId, {
            content: 'Action prepared below. Confirm when ready.',
          });
          speakResponseIfEnabled('Please confirm the action on screen.');
        } else if (pendingToolCalls.length > 0) {
          store.getState().updateMessage(conversationId, assistantMsgId, {
            content: 'Done. Results are shown below.',
          });
        } else {
          store.getState().setOrbState('idle', `Ready · ${s.settings.shortcut.accelerator}`, null);
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') {
          store.getState().setOrbState('idle', 'Interrupted', null);
          return;
        }
        const message = err instanceof Error ? err.message : typeof err === 'string' ? err : err && typeof err === 'object' ? JSON.stringify(err) : 'Unknown AI provider error. Check the selected provider, model, and network connection.';
        store.getState().updateMessage(conversationId, assistantMsgId, {
          error: message,
        });
        store.getState().setOrbState('error', 'AI request failed', message);
      } finally {
        abortControllerRef.current = null;
      }
    },
    [
      invokeDirectTool,
      runToolInvocation,
      shouldRequireApproval,
      speakResponseIfEnabled,
      startAwayMonitor,
      stopAwayMonitorAndReport,
      store,
    ],
  );

  const startVoiceCapture = useCallback(async () => {
    const s = store.getState();
    voiceEngine.cancelSpeech();

    const aiName = s.settings.desktop.assistantName || 'Nameless';
    const wakePhrase = s.settings.voice.wakePhrase || `Hey ${aiName}`;

    s.setOrbState(
      'listening',
      s.settings.voice.wakePhraseEnabled
        ? `Listening for "${wakePhrase}"...`
        : 'Listening — speak naturally',
      null,
    );
    s.setLiveTranscript('');

    await voiceEngine.startListening({
      deviceId: s.settings.voice.microphoneDeviceId || undefined,
      continuous: s.settings.voice.continuousListening,
      wakePhraseEnabled: s.settings.voice.wakePhraseEnabled,
      wakePhrase,
      onInterim: (text) => {
        store.getState().setLiveTranscript(text);
      },
      onFinal: (finalText) => {
        store.getState().setLiveTranscript('');
        if (!store.getState().settings.voice.continuousListening) {
          voiceEngine.stopListening();
        }
        void sendMessage(finalText, { isVoiceInput: true });
      },
      onLevels: (bands, rms) => {
        store.getState().setAudioTelemetry(bands, rms);
      },
      onError: (errMsg) => {
        store.getState().setOrbState('error', 'Voice input error', errMsg);
      },
      onEnd: () => {
        const latest = store.getState();
        latest.setAudioTelemetry(new Array(24).fill(0.06), 0);
        if (latest.orbState === 'listening') {
          latest.setOrbState('idle', `Ready · ${latest.settings.shortcut.accelerator}`, null);
        }
      },
    });
  }, [sendMessage, store]);

  const toggleVoiceCapture = useCallback(() => {
    const state = store.getState().orbState;
    if (state === 'speaking' || state === 'thinking') {
      interruptAll();
      return;
    }
    if (voiceEngine.isListening() || state === 'listening') {
      voiceEngine.stopListening();
      store.getState().setOrbState('idle', `Ready · ${store.getState().settings.shortcut.accelerator}`, null);
    } else {
      void startVoiceCapture();
    }
  }, [interruptAll, startVoiceCapture, store]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const s = store.getState();

      if (e.key === 'Escape') {
        if (s.orbState === 'speaking' || s.orbState === 'listening') {
          interruptAll();
          return;
        }
        if (s.orbOpen) {
          s.setOrbOpen(false);
          void hideNativeOrbWindow();
        }
        return;
      }

      if (matchesShortcutEvent(e, s.settings.shortcut.accelerator)) {
        e.preventDefault();
        const nextOpen = !s.orbOpen;
        s.setOrbOpen(nextOpen);
        if (nextOpen && s.settings.shortcut.activateVoiceOnSummon) {
          void startVoiceCapture();
        } else if (!nextOpen) {
          interruptAll();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);

    let unlistenVoice: (() => void) | undefined;
    if (isTauriRuntime()) {
      import('@tauri-apps/api/event')
        .then(({ listen }) => {
          void listen('nameless://orb-activate-voice', () => {
            void startVoiceCapture();
          }).then((fn) => {
            unlistenVoice = fn;
          });
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unlistenVoice?.();
    };
  }, [interruptAll, startVoiceCapture, store]);

  return {
    sendMessage,
    startVoiceCapture,
    toggleVoiceCapture,
    interruptAll,
    runToolInvocation,
    denyToolInvocation,
    invokeDirectTool,
    startAwayMonitor,
    stopAwayMonitorAndReport,
  };
}
