import type { ChatMessage } from "../types/app";

export const formatMarkdown = (text: string): string => {
  if (!text) return "";
  return text.split("\n").map(line => {
    const match = line.match(/^(\s*)([•\-\*\+])\s+(.*)$/);
    if (match) {
      const indent = match[1];
      const content = match[3];
      return `${indent}* ${content}`;
    }
    return line;
  }).join("\n");
};

export const getAgentSuggestions = (displayName: string, agentId: string, brandKey: string): string[] => {
  const nameLower = (displayName || "").toLowerCase();
  const idLower = (agentId || "").toLowerCase();
  const brandNormalized = brandKey.toLowerCase().replace(/[^a-z0-9]/g, "");

  if (nameLower.includes("marketing") || idLower.includes("marketing") || nameLower.includes("ga4") || idLower.includes("ga4")) {
    return [
      "What are the top 10 best-selling product categories by total sales revenue?",
      "How does our monthly order volume compare across different countries?",
      "Can we see the distribution of users by traffic source and country?"
    ];
  }

  if (brandNormalized === "homedepot") {
    return [
      "What is the average ROAS for each month in the available data?",
      "Predict the revenue for the next 3 months based on this historical trend.",
      "Compare the performance of Google AdWords vs Bing Ads for the peak month of July 2023."
    ];
  }

  if (brandNormalized === "target") {
    return [
      "What is the total revenue for each product category this year?",
      "How many unique visitors did we have each day last week?",
      "Predict the daily revenue for the next 30 days based on the last year of data."
    ];
  }

  return [
    "Show me the monthly trend of cost and revenue for this year.",
    "What are the top 5 brands by number of items sold?",
    "What is the average order value (AOV) for each month?"
  ];
};

export const isStatus = (str: string) => {
  const s = str.trim().toLowerCase();
  return s.startsWith("analyzing") ||
         s.startsWith("retrieved context") ||
         s.startsWith("running") ||
         s.startsWith("executing") ||
         s.startsWith("generating visualization");
};

export const cleanUserMessage = (text: string | undefined): string => {
  if (!text) return "";
  return text.replace(/\n\n\[System Instruction: .*?\]/g, "");
};

export const groupConversationalMessages = (rawMessages: ChatMessage[]): ChatMessage[] => {
  if (!Array.isArray(rawMessages)) return [];
  const grouped: ChatMessage[] = [];
  let turnSystemMsgs: any[] = [];

  const flushTurn = () => {
    if (turnSystemMsgs.length === 0) return;

    const currentSystemMsg: any = {
      statuses: [],
      thoughts: [],
      plan: "",
      answer: "",
      insights: "",
      suggestions: [],
      schema: null,
      data: null,
      chart: null
    };

    const narrativeChunks: string[][] = [];

    for (let i = 0; i < turnSystemMsgs.length; i++) {
      const sys = turnSystemMsgs[i];

      if (sys.error && sys.error.message) {
        currentSystemMsg.answer = currentSystemMsg.answer
          ? currentSystemMsg.answer + "\n\n" + sys.error.message
          : sys.error.message;
      }
      if (sys.schema) {
        currentSystemMsg.schema = { ...(currentSystemMsg.schema || {}), ...sys.schema };
      }
      if (sys.data) {
        currentSystemMsg.data = { ...(currentSystemMsg.data || {}), ...sys.data };
      }
      if (sys.chart) {
        currentSystemMsg.chart = { ...(currentSystemMsg.chart || {}), ...sys.chart };
      }

      if (sys.text && Array.isArray(sys.text.parts)) {
        const parts: string[] = sys.text.parts.filter((p: any) => typeof p === 'string' && p.trim().length > 0);
        if (parts.length === 0) continue;

        const textType = sys.text.textType;
        if (textType === "PLAN") {
          currentSystemMsg.plan = currentSystemMsg.plan
            ? currentSystemMsg.plan + "\n\n" + parts.join("\n\n").trim()
            : parts.join("\n\n").trim();
          continue;
        } else if (textType === "PROGRESS") {
          currentSystemMsg.statuses.push(...parts.map((p: string) => p.trim()));
          continue;
        } else if (textType === "FOLLOWUP_QUESTIONS") {
          currentSystemMsg.suggestions.push(...parts.map((p: string) => p.trim().replace(/^[0-9]+[\.\)\-]\s*/, "")));
          continue;
        } else if (textType === "THOUGHT") {
          const title = parts.length > 1 ? parts[0].trim() : "Intermediate Reasoning";
          const body = parts.length > 1 ? parts.slice(1).join("\n\n").trim() : parts[0].trim();
          currentSystemMsg.thoughts.push({ title, body });
          continue;
        } else if (textType === "FINAL_RESPONSE") {
          narrativeChunks.push(parts);
          continue;
        }

        const isExplicitSuggestionType = sys.type === "suggestions" || sys.isSuggestions;
        const areAllSuggestions = (isExplicitSuggestionType || (narrativeChunks.length > 0 && i === turnSystemMsgs.length - 1)) &&
          parts.length >= 1 && parts.every((p: string) => {
            const trimmed = p.trim().replace(/^[0-9]+[\.\)\-]\s*/, "");
            return trimmed.length > 3 &&
                   trimmed.length < 160 &&
                   !trimmed.includes('\n\n') &&
                   !trimmed.toLowerCase().includes('select ') &&
                   !trimmed.toLowerCase().includes('from ') &&
                   (trimmed.endsWith('?') || /^(What|Which|Who|How|Can|Show|Find|List|Tell|Why|Where|Give|Explain|Are|Do|Does|Is|Summarize|Compare|Analyze|Describe|Get|Check|View|Identify|Calculate|Determine|Predict|Evaluate|Highlight|Explore|Break|Rank|Display|Present|Plot|Graph|Chart|Estimate|Detail|Provide|Review|Examine|Assess|Trace|Forecast|Investigate|Name|Outline)\b/i.test(trimmed));
          });
        if (areAllSuggestions) {
          currentSystemMsg.suggestions.push(...parts.map((p: string) => p.trim().replace(/^[0-9]+[\.\)\-]\s*/, "")));
          continue;
        }

        if (parts.length === 2 && parts[0] && isStatus(parts[0])) {
          currentSystemMsg.statuses.push(parts[0].trim(), (parts[1] || "").trim());
          continue;
        }

        narrativeChunks.push(parts);
      }
    }

    for (let idx = 0; idx < narrativeChunks.length; idx++) {
      const parts = narrativeChunks[idx];
      if (!parts || parts.length === 0) continue;
      const fullText = parts.join("\n\n").trim();
      const lower = fullText.toLowerCase();

      const cleanAnswerText = (parts.length === 2 && parts[0] && parts[1] && !parts[0].startsWith("#") && parts[0].length < 60)
        ? parts[1].trim()
        : parts.join("\n\n").trim();

      if (cleanAnswerText.startsWith("### Insights") || cleanAnswerText.startsWith("Insights") || lower.startsWith("**insights**")) {
        currentSystemMsg.insights = currentSystemMsg.insights ? currentSystemMsg.insights + "\n\n" + cleanAnswerText : cleanAnswerText;
      } else {
        currentSystemMsg.answer = currentSystemMsg.answer ? currentSystemMsg.answer + "\n\n" + cleanAnswerText : cleanAnswerText;
      }
    }

    if (!currentSystemMsg.answer && currentSystemMsg.insights) {
      currentSystemMsg.answer = currentSystemMsg.insights;
    }

    if (!currentSystemMsg.answer && narrativeChunks.length > 0) {
      currentSystemMsg.answer = narrativeChunks.map(parts => parts.join("\n\n")).join("\n\n").trim();
    }

    const hasContent = Boolean(
      currentSystemMsg.answer ||
      currentSystemMsg.insights ||
      currentSystemMsg.plan ||
      currentSystemMsg.data ||
      currentSystemMsg.schema ||
      currentSystemMsg.chart ||
      currentSystemMsg.statuses.length > 0 ||
      currentSystemMsg.thoughts.length > 0
    );

    if (hasContent) {
      grouped.push({ systemMessage: currentSystemMsg });
    }
    turnSystemMsgs = [];
  };

  for (const msg of rawMessages) {
    if (msg.userMessage) {
      flushTurn();
      grouped.push(msg);
    } else if (msg.systemMessage) {
      turnSystemMsgs.push(msg.systemMessage);
    }
  }
  flushTurn();

  return grouped;
};
