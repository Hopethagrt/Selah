import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MessageSquare, Plus, Send, X } from 'lucide-react';
import type { ChatMessage, SegmentType, ServiceSegment, SlideItem } from '../types';
import { EdgeResizeHandle, getPersistedNumber } from './ResizablePanels';

interface Props {
  open: boolean;
  onClose: () => void;
  serviceTitle: string;
  segments: ServiceSegment[];
  varianceSec: number;
  onAddSlidesToService: (title: string, type: SegmentType, slides: SlideItem[]) => void;
}

export function CopilotDrawer({
  open,
  onClose,
  serviceTitle,
  segments,
  varianceSec,
  onAddSlidesToService,
}: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome-msg',
      role: 'model',
      text: 'I am ready to help run your service. Ask me to find supporting Scripture passages, split worship lyrics into projection slides, or rebalance your schedule.',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedPrompt, setFailedPrompt] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);
  const initialWidth = getPersistedNumber('copilot.drawer.width', 420);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, open]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const sendPrompt = async (promptText: string, isRetry = false) => {
    const clean = promptText.trim();
    if (!clean || sending) return;

    const baseHistory = isRetry ? messages : [
      ...messages,
      {
        id: `u-${Date.now()}`,
        role: 'user' as const,
        text: clean,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ];

    if (!isRetry) {
      setMessages(baseHistory);
      setInput('');
    }
    setSending(true);
    setError(null);
    setFailedPrompt(null);

    try {
      const serviceContext = `Service: ${serviceTitle}
Schedule variance: ${varianceSec}s
Segments: ${segments
        .map((s, i) => `${i + 1}. ${s.title} (${s.type}, ${Math.round(s.plannedDurationSec / 60)}m)`)
        .join('; ')}`;

      const prior = baseHistory
        .slice(0, -1)
        .filter((m) => m.id !== 'welcome-msg');
      const historyForApi = prior.filter((m, idx) => {
        if (m.role === 'model') return true;
        return prior[idx + 1]?.role === 'model';
      });

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: clean,
          history: historyForApi,
          serviceContext,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Copilot request failed.');
      }

      const modelMsg: ChatMessage = {
        id: `m-${Date.now()}`,
        role: 'model',
        text: data.reply || 'Done.',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        suggestedSlides: data.suggestedSlides,
      };
      setMessages((prev) => [...prev, modelMsg]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach Copilot.');
      setFailedPrompt(clean);
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendPrompt(input);
  };

  const quickPrompts = [
    'Draft 2 slides for Romans 8:28-30',
    'How can we save 3 minutes before the sermon?',
    'Suggest a closing benediction slide',
  ];

  return (
    <>
      <div
        onClick={onClose}
        className="fixed inset-0 z-30 bg-black/25 dark:bg-black/50 backdrop-blur-[1px]"
        aria-hidden="true"
      />
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label="Service Copilot"
        style={{ '--panel-w': `${initialWidth}px` } as React.CSSProperties}
        className="fixed inset-y-0 right-0 z-40 w-full sm:w-[var(--panel-w)] max-w-full border-l border-[#E6E6EB] dark:border-[#1F1F24] bg-white dark:bg-[#131316] shadow-2xl flex flex-col animate-slide-right"
      >
        <EdgeResizeHandle
          storageKey="copilot.drawer.width"
          edge="left"
          defaultWidthPx={420}
          minWidthPx={320}
          maxWidthPx={760}
          targetRef={drawerRef}
          className="hidden sm:flex absolute inset-y-0 left-0 z-50 -ml-1.5"
        />
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-4 border-b border-[#E6E6EB] dark:border-[#1F1F24]">
          <div className="flex items-center gap-2.5 min-w-0">
            <MessageSquare className="w-4 h-4 text-[#4D7C0F] dark:text-[#B5E635] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#111114] dark:text-[#F4F4F6] truncate">
                Service Copilot
              </h2>
              <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94] truncate">
                Multi-turn prep & live booth assistant
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close copilot"
            className="p-2 rounded-lg text-[#6B6B76] hover:text-[#111114] dark:text-[#8B8B94] dark:hover:text-white hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[88%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                msg.role === 'user'
                  ? 'bg-[#141417] dark:bg-white text-white dark:text-[#0B0B0D]'
                  : 'bg-[#F7F7FA] dark:bg-[#0F0F12] border border-[#E6E6EB] dark:border-[#1F1F24] text-[#111114] dark:text-[#F4F4F6]'
              }`}
            >
              {msg.text}

              {msg.suggestedSlides && msg.suggestedSlides.slides?.length > 0 && (
                <div className="mt-3 pt-3 border-t border-[#E6E6EB] dark:border-[#1F1F24] space-y-2">
                  <p className="text-xs font-semibold">
                    {msg.suggestedSlides.title} · {msg.suggestedSlides.slides.length} slides
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      onAddSlidesToService(
                        msg.suggestedSlides!.title,
                        msg.suggestedSlides!.type || 'slide',
                        msg.suggestedSlides!.slides,
                      )
                    }
                    className="w-full py-2 px-3 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Insert into Active Service
                  </button>
                </div>
              )}
            </div>
            <span className="mt-1 px-1 text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
              {msg.timestamp}
            </span>
          </div>
        ))}

        {sending && (
          <div className="text-xs text-[#6B6B76] dark:text-[#8B8B94] px-2">
            Copilot is thinking...
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs text-rose-600 dark:text-rose-300 flex items-center justify-between gap-3">
            <span>{error}</span>
            {failedPrompt && (
              <button
                type="button"
                onClick={() => void sendPrompt(failedPrompt, true)}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-rose-500 text-white font-semibold hover:opacity-90 transition-opacity"
              >
                Retry
              </button>
            )}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="p-4 border-t border-[#E6E6EB] dark:border-[#1F1F24] space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {quickPrompts.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => void sendPrompt(q)}
              className="text-[11px] px-2.5 py-1 rounded-lg border border-[#E6E6EB] dark:border-[#242429] text-[#6B6B76] dark:text-[#8B8B94] hover:text-[#111114] dark:hover:text-white hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21] transition-colors text-left"
            >
              {q}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask Copilot to draft slides or adjust pacing..."
            className="min-w-0 flex-1 px-3.5 py-2.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#0F0F12] text-sm text-[#111114] dark:text-[#F4F4F6] placeholder-[#6B6B76] dark:placeholder-[#8B8B94] focus:outline-none focus:ring-2 focus:ring-[#141417] dark:focus:ring-[#B5E635]"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            aria-label="Send message"
            className="p-2.5 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] hover:opacity-90 disabled:opacity-40 transition-opacity shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </aside>
    </>
  );
}
