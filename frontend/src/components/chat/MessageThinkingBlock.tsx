import React, { useState } from "react";
import { marked } from "marked";
import { ChevronDown, Compass } from "lucide-react";
import { formatMarkdown } from "../../utils/messageParser";

export interface MessageThinkingBlockProps {
  statuses: string[];
  thoughts: { title: string; body: string }[];
  plan?: string;
  isStreaming?: boolean;
  tourStep?: number;
  setTourStep?: (step: number) => void;
}

export const MessageThinkingBlock: React.FC<MessageThinkingBlockProps> = ({
  statuses,
  thoughts,
  plan,
  isStreaming,
  tourStep,
  setTourStep,
}) => {
  const [isOpen, setIsOpen] = useState(false);

  const isTourThinkingStep = tourStep === 19 || tourStep === 20 || tourStep === 21;
  const displayStatuses = (statuses.length === 0 && isTourThinkingStep)
    ? ["Analyzing user greeting", "Checking database schemas", "Preparing capabilities response"]
    : statuses;
  const displayThoughts = (thoughts.length === 0 && isTourThinkingStep)
    ? [
        {
          title: "Bypassing SQL compilation",
          body: "The user submitted a conversational capabilities query. Bypassing SQL query compilation to optimize response latency."
        },
        {
          title: "Formulating response",
          body: "Rendering capabilities overview narrative for the active retail brand dataset."
        }
      ]
    : thoughts;

  if (displayStatuses.length === 0 && displayThoughts.length === 0 && !plan && !isStreaming) return null;

  return (
    <div className="mb-4 flex flex-col gap-2">
      <div className={`inline-flex items-center gap-3 px-3 py-1.5 rounded-xl w-fit backdrop-blur-sm select-none border ${plan ? 'bg-purple-950/40 border-purple-500/30' : 'bg-slate-950/40 border-white/6'}`}>
        <div className="flex items-center gap-1.5 text-xs">
          {plan ? (
            <Compass size={14} className="text-purple-400 animate-pulse" />
          ) : (
            <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 text-sky-400 fill-current animate-pulse">
              <path d="M12,3 C12,7.97 16.03,12 21,12 C16.03,12 12,16.03 12,21 C12,16.03 7.97,12 3,12 C7.97,12 12,7.97 12,3 Z" />
            </svg>
          )}
          <span className={`font-semibold ${plan ? 'text-purple-300' : 'text-slate-300'}`}>
            {plan ? (isStreaming ? "Deep Dive in Progress..." : "Deep Dive Research Plan") : (isStreaming ? "Thinking..." : "Thought process")}
          </span>
        </div>

        {(displayStatuses.length > 0 || displayThoughts.length > 0 || plan || isTourThinkingStep) && (
          <button
            id="show-thinking-btn"
            onClick={() => {
              setIsOpen(!isOpen);
              if (tourStep === 20 && setTourStep) {
                setTourStep(21);
              }
            }}
            className={`text-[11px] font-semibold ${plan ? 'text-purple-400 hover:text-purple-300' : 'text-sky-400 hover:text-sky-300'} transition cursor-pointer flex items-center gap-1 select-none border-none bg-transparent p-0 ${tourStep === 20 ? 'tour-highlight px-1.5 py-0.5 rounded bg-sky-400/10' : ''}`}
          >
            {isOpen ? "Hide details" : (plan ? "Show plan & thinking" : "Show thinking")}
            <ChevronDown size={11} className={`transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`} />
          </button>
        )}
      </div>

      {isOpen && (displayStatuses.length > 0 || displayThoughts.length > 0 || plan || isTourThinkingStep) && (
        <div className="p-4 bg-slate-950/30 border border-white/6 rounded-xl flex flex-col gap-4 max-h-[340px] overflow-y-auto text-xs text-slate-300 w-full backdrop-blur-sm">
          {plan && (
            <div className="flex flex-col gap-2 p-3.5 rounded-xl bg-purple-950/40 border border-purple-500/30 text-purple-200 shadow-md">
              <div className="flex items-center gap-1.5 text-xs font-bold text-purple-300">
                <Compass size={14} className="text-purple-400" />
                <span>Deep Dive Research Plan</span>
              </div>
              <div className="text-slate-300 text-[11.5px] leading-relaxed whitespace-pre-wrap font-sans">
                {plan}
              </div>
            </div>
          )}
          {displayStatuses.length > 0 && (
            <div className="flex flex-col gap-2">
              {displayStatuses.map((status, idx) => (
                <div key={idx} className="flex items-center gap-2 font-medium text-slate-400">
                  <span className="flex items-center justify-center w-4 h-4 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                    ✓
                  </span>
                  <span>{status}</span>
                </div>
              ))}
            </div>
          )}
          {displayThoughts.length > 0 && (
            <div className="flex flex-col gap-4 border-t border-white/6 pt-3 mt-1">
              {displayThoughts.map((t, idx) => (
                <div key={idx} className="flex flex-col gap-1.5">
                  <h4 className="font-heading font-semibold text-slate-200">{t.title}</h4>
                  <div className="markdown-body text-slate-400 max-w-full overflow-x-auto break-words leading-relaxed" dangerouslySetInnerHTML={{ __html: marked.parse(formatMarkdown(t.body)) }} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
