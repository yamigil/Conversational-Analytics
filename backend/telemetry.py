from datetime import datetime, timezone
from typing import Optional
from pydantic import BaseModel
from firebase_admin import firestore
from google.cloud import bigquery

from config import logger, get_project_id


class AuditLogModel(BaseModel):
    event_type: str
    details: Optional[dict] = {}


def log_audit_to_firestore(user_email: str, event_type: str, details: dict):
    try:
        db = firestore.client()
        doc_ref = db.collection("audit_logs").document()
        doc_ref.set({
            "timestamp": datetime.now(timezone.utc),
            "user_email": user_email,
            "event_type": event_type,
            "details": details,
        })
        logger.info(f"Logged audit event to Firestore: {event_type}")
    except Exception as e:
        logger.error(f"Failed to log audit event to Firestore: {e}")


def get_agent_bq_analytics_config(agent_dict: Optional[dict]) -> dict:
    """Extracts native BigQuery Conversation Logging configuration from a DataAgent payload."""
    if not isinstance(agent_dict, dict):
        return {"enabled": False, "table": None}

    enabled = bool(
        agent_dict.get("bigqueryAgentAnalyticsEnabled")
        or agent_dict.get("bigquery_agent_analytics_enabled")
    )
    tbl = (
        agent_dict.get("bigqueryAgentAnalyticsTable")
        or agent_dict.get("bigquery_agent_analytics_table")
    )
    table_fqn = None
    if isinstance(tbl, dict):
        p = tbl.get("projectId") or tbl.get("project_id") or get_project_id()
        d = tbl.get("datasetId") or tbl.get("dataset_id")
        t = tbl.get("tableId") or tbl.get("table_id")
        if d and t:
            table_fqn = f"{p}.{d}.{t}"
    return {"enabled": enabled, "table": table_fqn}


def _estimate_gemini_cost_usd(prompt_tokens: int, completion_tokens: int, cached_tokens: int = 0) -> float:
    """Estimates Gemini 2.5 API token cost in USD (standard blended pricing)."""
    billable_input = max(0, prompt_tokens - cached_tokens)
    input_cost = (billable_input / 1_000_000) * 0.30
    cached_cost = (cached_tokens / 1_000_000) * 0.075
    output_cost = (completion_tokens / 1_000_000) * 2.50
    return round(input_cost + cached_cost + output_cost, 6)


def fetch_bq_agent_analytics_telemetry(
    table_fqn: str,
    conversation_name: str,
    user_token: Optional[str] = None,
) -> Optional[dict]:
    """Queries the native BigQuery Agent Analytics table (bigqueryAgentAnalyticsTable) for real
    token usage, TTFT, LLM/tool latencies, and estimated cost for a conversation session.
    """
    if not table_fqn or not conversation_name:
        return None

    parts = [p.strip("` ") for p in table_fqn.split(".")]
    if len(parts) != 3:
        return None
    project_id, dataset_id, table_id = parts
    session_short_id = conversation_name.split("/")[-1] if "/" in conversation_name else conversation_name

    try:
        if user_token and isinstance(user_token, str) and len(user_token) > 20:
            from google.oauth2.credentials import Credentials
            bq_client = bigquery.Client(credentials=Credentials(token=user_token), project=project_id)
        else:
            bq_client = bigquery.Client(project=project_id)

        query = f"""
        SELECT
            event_type,
            CAST(JSON_VALUE(latency_ms, '$.total_ms') AS INT64) AS total_ms,
            CAST(COALESCE(
                JSON_VALUE(latency_ms, '$.time_to_first_token_ms'),
                JSON_VALUE(latency_ms, '$.ttft_ms')
            ) AS INT64) AS ttft_ms,
            CAST(COALESCE(
                JSON_VALUE(attributes, '$.usage_metadata.prompt_token_count'),
                JSON_VALUE(content, '$.usage_metadata.prompt_token_count')
            ) AS INT64) AS prompt_tokens,
            CAST(COALESCE(
                JSON_VALUE(attributes, '$.usage_metadata.candidates_token_count'),
                JSON_VALUE(content, '$.usage_metadata.candidates_token_count')
            ) AS INT64) AS completion_tokens,
            CAST(COALESCE(
                JSON_VALUE(attributes, '$.usage_metadata.thoughts_token_count'),
                JSON_VALUE(content, '$.usage_metadata.thoughts_token_count')
            ) AS INT64) AS thinking_tokens,
            CAST(COALESCE(
                JSON_VALUE(attributes, '$.usage_metadata.cached_content_token_count'),
                JSON_VALUE(content, '$.usage_metadata.cached_content_token_count')
            ) AS INT64) AS cached_tokens,
            CAST(COALESCE(
                JSON_VALUE(attributes, '$.usage_metadata.total_token_count'),
                JSON_VALUE(content, '$.usage_metadata.total_token_count')
            ) AS INT64) AS total_tokens
        FROM `{project_id}.{dataset_id}.{table_id}`
        WHERE session_id IN (@full_session, @short_session)
          AND event_type IN ('LLM_RESPONSE', 'TOOL_COMPLETED', 'AGENT_COMPLETED')
        ORDER BY timestamp ASC
        LIMIT 200
        """
        job_config = bigquery.QueryJobConfig(
            query_parameters=[
                bigquery.ScalarQueryParameter("full_session", "STRING", conversation_name),
                bigquery.ScalarQueryParameter("short_session", "STRING", session_short_id),
            ]
        )
        rows = list(bq_client.query(query, job_config=job_config).result(timeout=4.0))
        if not rows:
            return None

        llm_ms = 0
        tool_ms = 0
        agent_ms = 0
        ttft_values = []
        prompt_tokens = 0
        completion_tokens = 0
        thinking_tokens = 0
        cached_tokens = 0
        total_tokens = 0
        llm_calls = 0
        tool_calls = 0

        for r in rows:
            ev = (r.get("event_type") or "").upper()
            dur = int(r.get("total_ms") or 0)
            if ev == "LLM_RESPONSE":
                llm_calls += 1
                llm_ms += dur
                if r.get("ttft_ms") is not None:
                    ttft_values.append(int(r.get("ttft_ms")))
                prompt_tokens += int(r.get("prompt_tokens") or 0)
                completion_tokens += int(r.get("completion_tokens") or 0)
                thinking_tokens += int(r.get("thinking_tokens") or 0)
                cached_tokens += int(r.get("cached_tokens") or 0)
                total_tokens += int(r.get("total_tokens") or 0)
            elif ev == "TOOL_COMPLETED":
                tool_calls += 1
                tool_ms += dur
            elif ev == "AGENT_COMPLETED":
                agent_ms += dur

        if total_tokens == 0 and (prompt_tokens or completion_tokens):
            total_tokens = prompt_tokens + completion_tokens + thinking_tokens

        return {
            "source": "bigquery_agent_analytics",
            "table": table_fqn,
            "llm_ms": llm_ms,
            "tool_ms": tool_ms,
            "total_ms": agent_ms or (llm_ms + tool_ms),
            "ttft_ms": int(sum(ttft_values) / len(ttft_values)) if ttft_values else None,
            "llm_calls": llm_calls,
            "tool_calls": tool_calls,
            "token_usage": {
                "prompt_tokens": prompt_tokens,
                "completion_tokens": completion_tokens,
                "thinking_tokens": thinking_tokens,
                "cached_tokens": cached_tokens,
                "total_tokens": total_tokens,
                "estimated_cost_usd": _estimate_gemini_cost_usd(prompt_tokens, completion_tokens + thinking_tokens, cached_tokens),
            },
        }
    except Exception as e:
        logger.debug(f"Could not query native BQ Agent Analytics table '{table_fqn}': {e}")
        return None
