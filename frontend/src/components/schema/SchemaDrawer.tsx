import React from "react";
import { Network, Sparkles } from "lucide-react";
import { GraphVisualizer } from "../GraphVisualizer";
import { authenticatedFetch } from "../../utils/api";
import type { Agent, ChatMessage } from "../../types/app";

export interface SchemaDrawerProps {
  activeAgentObj?: Agent;
  isInstantSandbox: boolean;
  isSchemaLoading: boolean;
  inlineTableId: string;
  freeFormSuggestions: string[];
  messages: ChatMessage[];
  selectedSchemaTurnIdx: number | null;
  setSelectedSchemaTurnIdx: (idx: number | null) => void;
  onSelectSuggestion: (question: string) => void;
  brandPrimary: string;
  brandLogoSvg?: string;
  brandLogoText?: string;
  selectedAgent: string;
}

const SQL_BLOCKLIST = new Set([
  "select", "where", "group", "order", "limit", "unnest", "left", "right", "inner", "outer", "cross", "on", "as", "and", "or", "by",
  "contains", "creating", "citing", "using", "showing", "having", "with", "when", "then", "else", "end", "case", "cast", "null",
  "not", "exists", "between", "like", "in", "is", "table", "database", "schema", "data", "query", "results", "columns", "records",
  "number", "string", "int", "date", "time", "timestamp", "year", "month", "day", "total", "sum", "avg", "min", "max", "count",
  "desc", "asc", "distinct", "all", "any", "some", "view", "index", "function", "procedure", "trigger", "constraint", "from", "join",
  "additional", "charting", "the", "this", "that", "these", "those", "our", "your", "my", "their", "his", "her", "its", "a", "an",
  "every", "each", "both", "either", "neither", "one", "two", "three", "first", "second", "third", "last", "next", "previous",
  "above", "below", "over", "under", "among", "within", "without", "about", "against", "during", "before", "after", "since",
  "until", "while", "through", "throughout", "into", "onto", "upon", "out", "off", "up", "down", "at", "for", "to", "of",
  "nor", "but", "yet", "so", "if", "why", "how", "what", "which", "who", "whom", "whose", "whether", "than", "because",
  "although", "though", "unless", "graph", "agent", "source", "sources", "grounding", "information", "details", "summary", "report"
]);

export const SchemaDrawer: React.FC<SchemaDrawerProps> = ({
  activeAgentObj,
  isInstantSandbox,
  isSchemaLoading,
  inlineTableId,
  freeFormSuggestions,
  messages,
  selectedSchemaTurnIdx,
  setSelectedSchemaTurnIdx,
  onSelectSuggestion,
  brandPrimary,
  brandLogoSvg,
  brandLogoText,
  selectedAgent,
}) => {
  if (isSchemaLoading && !activeAgentObj?.graphData) {
    return (
      <div className="w-full flex-1 bg-slate-950/40 backdrop-blur-md flex flex-col items-center justify-center p-12 min-h-[420px]">
        <div className="relative w-24 h-24 mb-6">
          <div className="absolute inset-0 rounded-full border-2 border-dashed border-brand-primary/40 animate-[spin_10s_linear_infinite]" />
          <div className="absolute inset-2 rounded-full border border-indigo-500/30 animate-[spin_6s_linear_infinite_reverse]" />
          <div className="absolute inset-4 rounded-full border border-white/10 bg-slate-950/80 backdrop-blur-md flex items-center justify-center shadow-xl shadow-brand-primary/5">
            <Network className="text-brand-primary animate-pulse" size={32} />
          </div>
          <div className="absolute w-2.5 h-2.5 rounded-full bg-amber-500 animate-bounce" style={{ top: '10%', right: '15%', animationDelay: '0.2s' }} />
          <div className="absolute w-2.5 h-2.5 rounded-full bg-emerald-400 animate-bounce" style={{ bottom: '15%', left: '10%', animationDelay: '0.4s' }} />
          <div className="absolute w-2.5 h-2.5 rounded-full bg-indigo-400 animate-bounce" style={{ bottom: '10%', right: '20%', animationDelay: '0.6s' }} />
        </div>
        <h3 className="text-sm font-bold text-slate-100 mb-2 tracking-widest uppercase flex items-center gap-2">
          <Sparkles size={14} className="text-amber-400 animate-pulse" />
          Getting Things Ready...
        </h3>
        <p className="text-[11px] text-slate-400 text-center max-w-sm leading-relaxed">
          Scanning your connected data sources to prepare custom relationships and AI suggestions...
        </p>
      </div>
    );
  }

  if (!activeAgentObj && !isInstantSandbox) return null;

  let baseGraphData = activeAgentObj?.graphData;
  if (!baseGraphData) {
    const defaultNodes: any[] = [];
    const defaultSuggestions: Record<string, string[]> = {};

    if (isInstantSandbox && inlineTableId && inlineTableId.trim()) {
      const cleanTbl = inlineTableId.trim();
      const shortName = cleanTbl.split(".").pop() || cleanTbl;
      defaultNodes.push({
        id: shortName,
        label: shortName.toUpperCase(),
        fullName: cleanTbl,
        icon: "table",
        type: "table",
        description: `Free Form exploration table: ${cleanTbl}. Contains columns, metrics, and records ready for analysis.`
      });
      defaultSuggestions[shortName] = freeFormSuggestions && freeFormSuggestions.length > 0
        ? freeFormSuggestions
        : [
            `Can you give me a summary of the data in the ${shortName} table?`,
            `What are the key metrics and columns available in ${shortName}?`,
            `Show me the top 10 most recent records from ${shortName}.`
          ];
    }

    baseGraphData = {
      nodes: defaultNodes,
      edges: [],
      nodeSuggestions: defaultSuggestions
    };
  }

  const schemaTurns: { question: string; sysMsgs: any[] }[] = [];
  let currentTurnObj: { question: string; sysMsgs: any[] } | null = null;
  messages.forEach((m: any) => {
    if (m.userMessage && m.userMessage.text) {
      currentTurnObj = { question: m.userMessage.text, sysMsgs: m.systemMessage ? [m.systemMessage] : [] };
      schemaTurns.push(currentTurnObj);
    } else if (m.systemMessage) {
      if (currentTurnObj) {
        currentTurnObj.sysMsgs.push(m.systemMessage);
      } else {
        currentTurnObj = { question: "Initial Session Overview", sysMsgs: [m.systemMessage] };
        schemaTurns.push(currentTurnObj);
      }
    }
  });

  let targetSysMsgs: any[] = [];
  if (selectedSchemaTurnIdx === null) {
    const lastTurn = schemaTurns[schemaTurns.length - 1];
    targetSysMsgs = lastTurn ? lastTurn.sysMsgs : messages.map((m: any) => m.systemMessage).filter(Boolean);
  } else if (selectedSchemaTurnIdx === -1) {
    targetSysMsgs = messages.map((m: any) => m.systemMessage).filter(Boolean);
  } else if (schemaTurns[selectedSchemaTurnIdx]) {
    targetSysMsgs = schemaTurns[selectedSchemaTurnIdx].sysMsgs;
  } else {
    targetSysMsgs = messages.map((m: any) => m.systemMessage).filter(Boolean);
  }

  const executedSqlStrings: string[] = [];
  messages.forEach((m: any) => {
    const sys = m.systemMessage;
    if (sys) {
      const topSql = sys.sqlQuery || sys.query || sys.generatedSql || sys.sql || sys.code || sys.queryText;
      if (topSql && typeof topSql === "string") executedSqlStrings.push(topSql);
      for (const k of ["data", "schema", "chart"]) {
        const sub = sys[k];
        if (sub && typeof sub === "object") {
          const sql = sub.sqlQuery || sub.query || sub.generatedSql || sub.sql || sub.code || sub.queryText;
          if (sql && typeof sql === "string") executedSqlStrings.push(sql);
        }
      }
    }
  });

  const allSqls: string[] = [];
  targetSysMsgs.forEach((sys: any) => {
    if (sys) {
      const topSql = sys.sqlQuery || sys.query || sys.generatedSql || sys.sql || sys.code || sys.queryText;
      if (topSql && typeof topSql === "string") allSqls.push(topSql.toLowerCase());
      for (const k of ["data", "schema", "chart"]) {
        const sub = sys[k];
        if (sub && typeof sub === "object") {
          const sql = sub.sqlQuery || sub.query || sub.generatedSql || sub.sql || sub.code || sub.queryText;
          if (sql && typeof sql === "string") allSqls.push(sql.toLowerCase());
        }
      }
      if (Array.isArray(sys.statuses)) {
        sys.statuses.forEach((st: any) => {
          if (typeof st === "string") allSqls.push(st.toLowerCase());
        });
      }
      if (Array.isArray(sys.thoughts)) {
        sys.thoughts.forEach((th: any) => {
          if (th && typeof th.body === "string") allSqls.push(th.body.toLowerCase());
        });
      }
    }
  });

  const tblSet = new Set<string>();
  executedSqlStrings.forEach(sql => {
    const matches = sql.matchAll(/(?:from|join|into|update|merge)\s+([`'"[\]]?([a-zA-Z0-9_$-]+(?:\.[a-zA-Z0-9_$-]+)*)[`'"[\]]?)/gi);
    for (const m of matches) {
      if (m[1]) {
        const clean = m[1].replace(/[`'"[\]]/g, "").trim();
        if (/^\d/.test(clean) || clean.includes("-")) continue;
        const hasDot = clean.includes(".");
        const inBackticks = m[0].includes("`");
        const isKnownTable = (baseGraphData.nodes || []).some((n: any) => n.id.toLowerCase() === clean.toLowerCase() || n.id.toLowerCase().replace(/_/g, "") === clean.toLowerCase().replace(/_/g, ""));
        if ((hasDot || inBackticks || isKnownTable) && clean.length > 2 && !SQL_BLOCKLIST.has(clean.toLowerCase())) {
          tblSet.add(clean);
        }
      }
    }
  });

  const dynamicNodes = [...(baseGraphData.nodes || [])];
  const dynamicEdges = [...(baseGraphData.edges || [])];
  const dynamicSuggestions = { ...(baseGraphData.nodeSuggestions || {}) };

  if (!activeAgentObj?.isGraphAgent) {
    tblSet.forEach(tbl => {
      const shortName = tbl.split(".").pop() || tbl;
      const exists = dynamicNodes.some(n => {
        const cid = n.id.toLowerCase().replace(/[\s_]/g, "").replace(/s$/, "");
        const cshort = shortName.toLowerCase().replace(/[\s_]/g, "").replace(/s$/, "");
        return cid === cshort || cid.includes(cshort) || cshort.includes(cid);
      });
      if (!exists && shortName.toLowerCase() !== "schema_root") {
        dynamicNodes.push({
          id: shortName,
          label: shortName.toUpperCase(),
          fullName: tbl,
          icon: "table",
          type: "table",
          description: `Dynamically queried database table: ${tbl}. Contains columns, metrics, and records analyzed during this session.`
        });
        dynamicSuggestions[shortName] = [
          `Can you give me a summary of the data in the ${shortName} table?`,
          `What are the key metrics and columns available in ${shortName}?`,
          `Show me the top 10 most recent records from ${shortName}.`
        ];
      }
    });
  }

  const effectiveGraphData = {
    ...baseGraphData,
    nodes: dynamicNodes,
    edges: dynamicEdges,
    nodeSuggestions: dynamicSuggestions
  };

  const queriedNodes: string[] = [];
  if (allSqls.length > 0) {
    effectiveGraphData.nodes.forEach((node: any) => {
      const cleanId = node.id.toLowerCase().replace(/[\s_]/g, "").replace(/s$/, "");
      const cleanLbl = (node.label || "").toLowerCase().replace(/[\s_]/g, "").replace(/s$/, "");
      if (allSqls.some(sql => {
        const cleanSql = sql.toLowerCase().replace(/[\s_]/g, "");
        return (cleanId.length > 1 && cleanSql.includes(cleanId)) || (cleanLbl.length > 1 && cleanSql.includes(cleanLbl));
      })) {
        queriedNodes.push(node.id);
      }
    });
  }

  return (
    <div id="schema-drawer-container" className="w-full flex-1 bg-slate-950/40 backdrop-blur-md pt-0 pb-4 px-6 overflow-y-auto flex flex-col">
      {schemaTurns.length > 0 && (
        <div className="flex items-center gap-2 mb-3 p-2 bg-slate-900/90 border border-white/10 rounded-2xl overflow-x-auto custom-scrollbar shadow-md shrink-0 select-none animate-fadeIn">
          <span className="text-[10.5px] uppercase font-bold tracking-wider text-slate-400 px-2 shrink-0 flex items-center gap-1.5">
            💬 Filter Lineage by Turn:
          </span>
          <button
            onClick={() => setSelectedSchemaTurnIdx(null)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer select-none shrink-0 border ${
              selectedSchemaTurnIdx === null
                ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/50 shadow-md scale-[1.02]"
                : "bg-white/5 text-slate-400 border-white/10 hover:bg-white/10 hover:text-white"
            }`}
          >
            ⚡ Latest Turn ({schemaTurns.length > 0 ? `Turn ${schemaTurns.length}` : 'Current'})
          </button>
          <button
            onClick={() => setSelectedSchemaTurnIdx(-1)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer select-none shrink-0 border ${
              selectedSchemaTurnIdx === -1
                ? "bg-purple-500/20 text-purple-300 border-purple-500/50 shadow-md scale-[1.02]"
                : "bg-white/5 text-slate-400 border-white/10 hover:bg-white/10 hover:text-white"
            }`}
          >
            🌐 Full Session Summary ({schemaTurns.length} Turns)
          </button>
          {schemaTurns.map((turn, idx) => {
            const isSelected = selectedSchemaTurnIdx === idx;
            const cleanQ = turn.question.replace(/^#\s*/, "");
            return (
              <button
                key={idx}
                onClick={() => setSelectedSchemaTurnIdx(idx)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold truncate max-w-[220px] transition cursor-pointer select-none shrink-0 border ${
                  isSelected
                    ? "bg-sky-500/20 text-sky-300 border-sky-500/50 shadow-md scale-[1.02]"
                    : "bg-white/5 text-slate-400 border-white/10 hover:bg-white/10 hover:text-white"
                }`}
                title={turn.question}
              >
                Turn {idx + 1}: "{cleanQ.length > 22 ? cleanQ.substring(0, 22) + "..." : cleanQ}"
              </button>
            );
          })}
        </div>
      )}
      <GraphVisualizer
        graphData={effectiveGraphData}
        queriedNodes={queriedNodes}
        onSelectSuggestion={onSelectSuggestion}
        brandPrimaryColor={brandPrimary}
        brandLogoSvg={brandLogoSvg}
        brandLogoText={brandLogoText}
        agentName={selectedAgent}
        agentSuggestions={activeAgentObj?.suggestions}
        fetchTablePreview={async (tableName, agentName) => {
          const queryParams = new URLSearchParams({
            table_name: tableName,
            ...(agentName ? { agent_name: agentName } : {})
          });
          const res = await authenticatedFetch(`/api/preview?${queryParams.toString()}`);
          if (!res.ok) throw new Error("Failed to load table data preview");
          return await res.json();
        }}
        isGraphAgent={activeAgentObj?.isGraphAgent || false}
      />
    </div>
  );
};

export default SchemaDrawer;
