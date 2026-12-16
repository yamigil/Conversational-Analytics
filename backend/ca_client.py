import os
import json
import logging
import requests
from datetime import datetime, timezone
from typing import Optional
from google.cloud import geminidataanalytics
from google.protobuf.json_format import MessageToDict

logger = logging.getLogger("ca-web-app-client")

class ConversationalAnalyticsClient:
    def __init__(self, project_id: str, user_token: str = None, location: str = "global"):
        self.project_id = project_id
        self.user_token = user_token
        self.location = location or "global"

    def _get_location_from_name(self, resource_name: str) -> str:
        """Helper to extract location from a resource path."""
        if not resource_name:
            return "global"
        parts = resource_name.split("/")
        if "locations" in parts:
            idx = parts.index("locations")
            if idx + 1 < len(parts):
                return parts[idx + 1]
        return "global"

    def _get_agent_client(self, location: str = "global"):
        opts = None
        if location and location != "global":
            opts = {"api_endpoint": f"{location}-geminidataanalytics.googleapis.com"}
            
        if self.user_token:
            from google.oauth2.credentials import Credentials
            creds = Credentials(token=self.user_token)
            return geminidataanalytics.DataAgentServiceClient(credentials=creds, client_options=opts)
        else:
            return geminidataanalytics.DataAgentServiceClient(client_options=opts)

    def _get_chat_client(self, location: str = "global"):
        opts = None
        if location and location != "global":
            opts = {"api_endpoint": f"{location}-geminidataanalytics.googleapis.com"}
            
        if self.user_token:
            from google.oauth2.credentials import Credentials
            creds = Credentials(token=self.user_token)
            return geminidataanalytics.DataChatServiceClient(credentials=creds, client_options=opts)
        else:
            return geminidataanalytics.DataChatServiceClient(client_options=opts)

    def list_agents(self):
        """Lists all data agents in the configured location(s). Supports 'all' and comma-separated lists."""
        if self.location.lower() == "all":
            target_locations = ["global", "us"]
        elif "," in self.location:
            target_locations = [l.strip().lower() for l in self.location.split(",") if l.strip()]
        else:
            target_locations = [self.location.lower()]
            
        results = []
        for loc in target_locations:
            parent = f"projects/{self.project_id}/locations/{loc}"
            try:
                agent_client = self._get_agent_client(loc)
                logger.info(f"Listing accessible data agents with parent={parent} using client for {loc}")
                request = geminidataanalytics.ListAccessibleDataAgentsRequest(parent=parent)
                agents = agent_client.list_accessible_data_agents(request=request)
                
                for agent in agents:
                    agent_dict = MessageToDict(agent._pb if hasattr(agent, '_pb') else agent)
                    # Filter out soft-deleted agents
                    if "deleteTime" in agent_dict:
                        continue
                    results.append(agent_dict)
            except Exception as e:
                logger.warning(f"Failed listing agents via list_accessible_data_agents for location {loc}: {e}")
                # Abort immediately on definitive authentication errors to avoid slow sequential timeouts
                if "401" in str(e) or "unauthenticated" in str(e).lower():
                    raise e
                # Skip fallback if it is a clear permission denied (403) or not found
                if "403" in str(e) or "denied" in str(e).lower() or "404" in str(e):
                    continue
                
                try:
                    agent_client = self._get_agent_client(loc)
                    request = geminidataanalytics.ListDataAgentsRequest(parent=parent)
                    agents = agent_client.list_data_agents(request=request)
                    for agent in agents:
                        agent_dict = MessageToDict(agent._pb if hasattr(agent, '_pb') else agent)
                        # Filter out soft-deleted agents
                        if "deleteTime" in agent_dict:
                            continue
                        results.append(agent_dict)
                except Exception as ex:
                    logger.warning(f"Failed fallback list for location {loc}: {ex}")
                
        return results

    def get_agent(self, agent_name: str):
        """Retrieves a single data agent by name from the GCP API using its regional endpoint."""
        try:
            loc = self._get_location_from_name(agent_name)
            agent_client = self._get_agent_client(loc)
            request = geminidataanalytics.GetDataAgentRequest(name=agent_name)
            agent = agent_client.get_data_agent(request=request)
            return MessageToDict(agent._pb if hasattr(agent, '_pb') else agent)
        except Exception as e:
            logger.error(f"Failed to fetch data agent '{agent_name}' from API: {e}")
            raise e


    def create_conversation(self, agent_name: str):
        """Creates a new conversation reference with a specific agent."""
        # Resolve location dynamically based on the agent's region to prevent cross-region API failures
        loc = self._get_location_from_name(agent_name)
        parent = f"projects/{self.project_id}/locations/{loc}"
        
        conversation = geminidataanalytics.Conversation()
        conversation.agents = [agent_name]

        request = geminidataanalytics.CreateConversationRequest(
            parent=parent,
            conversation=conversation,
        )
        chat_client = self._get_chat_client(loc)
        convo = chat_client.create_conversation(request=request)
        return MessageToDict(convo._pb if hasattr(convo, '_pb') else convo)

    def list_conversations(self, agent_name: str = None):
        """Lists active conversations, optionally filtering by agent."""
        # List conversations from the agent's region to match their creation location
        loc = self._get_location_from_name(agent_name) if agent_name else "global"
        parent = f"projects/{self.project_id}/locations/{loc}"
        
        request = geminidataanalytics.ListConversationsRequest(
            parent=parent,
            page_size=100,
        )
        chat_client = self._get_chat_client(loc)
        convos = chat_client.list_conversations(request=request)
        
        results = []
        for convo in convos:
            convo_dict = MessageToDict(convo._pb if hasattr(convo, '_pb') else convo)
            # If agent_name is specified, filter by agent matching
            if agent_name:
                if 'agents' in convo_dict and agent_name in convo_dict['agents']:
                    results.append(convo_dict)
            else:
                results.append(convo_dict)
        return results

    def list_messages(self, conversation_name: str):
        """Lists all messages inside a specific conversation."""
        loc = self._get_location_from_name(conversation_name)
        
        request = geminidataanalytics.ListMessagesRequest(parent=conversation_name)
        chat_client = self._get_chat_client(loc)
        msgs = chat_client.list_messages(request=request)
        
        results = []
        for msg in msgs:
            msg_dict = MessageToDict(msg._pb if hasattr(msg, '_pb') else msg)
            if "message" in msg_dict:
                results.append(msg_dict["message"])
            else:
                results.append(msg_dict)
        # Reverse to get chronological order (API lists in descending order of create time)
        return list(reversed(results))

    def _get_auth_token(self) -> str:
        """Retrieves an active OAuth2 Bearer token using user SSO token or application default credentials."""
        if self.user_token:
            return self.user_token
        try:
            import google.auth
            from google.auth.transport.requests import Request
            creds, _ = google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
            if not creds.valid:
                creds.refresh(Request())
            if creds.token:
                return creds.token
        except Exception as e:
            logger.warning(f"google.auth.default failed: {e}. Trying fallback credentials via gcloud CLI...")

        try:
            import subprocess
            out = subprocess.check_output(["gcloud", "auth", "print-access-token"], stderr=subprocess.DEVNULL)
            token = out.decode("utf-8").strip()
            if token:
                return token
        except Exception as ex:
            logger.error(f"Fallback token generation via gcloud CLI failed: {ex}")

        raise RuntimeError("Could not resolve valid Google Cloud OAuth2 token.")

    def _parse_json_stream(self, response):
        """Incrementally parses a streaming JSON array of objects from the REST API."""
        buffer = ""
        brace_depth = 0
        in_string = False
        escape = False

        for chunk in response.iter_content(chunk_size=1024, decode_unicode=True):
            if not chunk:
                continue
            for char in chunk:
                if escape:
                    escape = False
                    buffer += char
                    continue
                if char == "\\":
                    escape = True
                    buffer += char
                    continue
                if char == '"' and not escape:
                    in_string = not in_string
                    buffer += char
                    continue
                if not in_string:
                    if char == "{":
                        if brace_depth == 0:
                            buffer = "{"
                        else:
                            buffer += char
                        brace_depth += 1
                        continue
                    elif char == "}":
                        brace_depth -= 1
                        buffer += char
                        if brace_depth == 0:
                            try:
                                obj = json.loads(buffer)
                                yield obj
                            except Exception as ex:
                                logger.warning(f"Error parsing streamed JSON chunk: {ex}")
                            buffer = ""
                        continue
                if brace_depth > 0:
                    buffer += char

    def chat_stream(
        self,
        conversation_name: Optional[str],
        agent_name: Optional[str],
        message_text: str,
        looker_credentials: dict = None,
        inline_context: Optional[geminidataanalytics.Context] = None,
        python_analysis: bool = False,
        thinking_mode: Optional[str] = "FAST",
        raw_request_sink: Optional[dict] = None
    ):
        """Sends a chat message to the Conversational Analytics API and yields response chunks.
        Supports native FAST, THINKING, and DEEP_DIVE thinking modes over streaming REST.
        """
        loc = self._get_location_from_name(conversation_name) if conversation_name else "global"
        if not loc or loc == "unknown":
            loc = self.location if self.location and self.location != "all" else "global"
        if not loc or loc == "unknown":
            loc = "global"

        parent = f"projects/{self.project_id}/locations/{loc}"
        
        # Normalize thinkingMode enum to FAST, THINKING, or DEEP_DIVE
        norm_thinking_mode = (thinking_mode or "FAST").upper()
        if norm_thinking_mode in ["FAST", "FAST_MODE"]:
            norm_thinking_mode = "FAST"
        elif norm_thinking_mode in ["THINKING", "THINKING_MODE"]:
            norm_thinking_mode = "THINKING"
        elif norm_thinking_mode in ["DEEP_DIVE", "DEEP_DIVE_MODE"]:
            norm_thinking_mode = "DEEP_DIVE"
        else:
            norm_thinking_mode = "FAST"

        body = {
            "parent": parent,
            "messages": [
                {
                    "userMessage": {
                        "text": message_text
                    }
                }
            ],
            "thinkingMode": norm_thinking_mode
        }

        if inline_context:
            if hasattr(inline_context, "_pb"):
                body["inlineContext"] = MessageToDict(inline_context._pb)
            elif isinstance(inline_context, dict):
                body["inlineContext"] = inline_context
        elif agent_name and conversation_name:
            body["conversationReference"] = {
                "conversation": conversation_name,
                "dataAgentContext": {
                    "dataAgent": agent_name
                }
            }
            if python_analysis:
                body["conversationReference"]["dataAgentContext"]["options"] = {
                    "analysis": {
                        "python": {
                            "enabled": True
                        }
                    }
                }
            if looker_credentials:
                body["conversationReference"]["dataAgentContext"]["credentials"] = {
                    "oauth": {
                        "secret": {
                            "clientId": looker_credentials.get("client_id"),
                            "clientSecret": looker_credentials.get("client_secret")
                        }
                    }
                }

        domain_prefix = "" if loc == "global" else f"{loc}-"
        # Use v1beta for GA/Beta FAST & THINKING modes, and v1alpha for Preview DEEP_DIVE mode
        api_version = "v1alpha" if norm_thinking_mode == "DEEP_DIVE" else "v1beta"
        url = f"https://{domain_prefix}geminidataanalytics.googleapis.com/{api_version}/{parent}:chat"
        try:
            token = self._get_auth_token()
        except Exception as e:
            logger.error(f"Failed to obtain auth token for chat_stream: {e}")
            yield {
                "systemMessage": {
                    "error": {
                        "message": f"Authentication failed: {str(e)}"
                    }
                }
            }
            return

        headers = {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json"
        }

        # Telemetry capture: Record exact API request payload (with token redacted for security)
        if raw_request_sink is not None:
            raw_request_sink["request"] = {
                "endpoint": url,
                "method": "POST",
                "headers": {
                    "Authorization": f"Bearer {token[:12]}...[REDACTED]",
                    "Content-Type": "application/json"
                },
                "body": body,
                "thinking_mode": norm_thinking_mode,
                "location": loc,
                "timestamp": datetime.now(timezone.utc).isoformat()
            }

        # Deep Dive requires up to 5.5 minutes (330s) client timeout per official guide
        timeout_sec = 330 if norm_thinking_mode == "DEEP_DIVE" else 90

        try:
            resp = requests.post(url, json=body, headers=headers, stream=True, timeout=timeout_sec)
            if resp.status_code >= 400:
                err_text = resp.text
                err_msg = err_text
                try:
                    err_json = resp.json()
                    if isinstance(err_json, list) and len(err_json) > 0:
                        err_json = err_json[0]
                    if isinstance(err_json, dict) and "error" in err_json:
                        err_msg = err_json["error"].get("message") or err_text
                except Exception:
                    pass
                logger.error(f"Conversational Analytics API Error ({resp.status_code}): {err_msg}")
                yield {
                    "systemMessage": {
                        "error": {
                            "message": f"Conversational Analytics API Error ({resp.status_code}): {err_msg}"
                        }
                    }
                }
                return

            for obj in self._parse_json_stream(resp):
                yield obj

        except requests.exceptions.Timeout:
            logger.error("Conversational Analytics chat request timed out.")
            yield {
                "systemMessage": {
                    "error": {
                        "message": "Deep Dive investigation exceeded the 5-minute production deadline. Try scoping your question more narrowly or specifying fewer tables."
                    }
                }
            }
        except Exception as e:
            logger.error(f"Error during Conversational Analytics streaming request: {e}")
            yield {
                "systemMessage": {
                    "error": {
                        "message": f"Connection error while streaming chat: {str(e)}"
                    }
                }
            }

    def delete_conversation(self, conversation_name: str):
        """Deletes a conversation on the server."""
        import google.auth
        from google.auth.transport.requests import AuthorizedSession
        
        loc = self._get_location_from_name(conversation_name)
        
        credentials, _ = google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
        authed_session = AuthorizedSession(credentials)
        
        domain_prefix = "" if loc == "global" else f"{loc}-"
        url = f"https://{domain_prefix}geminidataanalytics.googleapis.com/v1beta/{conversation_name}"
        response = authed_session.delete(url)
        if response.status_code != 200:
            raise Exception(f"Failed to delete conversation: {response.text}")
        return {"status": "success"}

    def retrieve_agent_ops_observability(self, location: Optional[str] = None, data_source_type: str = "BIGQUERY") -> dict:
        """Retrieves project/location Cloud Observability & BigQuery Agent Analytics (BQAA) status."""
        loc = (location or self.location or "global").lower()
        if loc == "all" or "," in loc:
            loc = "global"
        parent = f"projects/{self.project_id}/locations/{loc}"
        agent_client = self._get_agent_client(loc)
        request = geminidataanalytics.RetrieveAgentOpsObservabilityRequest(
            parent=parent,
            data_source_type=data_source_type,
        )
        resp = agent_client.retrieve_agent_ops_observability(request=request)
        return MessageToDict(resp._pb if hasattr(resp, "_pb") else resp)

    def set_agent_ops_observability(
        self,
        telemetry_enabled: bool = True,
        bqaa_enabled: bool = True,
        location: Optional[str] = None,
        data_source_type: str = "BIGQUERY",
    ) -> dict:
        """Configures Cloud Observability and BigQuery Agent Analytics (BQAA) via setAgentOpsObservability."""
        from google.protobuf import field_mask_pb2

        loc = (location or self.location or "global").lower()
        if loc == "all" or "," in loc:
            loc = "global"
        parent = f"projects/{self.project_id}/locations/{loc}"
        agent_client = self._get_agent_client(loc)
        request = geminidataanalytics.SetAgentOpsObservabilityRequest(
            parent=parent,
            telemetry_enabled=telemetry_enabled,
            bqaa_enabled=bqaa_enabled,
            data_source_type=data_source_type,
            update_mask=field_mask_pb2.FieldMask(paths=["telemetry_enabled", "bqaa_enabled"]),
        )
        resp = agent_client.set_agent_ops_observability(request=request)
        return MessageToDict(resp._pb if hasattr(resp, "_pb") else resp)

    def configure_agent_bq_analytics(
        self,
        agent_name: str,
        enabled: bool,
        project_id: Optional[str] = None,
        dataset_id: Optional[str] = None,
        table_id: Optional[str] = None,
    ) -> dict:
        """Enables or updates native BigQuery Conversation Logging on a DataAgent synchronously."""
        from google.protobuf import field_mask_pb2

        loc = self._get_location_from_name(agent_name)
        agent_client = self._get_agent_client(loc)
        paths = ["bigquery_agent_analytics_enabled"]
        data_agent_kwargs = {
            "name": agent_name,
            "bigquery_agent_analytics_enabled": enabled,
        }
        if dataset_id and table_id:
            data_agent_kwargs["bigquery_agent_analytics_table"] = geminidataanalytics.BigQueryTableReference(
                project_id=project_id or self.project_id,
                dataset_id=dataset_id,
                table_id=table_id,
            )
            paths.append("bigquery_agent_analytics_table")

        request = geminidataanalytics.UpdateDataAgentRequest(
            data_agent=geminidataanalytics.DataAgent(**data_agent_kwargs),
            update_mask=field_mask_pb2.FieldMask(paths=paths),
        )
        updated = agent_client.update_data_agent_sync(request=request)
        return MessageToDict(updated._pb if hasattr(updated, "_pb") else updated)


