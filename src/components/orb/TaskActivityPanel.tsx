import React from 'react';
import { Activity, ArrowUpRight, CheckCircle2, Circle, Clock3, Loader2, TerminalSquare } from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore.ts';

const timeLabel = (value?: string) => {
  if (!value) return 'JUST NOW';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'JUST NOW' : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

export const TaskActivityPanel: React.FC = () => {
  const conversations = useAppStore((s) => s.conversations);
  const activeId = useAppStore((s) => s.activeConversationId);
  const orbState = useAppStore((s) => s.orbState);
  const status = useAppStore((s) => s.orbStatusText);
  const activeTool = useAppStore((s) => s.activeToolLabel);
  const active = conversations.find((c) => c.id === activeId) ?? conversations[0];
  const messages = active?.messages ?? [];
  const latestUser = [...messages].reverse().find((m) => m.role === 'user');
  const latestAssistant = [...messages].reverse().find((m) => m.role === 'assistant' && m.content.trim());
  const toolTasks = messages.flatMap((message) => (message.toolCalls ?? []).map((tool) => ({
    ...tool, createdAt: message.createdAt, messageId: message.id,
  }))).slice(-6).reverse();
  const working = ['thinking', 'executing', 'listening'].includes(orbState);

  return (
    <aside className="task-panel">
      <div className="task-panel-head">
        <div>
          <div className="task-eyebrow">LIVE OPERATIONS</div>
          <h2>Task activity</h2>
          <p>Your assistant's current work, tools and recent results.</p>
        </div>
        <div className={`task-live-pill ${working ? 'is-live' : ''}`}><span />{working ? 'LIVE' : 'STANDBY'}</div>
      </div>

      <section className="task-current">
        <div className="task-section-label"><Activity size={13}/> CURRENT SESSION</div>
        <div className="task-current-state">
          <div className={`task-state-icon ${working ? 'working' : ''}`}>
            {working ? <Loader2 size={18}/> : <TerminalSquare size={18}/>}
          </div>
          <div className="min-w-0">
            <div className="task-current-title">{activeTool || status || 'Ready for a command'}</div>
            <div className="task-current-sub">{working ? 'Nameless is processing your request' : 'Waiting for your next instruction'}</div>
          </div>
        </div>
        {latestUser ? <div className="task-prompt"><span>LAST REQUEST</span><p>{latestUser.content}</p></div> : <div className="task-empty">Give Nameless a command. Your tasks will appear here as they happen.</div>}
      </section>

      <section className="task-timeline">
        <div className="task-section-label"><Clock3 size={13}/> EXECUTION TIMELINE <span>{toolTasks.length} TASKS</span></div>
        {toolTasks.length > 0 ? toolTasks.map((task) => {
          const done = task.status === 'completed';
          const failed = task.status === 'failed';
          const pending = task.status === 'pending_approval';
          return <div className="task-row" key={task.id}>
            <div className={`task-row-icon ${done ? 'done' : failed ? 'failed' : pending ? 'pending' : 'running'}`}>
              {done ? <CheckCircle2 size={15}/> : failed ? <Circle size={15}/> : pending ? <ArrowUpRight size={15}/> : <Loader2 size={15}/>}
            </div>
            <div className="min-w-0 flex-1">
              <div className="task-row-title">{task.toolName.replaceAll('_', ' ')}</div>
              <div className="task-row-desc">{task.previewSummary}</div>
            </div>
            <span className={`task-row-status ${done ? 'done' : failed ? 'failed' : pending ? 'pending' : 'running'}`}>{task.status.replaceAll('_', ' ')}</span>
          </div>;
        }) : <div className="task-empty timeline-empty">No tool executions yet. When Nameless opens apps, searches files or runs an approved action, progress appears here.</div>}
      </section>

      <section className="task-response">
        <div className="task-section-label">LATEST RESPONSE</div>
        {latestAssistant ? <p>{latestAssistant.content}</p> : <p className="muted">Your assistant's response will appear here.</p>}
        <span>{latestAssistant ? timeLabel(latestAssistant.createdAt) : 'AWAITING RESPONSE'}</span>
      </section>
    </aside>
  );
};
