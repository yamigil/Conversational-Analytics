import React, { useState, useEffect } from "react";
import { Activity, Database, RefreshCw, X, Maximize2, Minimize2, User, Cpu } from "lucide-react";
import { authenticatedFetch } from "../../utils/api";

interface TraceSpan {
  span_id: string;
  parent_span_id: string | null;
  name: string;
  service: string;
  status: string;
  latency_ms: number;
  timestamp: string;
  metadata?: Record<string, any>;
  request_payload?: Record<string, any>;
  response_payload?: Record<string, any>;
}

interface TokenUsage {
  prompt_tokens: number;
  completion_tokens: number;
  thinking_tokens: number;
  cached_tokens: number;
  total_tokens: number;
  estimated_cost_usd: number;
}

interface ObservabilityInfo {
  source: "bigquery_agent_analytics" | "live_sse_bq_job" | "live_sse_phase" | string;
  bq_agent_analytics_enabled: boolean;
  bq_agent_analytics_table?: string | null;
  ttft_ms?: number | null;
  token_usage?: TokenUsage | null;
}

interface TraceTurn {
  turn_index: number;
  question: string;
  executed_sqls: string[];
  rows_returned: number;
  bytes_billed: number;
  tables_referenced: string[];
  latency_ms?: number;
  ttft_ms?: number | null;
  llm_latency_ms?: number;
  tool_latency_ms?: number;
  telemetry_source?: string;
  thinking_mode?: string;
  api_request?: Record<string, any>;
}

interface TraceSessionData {
  conversation_name: string;
  agent_name?: string | null;
  observability?: ObservabilityInfo;
  spans: TraceSpan[];
  turns?: TraceTurn[];
}

interface RightPanelProps {
  isOpen: boolean;
  onClose: () => void;
  conversationName: string;
  messagesLength?: number;
}

export const RightPanel: React.FC<RightPanelProps> = ({ isOpen, onClose, conversationName, messagesLength }) => {
  const [traceData, setTraceData] = useState<TraceSessionData | null>(null);
  const [loading, setLoading] = useState(false);
  const [isExpandedWidth, setIsExpandedWidth] = useState(false);
  const [selectedFlowNode, setSelectedFlowNode] = useState<string>("ca_engine");
  const [selectedTurnIndex, setSelectedTurnIndex] = useState<number | null>(null);
  const [enablingObs, setEnablingObs] = useState(false);
  const [obsBannerMsg, setObsBannerMsg] = useState<string | null>(null);

  const handleEnableCloudObservability = async () => {
    setEnablingObs(true);
    setObsBannerMsg(null);
    try {
      const res = await authenticatedFetch("/api/telemetry/observability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ telemetry_enabled: true, bqaa_enabled: true, data_source_type: "BIGQUERY" }),
      });
      if (res.ok) {
        setObsBannerMsg("Cloud Observability & BigQuery Agent Analytics enabled for this project.");
        fetchTrace();
      } else {
        const err = await res.json().catch(() => ({}));
        setObsBannerMsg(err.detail || "Could not update observability settings (check IAM permissions).");
      }
    } catch {
      setObsBannerMsg("Network error while updating AgentOps Observability.");
    } finally {
      setEnablingObs(false);
    }
  };

  const fetchTrace = async () => {
    if (!conversationName) return;
    setLoading(true);
    try {
      const res = await authenticatedFetch(`/api/debug/trace/session/${encodeURIComponent(conversationName)}`);
      if (res.ok) {
        const data = await res.json();
        setTraceData(data);
      }
    } catch (e) {
      console.error("Failed to load trace session data:", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!conversationName || messagesLength === 0) {
      setTraceData(null);
      return;
    }
    if (isOpen && conversationName) {
      fetchTrace();
    }
  }, [isOpen, conversationName, messagesLength]);

  if (!isOpen) return null;



  return (
    <aside className={`${isExpandedWidth ? "w-[760px]" : "w-[450px]"} shrink-0 bg-slate-950/95 border-l border-white/10 flex flex-col h-full z-30 shadow-2xl animate-slideInRight backdrop-blur-xl transition-all duration-300`}>
      {/* Header */}
      <div className="p-4 border-b border-white/10 flex items-center justify-between bg-white/2">
        <div className="flex items-center gap-2">
          <Activity className="text-sky-400" size={18} />
          <h3 className="font-heading font-semibold text-sm text-white tracking-tight">OpenTelemetry Trace Inspector</h3>
        </div>
        <div className="flex items-center gap-2">
          <button 
            onClick={() => setIsExpandedWidth(!isExpandedWidth)}
            title={isExpandedWidth ? "Compact View (450px)" : "Widescreen Deep Inspection (760px)"}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition cursor-pointer flex items-center gap-1 text-[11px]"
          >
            {isExpandedWidth ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          <button 
            onClick={fetchTrace}
            disabled={loading}
            title="Refresh Trace Spans"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition cursor-pointer"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          </button>
          <button 
            onClick={onClose}
            title="Close Inspector"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
        {loading && !traceData ? (
          <div className="flex flex-col items-center justify-center py-12 gap-3 text-slate-400">
            <RefreshCw size={24} className="animate-spin text-sky-400" />
            <p className="text-xs font-medium">Inspecting OpenTelemetry session spans...</p>
          </div>
        ) : !traceData || traceData.spans.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 gap-2 text-slate-500 text-center">
            <Database size={28} className="text-slate-600 mb-1" />
            <p className="text-xs font-medium text-slate-400">No active trace spans detected.</p>
            <p className="text-[11px] max-w-[240px]">Ask a conversational question to inspect real-time Gemini LLM SQL generation and tool execution latencies.</p>
          </div>
        ) : (
          (() => {
            const spanRoot = traceData.spans.find(s => s.name === "invoke_agent");
            const spanSchema = traceData.spans.find(s => s.name === "schema_discovery");
            const spanLlm = traceData.spans.find(s => s.name === "call_llm");
            const spanTool = traceData.spans.find(s => s.name === "tool_intercept");

            const activeTurn = selectedTurnIndex !== null && traceData.turns && traceData.turns[selectedTurnIndex] ? traceData.turns[selectedTurnIndex] : null;
            const sessionTurns = traceData.turns && traceData.turns.length > 0 ? traceData.turns : [];

            const llmLatencyMs = activeTurn 
              ? (activeTurn.llm_latency_ms || activeTurn.latency_ms || 0) 
              : (sessionTurns.length > 0 
                  ? sessionTurns.reduce((acc, t) => acc + (t.llm_latency_ms || t.latency_ms || 0), 0)
                  : (spanLlm?.latency_ms || spanRoot?.latency_ms || 0));

            const toolLatencyMs = activeTurn 
              ? (activeTurn.tool_latency_ms || 0) 
              : (sessionTurns.length > 0 
                  ? sessionTurns.reduce((acc, t) => acc + (t.tool_latency_ms || 0), 0)
                  : (spanTool?.latency_ms || 0));

            const totalTurnLatencyMs = activeTurn 
              ? (activeTurn.latency_ms || (llmLatencyMs + toolLatencyMs)) 
              : (sessionTurns.length > 0 
                  ? sessionTurns.reduce((acc, t) => acc + (t.latency_ms || ((t.llm_latency_ms || 0) + (t.tool_latency_ms || 0))), 0)
                  : (llmLatencyMs + toolLatencyMs));

            const totalSlaFormatted = totalTurnLatencyMs >= 1000 ? `${(totalTurnLatencyMs / 1000).toFixed(2)}s` : `${totalTurnLatencyMs} ms`;
            const obs = traceData.observability;
            const ttftMs = activeTurn?.ttft_ms ?? obs?.ttft_ms ?? null;
            const tokenUsage = obs?.token_usage || null;
            const sourceLabel = obs?.source === "bigquery_agent_analytics"
              ? "Native BQ Agent Analytics"
              : obs?.source === "live_sse_bq_job"
                ? "Live SSE + BigQuery Job Timing"
                : "Live SSE Phase Timing";

            const flowNodes = [
              {
                id: "frontend",
                label: "🖥️ Frontend Portal",
                sub: "React Client",
                icon: <User size={22} className="text-sky-400" />,
                time: "Start",
                color: "border-sky-500/50 bg-sky-500/15 text-sky-300",
                input: {
                  action: "Submit Chat Prompt / Free Form SQL",
                  client: "React Dashboard v0.13.1",
                  auth_mode: spanRoot?.metadata?.auth_mode || "Bearer Token / ADC",
                  turn_selected: activeTurn ? `Turn ${activeTurn.turn_index}: ${activeTurn.question}` : "Full Session Summary"
                },
                output: {
                  event_stream: "Server-Sent Events (SSE)",
                  messages_inspected: spanRoot?.metadata?.messages_inspected || 0
                }
              },
              {
                id: "ca_engine",
                label: "🧠 Conversational Analytics Engine",
                sub: (activeTurn?.thinking_mode || activeTurn?.api_request?.thinking_mode || spanLlm?.metadata?.thinking_mode)
                  ? `Gemini 2.5 (${activeTurn?.thinking_mode || activeTurn?.api_request?.thinking_mode || spanLlm?.metadata?.thinking_mode})`
                  : "Gemini 2.5 & Reasoning",
                icon: <Cpu size={22} className="text-emerald-400" />,
                time: `${llmLatencyMs} ms`,
                color: "border-emerald-500/50 bg-emerald-500/15 text-emerald-300",
                input: (activeTurn?.api_request || spanLlm?.request_payload?.endpoint) 
                  ? (activeTurn?.api_request || spanLlm?.request_payload) 
                  : (activeTurn?.api_request || spanLlm?.request_payload || {
                      turn_selected: activeTurn ? `Turn ${activeTurn.turn_index}` : "Full Session Summary",
                      user_question: activeTurn ? activeTurn.question : "Session Summary",
                      conversation_name: traceData.conversation_name,
                      active_tables: activeTurn ? (activeTurn.tables_referenced.length > 0 ? activeTurn.tables_referenced : (spanSchema?.metadata?.tables_referenced || ["Dynamic Agent Context"])) : (spanSchema?.metadata?.tables_referenced || ["Dynamic Agent Context"]),
                      temperature: 0.2,
                      top_p: 0.95,
                      system_instruction: spanLlm?.request_payload?.system_instruction || "The agent has access to BigQuery tables to answer analytics questions."
                    }),
                output: {
                  turn_selected: activeTurn ? `Turn ${activeTurn.turn_index}` : "Full Session Summary",
                  sql_generated: activeTurn ? (activeTurn.executed_sqls[activeTurn.executed_sqls.length - 1] || "No SQL generated in this turn") : (spanLlm?.response_payload?.sql_generated || "No SQL generated"),
                  all_sqls_executed_in_turn: activeTurn ? activeTurn.executed_sqls : (spanLlm?.response_payload?.all_sqls_executed_in_turn || []),
                  session_state: "Persisted in Google Cloud Conversational Analytics Service",
                  status: spanRoot?.status || "COMPLETED"
                }
              },
              {
                id: "bigquery",
                label: "🗄️ BigQuery Engine",
                sub: "execute_sql_query",
                icon: <Database size={22} className="text-amber-400" />,
                time: `${toolLatencyMs} ms`,
                color: "border-amber-500/50 bg-amber-500/15 text-amber-300",
                input: {
                  tool_name: "execute_sql_query",
                  turn_selected: activeTurn ? `Turn ${activeTurn.turn_index}` : "Full Session Summary",
                  sql_query: activeTurn ? (activeTurn.executed_sqls[activeTurn.executed_sqls.length - 1] || "SELECT ...") : (spanLlm?.response_payload?.sql_generated || "SELECT ...")
                },
                output: {
                  turn_selected: activeTurn ? `Turn ${activeTurn.turn_index}` : "Full Session Summary",
                  rows_returned: activeTurn ? activeTurn.rows_returned : (spanTool?.metadata?.rows_returned || 0),
                  bytes_billed: activeTurn ? activeTurn.bytes_billed : (spanTool?.metadata?.bytes_billed || 0),
                  mb_billed: `${Math.round(((activeTurn ? activeTurn.bytes_billed : (spanTool?.metadata?.bytes_billed || 0)) / 1024 / 1024) * 100) / 100} MB`,
                  status: "OK"
                }
              }
            ];

            const activeNodeObj = flowNodes.find(n => n.id === selectedFlowNode) || flowNodes[1];

            return (
              <div className="flex flex-col gap-5">
                {/* Per-Turn Question Switcher */}
                {traceData.turns && traceData.turns.length > 0 && (
                  <div className="flex items-center gap-2 p-2 bg-slate-900/90 border border-white/10 rounded-2xl overflow-x-auto custom-scrollbar shadow-md">
                    <span className="text-[10.5px] uppercase font-bold tracking-wider text-slate-400 px-2 shrink-0 flex items-center gap-1.5">
                      💬 Filter by Turn:
                    </span>
                    <button
                      onClick={() => setSelectedTurnIndex(null)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer select-none shrink-0 border ${
                        selectedTurnIndex === null
                          ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/50 shadow-md scale-[1.02]"
                          : "bg-white/5 text-slate-400 border-white/10 hover:bg-white/10 hover:text-white"
                      }`}
                    >
                      🌐 Full Session Summary ({traceData.turns.length} Turns)
                    </button>
                    {traceData.turns.map((turn, idx) => {
                      const isSelected = selectedTurnIndex === idx;
                      return (
                        <button
                          key={idx}
                          onClick={() => setSelectedTurnIndex(idx)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold truncate max-w-[220px] transition cursor-pointer select-none shrink-0 border ${
                            isSelected
                              ? "bg-sky-500/20 text-sky-300 border-sky-500/50 shadow-md scale-[1.02]"
                              : "bg-white/5 text-slate-400 border-white/10 hover:bg-white/10 hover:text-white"
                          }`}
                          title={turn.question}
                        >
                          Turn {idx + 1}: "{turn.question.length > 22 ? turn.question.substring(0, 22) + "..." : turn.question}"
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Native Cloud Observability & Token Telemetry Bar */}
                <div className="p-3 bg-slate-900/80 border border-white/10 rounded-2xl flex flex-col gap-2.5 shadow-md">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full border ${
                        obs?.source === "bigquery_agent_analytics"
                          ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                          : "bg-sky-500/15 text-sky-300 border-sky-500/40"
                      }`}>
                        📡 {sourceLabel}
                      </span>
                      {ttftMs !== null && ttftMs > 0 && (
                        <span className="text-[10px] font-mono text-amber-300 bg-amber-500/15 px-2 py-0.5 rounded-full border border-amber-500/30">
                          ⚡ TTFT: {ttftMs >= 1000 ? `${(ttftMs / 1000).toFixed(2)}s` : `${ttftMs} ms`}
                        </span>
                      )}
                      {obs?.bq_agent_analytics_enabled && obs?.bq_agent_analytics_table && (
                        <span className="text-[10px] font-mono text-slate-400 truncate max-w-[240px]" title={obs.bq_agent_analytics_table}>
                          BQAA: {obs.bq_agent_analytics_table}
                        </span>
                      )}
                    </div>
                    {!obs?.bq_agent_analytics_enabled && (
                      <button
                        onClick={handleEnableCloudObservability}
                        disabled={enablingObs}
                        className="text-[10px] font-semibold px-2.5 py-1 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 border border-indigo-500/40 transition cursor-pointer disabled:opacity-50"
                        title="Calls setAgentOpsObservability to enable native Cloud Observability & BigQuery Agent Analytics"
                      >
                        {enablingObs ? "Enabling..." : "Enable AgentOps Observability"}
                      </button>
                    )}
                  </div>
                  {obsBannerMsg && (
                    <div className="text-[11px] text-sky-300 bg-sky-500/10 border border-sky-500/25 rounded-lg px-2.5 py-1.5">
                      {obsBannerMsg}
                    </div>
                  )}
                  {tokenUsage && tokenUsage.total_tokens > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1 border-t border-white/10">
                      <div className="bg-black/40 rounded-lg px-2.5 py-1.5 border border-white/5">
                        <div className="text-[9.5px] uppercase text-slate-400 font-semibold">Prompt</div>
                        <div className="text-xs font-mono font-bold text-sky-300">{tokenUsage.prompt_tokens.toLocaleString()}</div>
                      </div>
                      <div className="bg-black/40 rounded-lg px-2.5 py-1.5 border border-white/5">
                        <div className="text-[9.5px] uppercase text-slate-400 font-semibold">Completion</div>
                        <div className="text-xs font-mono font-bold text-emerald-300">{tokenUsage.completion_tokens.toLocaleString()}</div>
                      </div>
                      <div className="bg-black/40 rounded-lg px-2.5 py-1.5 border border-white/5">
                        <div className="text-[9.5px] uppercase text-slate-400 font-semibold">Thinking</div>
                        <div className="text-xs font-mono font-bold text-purple-300">{tokenUsage.thinking_tokens.toLocaleString()}</div>
                      </div>
                      <div className="bg-black/40 rounded-lg px-2.5 py-1.5 border border-white/5">
                        <div className="text-[9.5px] uppercase text-slate-400 font-semibold">Total Tokens</div>
                        <div className="text-xs font-mono font-bold text-white">{tokenUsage.total_tokens.toLocaleString()}</div>
                      </div>
                      <div className="bg-black/40 rounded-lg px-2.5 py-1.5 border border-white/5">
                        <div className="text-[9.5px] uppercase text-slate-400 font-semibold">Est. Cost</div>
                        <div className="text-xs font-mono font-bold text-amber-300">${tokenUsage.estimated_cost_usd.toFixed(4)}</div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Visual Architecture Flowchart */}
                <div className="p-4 bg-slate-900/90 border border-white/10 rounded-2xl flex flex-col gap-3 shadow-xl">
                  <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                    <div className="flex items-center gap-2.5">
                      <span className="text-xs font-heading font-bold text-slate-200 flex items-center gap-1.5">
                        <Activity size={15} className="text-sky-400" /> Interactive Architecture Flowchart
                      </span>
                      {totalTurnLatencyMs > 0 && (
                        <span className="text-[10.5px] font-mono font-bold text-emerald-300 bg-emerald-500/15 px-2.5 py-0.5 rounded-full border border-emerald-500/30 flex items-center gap-1 shadow-sm animate-fadeIn">
                          ⏱️ Total End-to-End SLA: {totalSlaFormatted} ({totalTurnLatencyMs.toLocaleString()} ms)
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-sky-400 font-medium bg-sky-500/10 px-2.5 py-0.5 rounded-full border border-sky-500/20">
                      Click any node below to inspect raw input/output
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-1.5 overflow-x-auto py-2 px-1 custom-scrollbar">
                    {flowNodes.map((node, i) => {
                      const isSelected = selectedFlowNode === node.id;
                      return (
                        <React.Fragment key={node.id}>
                          <div 
                            onClick={() => setSelectedFlowNode(node.id)}
                            className={`flex flex-col items-center p-3 rounded-xl border cursor-pointer transition-all duration-200 select-none min-w-[125px] flex-1 text-center ${isSelected ? `${node.color} ring-2 ring-white/20 shadow-lg scale-[1.03]` : 'bg-white/2 border-white/8 hover:bg-white/5 text-slate-300 hover:border-white/15'}`}
                          >
                            <div className="mb-2 p-1.5 rounded-lg bg-black/30 border border-white/5">{node.icon}</div>
                            <span className="text-[11.5px] font-bold tracking-tight text-center leading-snug w-full whitespace-normal">{node.label}</span>
                            <span className="text-[9.5px] text-slate-400 text-center leading-tight w-full whitespace-normal mt-1">{node.sub}</span>
                            <span className="mt-2.5 px-2 py-0.5 rounded text-[9.5px] font-mono font-bold bg-black/50 border border-white/10 text-slate-200">
                              {node.time}
                            </span>
                          </div>
                          {i < flowNodes.length - 1 && (
                            <div className="text-slate-500 shrink-0 flex items-center justify-center font-bold text-sm select-none px-0.5">
                              ➔
                            </div>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>

                {/* Selected Node Deep-Dive Inspector */}
                <div className="p-4 bg-slate-900/70 border border-white/12 rounded-2xl flex flex-col gap-3 shadow-lg">
                  <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                    <div className="flex items-center gap-2">
                      {activeNodeObj.icon}
                      <span className="text-xs font-heading font-bold text-white">{activeNodeObj.label} — Raw Input & Output</span>
                    </div>
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-white/5 border border-white/10 text-slate-300 font-semibold">
                      {activeNodeObj.sub} ({activeNodeObj.time})
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1.5 bg-slate-950/90 p-3 rounded-xl border border-white/10 shadow-inner">
                      <div className="flex items-center justify-between">
                        <span className="text-[10.5px] uppercase tracking-wider font-sans font-bold text-sky-400 flex items-center gap-1.5">
                          📥 Raw Input Payload / Calling Arguments
                        </span>
                        {activeNodeObj.id === "ca_engine" && (
                          <span className={`text-[9.5px] font-mono px-2 py-0.5 rounded font-bold border ${
                            (activeTurn?.thinking_mode || activeTurn?.api_request?.thinking_mode || spanLlm?.metadata?.thinking_mode) === "DEEP_DIVE"
                              ? "bg-purple-500/20 text-purple-300 border-purple-500/40"
                              : (activeTurn?.thinking_mode || activeTurn?.api_request?.thinking_mode || spanLlm?.metadata?.thinking_mode) === "THINKING"
                                ? "bg-sky-500/20 text-sky-300 border-sky-500/40"
                                : "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                          }`}>
                            thinkingMode: {activeTurn?.thinking_mode || activeTurn?.api_request?.thinking_mode || spanLlm?.metadata?.thinking_mode || "FAST"}
                          </span>
                        )}
                      </div>
                      <pre className="p-2.5 bg-black/70 rounded-lg border border-white/10 text-sky-300/90 text-[10.5px] overflow-x-auto overflow-y-auto max-h-72 custom-scrollbar whitespace-pre-wrap leading-relaxed font-mono">
                        {JSON.stringify(activeNodeObj.input, null, 2)}
                      </pre>
                    </div>

                    <div className="flex flex-col gap-1.5 bg-slate-950/90 p-3 rounded-xl border border-white/10 shadow-inner">
                      <span className="text-[10.5px] uppercase tracking-wider font-sans font-bold text-emerald-400 flex items-center gap-1.5">
                        📤 Raw Output Payload / Returned Results
                      </span>
                      <pre className="p-2.5 bg-black/70 rounded-lg border border-white/10 text-emerald-300/90 text-[10.5px] overflow-x-auto overflow-y-auto max-h-72 custom-scrollbar whitespace-pre-wrap leading-relaxed font-mono">
                        {JSON.stringify(activeNodeObj.output, null, 2)}
                      </pre>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()
        )}
      </div>
    </aside>
  );
};
