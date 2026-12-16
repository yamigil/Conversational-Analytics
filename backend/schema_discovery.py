import re
from typing import Optional

from config import logger, get_project_id

def extract_questions_from_text(text: str) -> list:
    """Helper to parse and extract sample questions/query starters from a text block.
    Supports inline numbered lists, vertical numbered lists, and questions inside quotes."""
    if not text:
        return []
    questions = []
    
    # 1. Match vertical list items starting a line: e.g. "1. Question?" or "  2) Question?"
    # Requires start-of-line anchor to avoid matching inline math numbers (e.g. * 100. )
    vertical_matches = re.findall(r'(?:^|\n)\s*\d+[\.\)]\s+(.*?)(?=\n\s*\d+[\.\)]|$)', text, re.DOTALL)
    for m in vertical_matches:
        # Take the first line to avoid grabbing multiple paragraphs if subsequent indices are missing
        q = m.strip().split('\n')[0]
        q = q.rstrip(".,; ")
        if 15 < len(q) < 160:
            if any(k in q.lower() for k in ["primary key", "key column", "foreign key", "table schema", "property graph", "insights table"]):
                continue
            if q.count(":") > 1 or q.count("`") > 2 or "*" in q or "#" in q:
                continue
            if not q.endswith("?"):
                first_word = q.split()[0].lower() if q.split() else ""
                question_starters = {"what", "which", "who", "how", "can", "show", "find", "list", "are", "do", "does", "is", "why", "where", "summarize", "count", "compare", "give"}
                if first_word not in question_starters:
                    continue
                q += "?"
            questions.append(q)
            
    # 2. Match inline list items: e.g. "(1) Question? (2) Question?"
    # Requires parentheses around the numbers to prevent false positives with plain floats
    inline_matches = re.findall(r'(?:^|\s)\(\d+\)\s+(.*?)(?=\s+\(\d+\)|$)', text, re.DOTALL)
    for m in inline_matches:
        q = m.strip().rstrip(".,; ")
        if 15 < len(q) < 160:
            if any(k in q.lower() for k in ["primary key", "key column", "foreign key", "table schema", "property graph", "insights table"]):
                continue
            if q.count(":") > 1 or q.count("`") > 2 or "*" in q or "#" in q:
                continue
            if not q.endswith("?"):
                first_word = q.split()[0].lower() if q.split() else ""
                question_starters = {"what", "which", "who", "how", "can", "show", "find", "list", "are", "do", "does", "is", "why", "where", "summarize", "count", "compare", "give"}
                if first_word not in question_starters:
                    continue
                q += "?"
            if q not in questions:
                questions.append(q)
            
    # 2. Extract questions inside quotes ending with a question mark (fallback/extra)
    quoted_matches = re.findall(r'["\']([^"\']+\?)["\']', text)
    for m in quoted_matches:
        q = m.strip()
        if 15 < len(q) < 160:
            if not any(k in q.lower() for k in ["primary key", "key column", "foreign key", "table schema"]):
                if q.count(":") > 1 or q.count("`") > 2 or "*" in q or "#" in q:
                    continue
                if not any(k in q.upper() for k in ["SELECT", "FROM", "WHERE", "WITH", "LIMIT"]):
                    q = re.sub(r'[\*\`\_]', '', q)
                    if q not in questions:
                        questions.append(q)
                    
    return questions

_TABLE_SUGGESTIONS_CACHE = {}

def get_table_specific_suggestions(table_name: str, agent_name: str = "") -> list:
    """Returns premium, highly-analytical table-level suggested queries dynamically for ANY connected agent.
    First attempts dynamic AI generation via Gemini 2.5 Flash-Lite; falls back to semantic intent heuristics if offline.
    """
    clean_name = table_name.lower().strip()
    cache_key = (clean_name, agent_name.lower().strip())
    if cache_key in _TABLE_SUGGESTIONS_CACHE:
        logger.info(f"Returning cached table suggestions for '{clean_name}' (cache hit!)")
        return _TABLE_SUGGESTIONS_CACHE[cache_key]
    
    # 1. Dynamically generate via Gemini 2.5 Flash-Lite for zero hardcoding adaptability to brand new agents
    try:
        import json
        from gemini_client import call_gemini
        prompt = (
            f"Generate exactly 3 analytical, domain-specific business questions that an enterprise analyst would ask "
            f"about the BigQuery table '{table_name}' connected to the data agent '{agent_name}'. "
            f"CRITICAL RULES:\n"
            f"1. Ground questions strictly on standard, measurable SQL database metrics (e.g. revenue, order volume, user activity, traffic source, order status, product categories).\n"
            f"2. Do NOT invent hypothetical features, unverified external systems, or unverified modules (such as 'recommendation engine', 'loyalty points', 'promo campaigns', or 'summer_sale').\n"
            f"3. Focus on aggregated metrics, category distributions, top 10 rankings, or time-based trends.\n"
            f"Return ONLY a JSON array of exactly 3 natural language question strings, without markdown backticks.\n"
            f"Example: [\"What is the total revenue by traffic source?\", \"Which product categories have the highest order volume?\", \"Show daily transaction trends over the last quarter.\"]"
        )
        raw_json = call_gemini(prompt, "You are a senior data analyst.", response_mime_type="application/json", temperature=0.3)
        if raw_json:
            cleaned = raw_json.strip()
            if cleaned.startswith("```json"):
                cleaned = cleaned[7:]
            if cleaned.endswith("```"):
                cleaned = cleaned[:-3]
            parsed = json.loads(cleaned.strip())
            if isinstance(parsed, list) and len(parsed) >= 2:
                res = [str(q).strip() for q in parsed[:3]]
                _TABLE_SUGGESTIONS_CACHE[cache_key] = res
                return res
    except Exception as ex:
        logger.debug(f"Dynamic table suggestion generation fallback for {table_name}: {ex}")

    # 2. Dynamic string interpolation fallback (offline/rate-limited fallback)
    clean_label = clean_name.replace("_", " ").title()
    res = [
        f"What are the top 10 records and main columns inside the {clean_label} table?",
        f"Can you show me the total record count and daily activity trends for {clean_label}?",
        f"What is the distribution of key categories and statuses across {clean_label}?"
    ]
    _TABLE_SUGGESTIONS_CACHE[cache_key] = res
    return res

# In-memory caches to guarantee sub-millisecond response times for database metadata scans
_PROJECT_GRAPHS_CACHE = {}
_GRAPH_SCHEMA_CACHE = {}

def discover_project_graphs(project_id: str, user_token: Optional[str] = None) -> list:
    """Dynamically scans all datasets in a GCP project to discover BigQuery Property Graphs (100% dynamic, zero hardcoding!).
    Uses an in-memory cache to ensure sub-millisecond response times for subsequent calls.
    """
    global _PROJECT_GRAPHS_CACHE
    cache_key = (project_id, user_token is not None)
    if cache_key in _PROJECT_GRAPHS_CACHE:
        logger.info(f"Returning cached property graphs for project '{project_id}' (cache hit!)")
        return _PROJECT_GRAPHS_CACHE[cache_key]

    try:
        from google.cloud import bigquery
        if user_token:
            from google.oauth2.credentials import Credentials
            creds = Credentials(token=user_token)
            bq_client = bigquery.Client(credentials=creds, project=project_id)
        else:
            bq_client = bigquery.Client(project=project_id)
            
        logger.info(f"Scanning project '{project_id}' to discover BigQuery Property Graphs dynamically...")
        datasets = list(bq_client.list_datasets())
        graphs = []
        for dataset in datasets:
            dataset_id = dataset.dataset_id
            if dataset_id.startswith("_") or dataset_id.lower() in ["information_schema"]:
                continue
                
            try:
                # Query INFORMATION_SCHEMA for property graphs in this dataset
                query = f"SELECT property_graph_name FROM `{project_id}.{dataset_id}.INFORMATION_SCHEMA.PROPERTY_GRAPHS`"
                query_job = bq_client.query(query)
                results = list(query_job.result(timeout=2.0))
                for row in results:
                    graph_name = row['property_graph_name']
                    graphs.append({
                        "project_id": project_id,
                        "dataset_id": dataset_id,
                        "graph_name": graph_name
                    })
            except Exception:
                # Ignore datasets where we don't have access or that don't support the metadata view
                continue
                
        logger.info(f"Dynamically discovered property graphs in project: {graphs}")
        _PROJECT_GRAPHS_CACHE[cache_key] = graphs
        return graphs
    except Exception as e:
        logger.error(f"Error scanning project property graphs: {e}")
        return []

def generate_graph_node_suggestions(nodes: list, edges: list) -> dict:
    """Uses Gemini to dynamically generate 3 premium, highly-analytical, and domain-specific
    query suggestions for each node in a property graph, based on the entire graph's structure.
    """
    import json
    from gemini_client import call_gemini
    
    # Prepare a compact representation of the graph for the prompt
    nodes_summary = []
    for n in nodes:
        nodes_summary.append({
            "id": n["id"],
            "label": n["label"],
            "description": n["description"]
        })
        
    edges_summary = []
    for e in edges:
        edges_summary.append({
            "source": e["source"],
            "target": e["target"],
            "label": e["label"]
        })
        
    system_instruction = (
        "You are an expert database analyst and data scientist. Generate deeply analytical, multi-hop, "
        "and domain-specific business query suggestions (query starters) for a data portal based on the provided BigQuery Property Graph schema. "
        "For each node in the graph, generate exactly 3 sophisticated suggested questions that a senior business user or analyst would ask. "
        "\nCRITICAL RULES FOR QUESTIONS:\n"
        "1. Multi-Hop & Relational Depth: Questions MUST traverse multiple relationships across the graph (e.g., linking Customers -> Vehicles -> ServiceVisits -> DealJackets, or Users -> Orders -> Products -> Distribution Centers).\n"
        "2. Meaningful Business Value: Avoid superficial single-table lookups. Examples of great questions:\n"
        "   - 'Which customers own a leased vehicle but have never brought it into our service bay for a maintenance visit?'\n"
        "   - 'What is the average repair cost and turnaround time for vehicles financed under our high-value deal jackets?'\n"
        "   - 'Show me customer retention trends comparing those with multiple vehicles against single-vehicle owners.'\n"
        "3. Realistic & Broad Filters: Do NOT invent arbitrary narrow filter values (like specific cities or states that might not exist in sample datasets). Ask analytical comparisons across dealerships, customer tiers, or date ranges.\n"
        "\nReturn the result ONLY as a raw JSON object mapping each node ID to a list of exactly 3 questions. "
        "Do not include any markdown formatting or backticks in your response. Example output format:\n"
        "{\n"
        "  \"node_id_1\": [\"Question 1?\", \"Question 2?\", \"Question 3?\"],\n"
        "  \"node_id_2\": [\"Question 1?\", \"Question 2?\", \"Question 3?\"]\n"
        "}"
    )
    
    prompt = (
        f"Here is the BigQuery Property Graph schema:\n"
        f"Nodes:\n{json.dumps(nodes_summary, indent=2)}\n\n"
        f"Edges (Connections):\n{json.dumps(edges_summary, indent=2)}\n"
    )
    
    try:
        raw_json = call_gemini(prompt, system_instruction, response_mime_type="application/json", temperature=0.3)
        if raw_json:
            cleaned = raw_json.strip()
            if cleaned.startswith("```json"):
                cleaned = cleaned[7:]
            if cleaned.endswith("```"):
                cleaned = cleaned[:-3]
            parsed = json.loads(cleaned.strip())
            if isinstance(parsed, dict):
                logger.info(f"Successfully generated custom graph suggestions via Gemini for nodes: {list(parsed.keys())}")
                # Ensure all keys are lowercase strings and values are lists of strings
                return {str(k).lower().strip(): [str(v) for v in val] for k, val in parsed.items() if isinstance(val, list)}
    except Exception as ex:
        logger.warning(f"Failed to generate custom graph suggestions with Gemini: {ex}. Using generic fallbacks.")
    return {}

def _parse_graph_from_ddl(ddl: str, project_id: str, dataset_id: str) -> tuple[list, list]:
    """Fallback parser that extracts node tables and edge tables from a CREATE PROPERTY GRAPH DDL statement."""
    if not ddl:
        return [], []
    nodes = []
    edges = []
    seen_nodes = set()

    # Extract NODE TABLES ( ... ) block
    node_block_match = re.search(r'NODE\s+TABLES\s*\((.*?)\)(?:\s*EDGE\s+TABLES|\s*;|\s*$)', ddl, re.IGNORECASE | re.DOTALL)
    if node_block_match:
        node_block = node_block_match.group(1)
        # Match table references like `proj.ds.tbl` or ds.tbl or tbl (optionally followed by AS alias)
        for m in re.finditer(r'(?:^|,)\s*`?([a-zA-Z0-9_$-]+(?:\.[a-zA-Z0-9_$-]+){0,2})`?(?:\s+AS\s+`?([a-zA-Z0-9_$-]+)`?)?', node_block, re.IGNORECASE):
            raw_tbl = m.group(1).strip()
            alias = m.group(2).strip() if m.group(2) else None
            if raw_tbl.upper() in {"KEY", "LABEL", "PROPERTIES", "ALL", "ARE", "NO", "DEFAULT", "DYNAMIC"}:
                continue
            parts = raw_tbl.split(".")
            tbl_id = parts[-1]
            node_id = alias or tbl_id
            if node_id.lower() in seen_nodes:
                continue
            seen_nodes.add(node_id.lower())
            full_name = raw_tbl if len(parts) == 3 else (f"{project_id}.{raw_tbl}" if len(parts) == 2 else f"{project_id}.{dataset_id}.{tbl_id}")
            clean_label = node_id.replace("_", " ").title()
            singular_type = clean_label[:-1] if clean_label.lower().endswith("s") and len(clean_label) > 2 else clean_label
            nodes.append({
                "id": node_id,
                "label": clean_label.upper(),
                "fullName": full_name,
                "icon": tbl_id.lower(),
                "type": singular_type.lower(),
                "description": f"Property graph node representing {clean_label.lower()} entities ({full_name})."
            })

    # Extract EDGE TABLES ( ... ) relationships using SOURCE KEY ... REFERENCES <src> ... DESTINATION KEY ... REFERENCES <dst>
    edge_block_match = re.search(r'EDGE\s+TABLES\s*\((.*)\)\s*;?\s*$', ddl, re.IGNORECASE | re.DOTALL)
    if edge_block_match:
        edge_block = edge_block_match.group(1)
        for m in re.finditer(
            r'SOURCE\s+KEY\s*\([^)]+\)\s+REFERENCES\s+`?([a-zA-Z0-9_$.-]+)`?(?:\s*\([^)]*\))?.*?'
            r'DESTINATION\s+KEY\s*\([^)]+\)\s+REFERENCES\s+`?([a-zA-Z0-9_$.-]+)`?(?:\s*\([^)]*\))?'
            r'(?:.*?LABEL\s+`?([a-zA-Z0-9_-]+)`?)?',
            edge_block,
            re.IGNORECASE | re.DOTALL
        ):
            src = m.group(1).split(".")[-1]
            dst = m.group(2).split(".")[-1]
            lbl = (m.group(3) or "RELATED_TO").upper()
            edges.append({"source": src, "target": dst, "label": lbl})

    return nodes, edges


def discover_bq_graph_schema(
    project_id: str,
    dataset_id: str,
    property_graph_id: Optional[str] = None,
    user_token: Optional[str] = None
) -> Optional[dict]:
    """Queries BigQuery INFORMATION_SCHEMA.PROPERTY_GRAPHS to dynamically discover the property graph schema.
    Supports targeting a specific property_graph_id, parses JSON metadata strings safely, and falls back to DDL parsing.
    """
    global _GRAPH_SCHEMA_CACHE
    import json

    cache_key = (project_id, dataset_id, property_graph_id or "__first__")
    if cache_key in _GRAPH_SCHEMA_CACHE:
        logger.info(f"Returning cached graph schema for {project_id}.{dataset_id} ({property_graph_id or 'default'}) (cache hit!)")
        return _GRAPH_SCHEMA_CACHE[cache_key]

    try:
        from google.cloud import bigquery
        # Always bill the BigQuery metadata job to the user's active GCP project (not the target graph's project,
        # which may be a read-only public or cross-project dataset where bigquery.jobs.create is denied).
        billing_project = get_project_id() or project_id
        if user_token and isinstance(user_token, str) and len(user_token) > 20:
            from google.oauth2.credentials import Credentials
            creds = Credentials(token=user_token)
            bq_client = bigquery.Client(credentials=creds, project=billing_project)
        else:
            bq_client = bigquery.Client(project=billing_project)

        rows = []
        # 1. Try dataset-scoped INFORMATION_SCHEMA.PROPERTY_GRAPHS first (works across projects & regions cleanly)
        try:
            if property_graph_id:
                ds_query = f"""
                SELECT property_graph_name, property_graph_metadata_json, ddl
                FROM `{project_id}.{dataset_id}.INFORMATION_SCHEMA.PROPERTY_GRAPHS`
                WHERE LOWER(property_graph_name) = LOWER(@graph_name)
                LIMIT 1
                """
                job_config = bigquery.QueryJobConfig(
                    query_parameters=[bigquery.ScalarQueryParameter("graph_name", "STRING", property_graph_id)]
                )
                rows = list(bq_client.query(ds_query, job_config=job_config).result(timeout=10.0))
            else:
                ds_query = f"""
                SELECT property_graph_name, property_graph_metadata_json, ddl
                FROM `{project_id}.{dataset_id}.INFORMATION_SCHEMA.PROPERTY_GRAPHS`
                LIMIT 1
                """
                rows = list(bq_client.query(ds_query).result(timeout=10.0))
        except Exception as ds_err:
            logger.info(f"Dataset-scoped PROPERTY_GRAPHS query failed for {project_id}.{dataset_id} ({ds_err}); falling back to regional view.")

        # 2. Fallback to regional INFORMATION_SCHEMA.PROPERTY_GRAPHS view
        if not rows:
            try:
                dataset = bq_client.get_dataset(f"{project_id}.{dataset_id}")
                location = dataset.location
                if location:
                    params = [bigquery.ScalarQueryParameter("dataset_id", "STRING", dataset_id)]
                    where_clause = "WHERE property_graph_schema = @dataset_id"
                    if property_graph_id:
                        where_clause += " AND LOWER(property_graph_name) = LOWER(@graph_name)"
                        params.append(bigquery.ScalarQueryParameter("graph_name", "STRING", property_graph_id))
                    graph_query = f"""
                    SELECT property_graph_name, property_graph_metadata_json, ddl
                    FROM `{project_id}.region-{location.lower()}.INFORMATION_SCHEMA.PROPERTY_GRAPHS`
                    {where_clause}
                    LIMIT 1
                    """
                    job_config = bigquery.QueryJobConfig(query_parameters=params)
                    rows = list(bq_client.query(graph_query, job_config=job_config).result(timeout=10.0))
            except Exception as reg_err:
                logger.warning(f"Regional PROPERTY_GRAPHS query failed for {project_id}.{dataset_id}: {reg_err}")

        if not rows:
            logger.info(f"No BigQuery property graphs found in dataset '{project_id}.{dataset_id}' (graph='{property_graph_id}').")
            return None

        row = rows[0]
        raw_metadata = row.get('property_graph_metadata_json')
        ddl_text = row.get('ddl') or ""

        # BigQuery returns property_graph_metadata_json as a JSON STRING; parse it safely!
        metadata = {}
        if isinstance(raw_metadata, dict):
            metadata = raw_metadata
        elif isinstance(raw_metadata, str) and raw_metadata.strip():
            try:
                metadata = json.loads(raw_metadata)
            except Exception as json_err:
                logger.warning(f"Failed to json.loads property_graph_metadata_json: {json_err}")

        # 3. Parse nodeTables dynamically (supporting both BigQuery metadata JSON formats)
        nodes = []
        alias_to_node_id = {}
        for nt in metadata.get('nodeTables', []):
            raw_name = nt.get('name', '')
            base_tbl = nt.get('baseTableName') or nt.get('dataSourceName') or raw_name
            base_parts = [p.strip('`') for p in base_tbl.split('.') if p.strip('`')]

            table_id = base_parts[-1] if base_parts else raw_name.split('.')[-1]
            node_alias = raw_name.split('.')[-1] if raw_name else table_id

            if len(base_parts) == 3:
                full_name = ".".join(base_parts)
            elif len(base_parts) == 2:
                full_name = f"{project_id}.{base_parts[0]}.{base_parts[1]}"
            else:
                base_catalog = nt.get('catalog') or project_id
                base_schema = nt.get('schema') or nt.get('baseSchema') or dataset_id
                full_name = f"{base_catalog}.{base_schema}.{table_id}"

            label = node_alias
            if nt.get('labelNames') and isinstance(nt['labelNames'], list) and nt['labelNames']:
                label = nt['labelNames'][0]
            elif nt.get('labelAndProperties') and isinstance(nt['labelAndProperties'], list) and nt['labelAndProperties']:
                label = nt['labelAndProperties'][0].get('label', label)

            clean_label = label.replace("_", " ").title()
            singular_type = clean_label[:-1] if clean_label.lower().endswith("s") and len(clean_label) > 2 else clean_label

            nodes.append({
                "id": table_id,
                "label": clean_label.upper(),
                "fullName": full_name,
                "icon": table_id.lower(),
                "type": singular_type.lower(),
                "description": f"BigQuery Property Graph node representing {clean_label.lower()} entities ({full_name})."
            })
            # Map all possible identifiers (table_id, alias, full name, label) to this node's id
            for alias_key in {table_id, node_alias, raw_name, base_tbl, label}:
                if alias_key:
                    alias_to_node_id[alias_key.lower()] = table_id
                    alias_to_node_id[alias_key.split('.')[-1].lower()] = table_id

        # 4. Parse edgeTables dynamically (supporting both sourceNodeTable and sourceNodeReference schemas)
        edges = []
        for et in metadata.get('edgeTables', []):
            label = et.get('name', 'RELATED_TO').split('.')[-1]
            if et.get('labelNames') and isinstance(et['labelNames'], list) and et['labelNames']:
                label = et['labelNames'][0]
            elif et.get('labelAndProperties') and isinstance(et['labelAndProperties'], list) and et['labelAndProperties']:
                label = et['labelAndProperties'][0].get('label', label)

            src_ref = et.get('sourceNodeTable') or et.get('sourceNodeReference') or {}
            dst_ref = et.get('destinationNodeTable') or et.get('destinationNodeReference') or {}

            if isinstance(src_ref, str):
                source_table = src_ref
            elif isinstance(src_ref, dict):
                source_table = src_ref.get('nodeTableName') or src_ref.get('nodeTable') or src_ref.get('name') or ''
            else:
                source_table = ''

            if isinstance(dst_ref, str):
                dest_table = dst_ref
            elif isinstance(dst_ref, dict):
                dest_table = dst_ref.get('nodeTableName') or dst_ref.get('nodeTable') or dst_ref.get('name') or ''
            else:
                dest_table = ''

            src_raw = source_table.split('.')[-1]
            dst_raw = dest_table.split('.')[-1]
            source_id = alias_to_node_id.get(source_table.lower()) or alias_to_node_id.get(src_raw.lower()) or src_raw
            dest_id = alias_to_node_id.get(dest_table.lower()) or alias_to_node_id.get(dst_raw.lower()) or dst_raw

            if source_id and dest_id:
                edges.append({
                    "source": source_id,
                    "target": dest_id,
                    "label": label.upper()
                })

        # 5. Fallback to DDL parsing if metadata JSON did not yield node tables
        if not nodes and ddl_text:
            logger.info(f"Parsing property graph '{row.get('property_graph_name')}' from DDL fallback.")
            nodes, edges = _parse_graph_from_ddl(ddl_text, project_id, dataset_id)

        if not nodes:
            logger.warning(f"Property graph '{row.get('property_graph_name')}' in {project_id}.{dataset_id} yielded 0 nodes.")
            return None

        # 6. Generate node suggestions (Try Gemini first, fallback to generic templates)
        raw_suggestions = generate_graph_node_suggestions(nodes, edges)
        node_suggestions = {**raw_suggestions}

        for n in nodes:
            table_id = n["id"]
            lookup_id = table_id.lower().strip()
            if lookup_id not in node_suggestions or len(node_suggestions[lookup_id]) < 3:
                clean_label = n["label"].replace("_", " ").title()
                node_suggestions[lookup_id] = [
                    f"What are the most common relationships and connections starting from {clean_label.lower()}?",
                    f"Can you summarize the top 10 attributes and key columns inside the {clean_label.lower()} table?",
                    f"Show me the latest activity trends and records in {clean_label.lower()}."
                ]

        res = {
            "nodes": nodes,
            "edges": edges,
            "nodeSuggestions": node_suggestions,
            "projectId": project_id,
            "datasetId": dataset_id,
            "propertyGraphId": row.get('property_graph_name') or property_graph_id
        }

        if raw_suggestions:
            _GRAPH_SCHEMA_CACHE[cache_key] = res
        else:
            logger.info(f"Gemini API returned fallback questions for {dataset_id}; bypassing schema cache so subsequent requests retry Gemini.")

        return res

    except Exception as e:
        logger.error(f"Failed to dynamically discover BigQuery property graph schema: {e}")
        return None


def enrich_agent_metadata(agent: dict, skip_db_scan: bool = False, user_token: Optional[str] = None) -> dict:
    """Enriches a data agent with dynamically generated suggested questions, property graph schemas, and welcome subtitles."""
    display_name = agent.get("displayName", "Data Agent")
    name_lower = display_name.lower()
    description = agent.get("description", "")
    desc_lower = description.lower()

    # 1. Safely locate system instructions, table references, property graph references, and curated example queries
    system_instruction = ""
    tables = []
    property_graphs = []
    example_questions = []
    has_non_bq_sources = False
    da_agent = agent.get("dataAnalyticsAgent", {})

    for context_key in ["publishedContext", "lastPublishedContext", "stagingContext"]:
        context = da_agent.get(context_key, {})
        if not isinstance(context, dict):
            continue
        if not system_instruction and context.get("systemInstruction"):
            system_instruction = context["systemInstruction"]

        # Extract official golden example queries from the Conversational Analytics API context
        for eq in context.get("exampleQueries", []):
            if isinstance(eq, dict):
                nlq = eq.get("naturalLanguageQuestion") or eq.get("natural_language_question")
                if nlq and isinstance(nlq, str) and nlq.strip() and nlq.strip() not in example_questions:
                    example_questions.append(nlq.strip())

        ds_refs = context.get("datasourceReferences", {})
        if ds_refs.get("looker") or ds_refs.get("studio"):
            has_non_bq_sources = True

        bq_ref = ds_refs.get("bq", {})
        for t in bq_ref.get("tableReferences", []):
            project = t.get("projectId", "")
            dataset = t.get("datasetId", "")
            table = t.get("tableId", "")
            if dataset and table:
                table_str = f"{project}.{dataset}.{table}" if project else f"{dataset}.{table}"
                if table_str not in tables:
                    tables.append(table_str)

        # Extract BigQuery Property Graph references (GA in Conversational Analytics API)
        pg_refs = bq_ref.get("propertyGraphReferences", []) or bq_ref.get("graphReferences", [])
        for pg in pg_refs:
            pg_proj = pg.get("projectId") or get_project_id()
            pg_ds = pg.get("datasetId", "")
            pg_id = pg.get("propertyGraphId") or pg.get("graphId") or ""
            if pg_ds:
                entry = {"project_id": pg_proj, "dataset_id": pg_ds, "property_graph_id": pg_id}
                if entry not in property_graphs:
                    property_graphs.append(entry)

    # 2. Classify whether this is a Graph Agent BEFORE any dataset fallback scanning
    is_graph_agent = (
        len(property_graphs) > 0 or
        "graph" in name_lower or
        "graph" in desc_lower or
        any(k in name_lower or k in desc_lower for k in ["customer-360", "customer360", "c360", "customer 360"])
    )

    # Dynamic Graph Detection: if not detected yet, check if there is a property graph in the project
    # matching the agent's name (only when no flat tables or non-BQ sources are explicitly configured)
    if not is_graph_agent and not skip_db_scan and not tables and not has_non_bq_sources:
        active_project = get_project_id()
        discovered_graphs = discover_project_graphs(active_project, user_token=user_token)
        for g in discovered_graphs:
            g_dataset = g["dataset_id"].lower()
            g_name = g["graph_name"].lower()
            if name_lower == g_dataset or name_lower == g_name or g_dataset in name_lower or g_name in name_lower:
                is_graph_agent = True
                logger.info(f"Dynamically classified Agent '{display_name}' as a Graph Agent because it matches discovered graph '{g_dataset}.{g_name}'")
                break

    agent["isGraphAgent"] = is_graph_agent
    if property_graphs:
        agent["propertyGraphReferences"] = property_graphs

    # 3. Extract suggested queries: prioritize official API exampleQueries, then description, then systemInstruction
    suggestions = list(example_questions[:3])
    if len(suggestions) < 3 and description:
        suggestions.extend(extract_questions_from_text(description))
    if len(suggestions) < 3 and system_instruction:
        suggestions.extend(extract_questions_from_text(system_instruction))

    unique_suggestions = []
    for s in suggestions:
        if s not in unique_suggestions:
            unique_suggestions.append(s)
    suggestions = unique_suggestions[:3]

    # 4. Fallback: Dynamic rich table-based queries for custom agents with explicit tables
    if len(suggestions) < 3 and tables:
        primary_table = tables[0].split(".")[-1]
        if skip_db_scan:
            table_suggestions = [
                f"Can you give me a summary of the data in the {primary_table} table?",
                f"What are the key metrics and columns available in {primary_table}?",
                f"Show me the top 10 most recent records from {primary_table}."
            ]
        else:
            table_suggestions = get_table_specific_suggestions(primary_table, display_name)
        for ts in table_suggestions:
            if ts not in suggestions:
                suggestions.append(ts)
        suggestions = suggestions[:3]

    # 5. Generate welcome subtitle dynamically
    welcome_subtitle = description
    if not welcome_subtitle:
        if tables:
            clean_tables = [t.split(".")[-1] for t in tables]
            welcome_subtitle = f"Ask any analytical question about your connected data tables (including {', '.join(clean_tables[:2])})."
        else:
            welcome_subtitle = "Ask any analytical question about your business data, cost trends, or performance."

    # 6. Discover & attach Graph Database Schema (strictly scoped to the actual Property Graph — never dumping unrelated dataset tables!)
    if is_graph_agent:
        if skip_db_scan:
            agent["graphData"] = None
            welcome_subtitle = "Explore your connected BigQuery Property Graph dynamically. Hover and click nodes to discover relationships."
        else:
            discovered_schema = None

            # Priority A: Use explicit propertyGraphReferences from the Conversational Analytics Data Agent API!
            if property_graphs:
                merged_nodes = []
                merged_edges = []
                merged_suggestions = {}
                seen_node_ids = set()
                first_proj = property_graphs[0]["project_id"]
                first_ds = property_graphs[0]["dataset_id"]
                for pg in property_graphs:
                    pg_schema = discover_bq_graph_schema(
                        pg["project_id"],
                        pg["dataset_id"],
                        property_graph_id=pg.get("property_graph_id") or None,
                        user_token=user_token
                    )
                    if pg_schema:
                        for n in pg_schema.get("nodes", []):
                            if n["id"] not in seen_node_ids:
                                seen_node_ids.add(n["id"])
                                merged_nodes.append(n)
                        merged_edges.extend(pg_schema.get("edges", []))
                        merged_suggestions.update(pg_schema.get("nodeSuggestions", {}))
                if merged_nodes:
                    discovered_schema = {
                        "nodes": merged_nodes,
                        "edges": merged_edges,
                        "nodeSuggestions": merged_suggestions,
                        "projectId": first_proj,
                        "datasetId": first_ds,
                        "propertyGraphId": property_graphs[0].get("property_graph_id")
                    }

            # Priority B: If agent has explicit tableReferences, check that dataset for a property graph
            if not discovered_schema and tables:
                first_table = tables[0]
                parts = first_table.split(".")
                if len(parts) == 3:
                    t_proj, t_ds = parts[0], parts[1]
                elif len(parts) == 2:
                    t_proj, t_ds = get_project_id(), parts[0]
                else:
                    t_proj, t_ds = None, None
                if t_proj and t_ds:
                    discovered_schema = discover_bq_graph_schema(t_proj, t_ds, user_token=user_token)

            # Priority C: Scan active BigQuery project for Property Graphs matching the agent's name/description
            if not discovered_schema:
                active_project = get_project_id()
                discovered_graphs = discover_project_graphs(active_project, user_token=user_token)
                if discovered_graphs:
                    best_graph = None
                    agent_keywords = set(re.findall(r'[a-z0-9]+', f"{name_lower} {desc_lower}"))
                    generic = {"graph", "agent", "database", "demo", "dataset", "project", "the", "sample", "data", "for", "and", "with", "bigquery", "powered"}
                    agent_keywords = {w for w in agent_keywords if len(w) > 2 and w not in generic}

                    max_matches = 0
                    for g in discovered_graphs:
                        g_dataset = g["dataset_id"].lower()
                        g_name = g["graph_name"].lower()
                        matches = sum(1 for kw in agent_keywords if kw in g_dataset or kw in g_name)
                        if matches > max_matches:
                            max_matches = matches
                            best_graph = g

                    if max_matches > 0 and best_graph:
                        logger.info(
                            f"Dynamically bound Graph Agent '{display_name}' to matching Property Graph "
                            f"'{best_graph['project_id']}.{best_graph['dataset_id']}.{best_graph['graph_name']}' (matches={max_matches})"
                        )
                        discovered_schema = discover_bq_graph_schema(
                            best_graph["project_id"],
                            best_graph["dataset_id"],
                            property_graph_id=best_graph["graph_name"],
                            user_token=user_token
                        )
                    else:
                        logger.info(f"No matching Property Graphs found in project '{active_project}' for agent '{display_name}'.")

            if discovered_schema:
                agent["graphData"] = discovered_schema
                welcome_subtitle = f"Explore your connected BigQuery Property Graph '{discovered_schema.get('propertyGraphId') or discovered_schema.get('datasetId')}'. Hover and click nodes to discover relationships and ask questions!"
            elif tables:
                # Only render explicitly configured tableReferences (never dump unrelated dataset tables or fabricate fake circular REFERENCES edges)
                fallback_nodes = []
                node_suggs = {}
                for t in tables:
                    clean_name = t.split(".")[-1] if "." in t else t
                    clean_label = clean_name.replace("_", " ").title()
                    singular_type = clean_label[:-1] if clean_label.lower().endswith("s") and len(clean_label) > 2 else clean_label
                    fallback_nodes.append({
                        "id": clean_name,
                        "label": clean_label.upper(),
                        "fullName": t,
                        "icon": clean_name.lower(),
                        "type": singular_type.lower(),
                        "description": f"Connected database table representing {clean_label.lower()} entities ({t})."
                    })
                    node_suggs[clean_name] = get_table_specific_suggestions(clean_name, display_name)

                parts = tables[0].split(".")
                rel_proj = parts[0] if len(parts) == 3 else get_project_id()
                rel_ds = parts[1] if len(parts) == 3 else (parts[0] if len(parts) == 2 else None)
                agent["graphData"] = {
                    "nodes": fallback_nodes,
                    "edges": [],
                    "nodeSuggestions": node_suggs,
                    "projectId": rel_proj,
                    "datasetId": rel_ds
                }
            else:
                pg_ref_str = None
                if property_graphs:
                    pg0 = property_graphs[0]
                    pg_ref_str = ".".join(p for p in [pg0.get("project_id"), pg0.get("dataset_id"), pg0.get("property_graph_id")] if p)
                agent["graphData"] = {
                    "nodes": [],
                    "edges": [],
                    "nodeSuggestions": {},
                    "projectId": property_graphs[0]["project_id"] if property_graphs else get_project_id(),
                    "datasetId": property_graphs[0]["dataset_id"] if property_graphs else None,
                    "propertyGraphRef": pg_ref_str,
                    "schemaStatus": "managed_graph",
                    "schemaMessage": (
                        "This Data Agent is connected to a managed BigQuery Property Graph whose underlying "
                        "INFORMATION_SCHEMA metadata is not directly readable with your current BigQuery credentials. "
                        "This is normal for Google-managed or cross-project sample graphs — you can still chat with "
                        "and query the agent normally!"
                    )
                }

    else:
        # Relational Schema for standard agents on-demand (strictly scoped to configured tableReferences)
        if skip_db_scan:
            agent["graphData"] = None
        else:
            table_nodes = []
            for t in tables:
                clean_name = t.split(".")[-1] if "." in t else t
                table_nodes.append({
                    "id": clean_name,
                    "label": clean_name,
                    "fullName": t,
                    "icon": clean_name,
                    "type": "table",
                    "description": f"Connected database table: {clean_name} ({t}). Contains columns, metrics, and records for analytical queries."
                })

            rel_proj = None
            rel_ds = None
            if tables:
                p_parts = tables[0].split(".")
                if len(p_parts) == 3:
                    rel_proj, rel_ds, _ = p_parts
                elif len(p_parts) == 2:
                    rel_proj = get_project_id()
                    rel_ds, _ = p_parts

            agent["graphData"] = {
                "nodes": table_nodes,
                "edges": [],
                "nodeSuggestions": {
                    clean_name: get_table_specific_suggestions(clean_name, display_name)
                    for clean_name in [t.split(".")[-1] if "." in t else t for t in tables]
                },
                "projectId": rel_proj,
                "datasetId": rel_ds
            }
            if not welcome_subtitle:
                welcome_subtitle = f"Explore the connected tables schema for {display_name}. Hover and click table nodes to inspect columns and preview data!"

    agent["suggestions"] = suggestions
    agent["welcomeSubtitle"] = welcome_subtitle
    return agent
