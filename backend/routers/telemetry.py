from typing import Optional
from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel

from auth import get_current_user, get_analytics_client
from ca_client import ConversationalAnalyticsClient
from models import AuditLogModel, handle_route_exception
from telemetry import log_audit_to_firestore

router = APIRouter()


class ObservabilityUpdateModel(BaseModel):
    telemetry_enabled: bool = True
    bqaa_enabled: bool = True
    location: Optional[str] = None
    data_source_type: str = "BIGQUERY"


class AgentAnalyticsConfigModel(BaseModel):
    agent_name: str
    enabled: bool = True
    project_id: Optional[str] = None
    dataset_id: Optional[str] = None
    table_id: Optional[str] = None


@router.post("/api/telemetry/audit")
def audit_log(req: AuditLogModel, user: dict = Depends(get_current_user)):
    log_audit_to_firestore(
        user_email=user.get("email", "unknown"),
        event_type=req.event_type,
        details=req.details,
    )
    return {"status": "success"}


@router.get("/api/telemetry/observability")
def get_observability_settings(
    location: Optional[str] = Query(None),
    data_source_type: str = Query("BIGQUERY"),
    user: dict = Depends(get_current_user),
    client: ConversationalAnalyticsClient = Depends(get_analytics_client),
):
    """Retrieves native Conversational Analytics AgentOps Observability & BQAA status."""
    try:
        return client.retrieve_agent_ops_observability(location=location, data_source_type=data_source_type)
    except Exception as e:
        handle_route_exception(e, "retrieve agent observability settings")


@router.post("/api/telemetry/observability")
def update_observability_settings(
    req: ObservabilityUpdateModel,
    user: dict = Depends(get_current_user),
    client: ConversationalAnalyticsClient = Depends(get_analytics_client),
):
    """Enables or updates native Cloud Observability & BigQuery Agent Analytics via setAgentOpsObservability."""
    try:
        return client.set_agent_ops_observability(
            telemetry_enabled=req.telemetry_enabled,
            bqaa_enabled=req.bqaa_enabled,
            location=req.location,
            data_source_type=req.data_source_type,
        )
    except Exception as e:
        handle_route_exception(e, "update agent observability settings")


@router.post("/api/telemetry/agent-analytics")
def configure_agent_analytics(
    req: AgentAnalyticsConfigModel,
    user: dict = Depends(get_current_user),
    client: ConversationalAnalyticsClient = Depends(get_analytics_client),
):
    """Configures native BigQuery Conversation Logging (bigqueryAgentAnalyticsEnabled/Table) on a DataAgent."""
    try:
        return client.configure_agent_bq_analytics(
            agent_name=req.agent_name,
            enabled=req.enabled,
            project_id=req.project_id,
            dataset_id=req.dataset_id,
            table_id=req.table_id,
        )
    except Exception as e:
        handle_route_exception(e, "configure native BigQuery agent analytics")
