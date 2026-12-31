export type CrawlStatus =
  | 'queued'
  | 'running'
  | 'paused'
  | 'draining'
  | 'consolidating'
  | 'finished'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | string;

export type CrawlListItem = {
  id: string;
  target_url: string;
  target_domain?: string | null;
  status: CrawlStatus;
  started_at?: string | null;
  finished_at?: string | null;
  progress?: number | null;
  pages_discovered?: number;
  pages_total?: number;
  max_pages?: number;
  pages_processed?: number;
  pages_failed?: number;
  findings_count?: number;
  /** False while discovery is still running — pages_discovered is then a
   * running count, not a total. True once the total is final. Absent on
   * list items from older payloads; treat as unknown, not as complete. */
  discovery_complete?: boolean;
  /** Seconds from started_at to finished_at (terminal) or now (live). */
  elapsed_seconds?: number;
  /** URLs found but not processed (N5). Absent on payloads from before the
   * exclusion accounting; treat as unknown, not as zero. */
  pages_excluded?: number;
  /** Per-reason counts for excluded URLs, e.g. { MAX_DEPTH_REACHED: 45 }. */
  excluded_by_reason?: Record<string, number>;
  /** URLs still waiting to be processed. Queued always means still waiting;
   * excluded URLs live in their own bucket. */
  pages_queued?: number;
};

export type CrawlResponse = CrawlListItem & {
  pages_discovered?: number;
};

export type CrawlStatusResponse = {
  crawl_id: string;
  status: CrawlStatus;
  pages_discovered?: number;
  pages_processed?: number;
  pages_failed?: number;
  findings_count?: number;
  progress: number;
  next_recommended_action: 'wait' | 'retrieve' | 'none' | string;
  /** False while discovery is still running — pages_discovered is then a
   * running count, NOT a total. True once the total is final (terminal
   * status or the workers-drained flag). */
  discovery_complete: boolean;
  /** Seconds from started_at to finished_at (terminal) or now (live). */
  elapsed_seconds: number;
  /** URLs found but not processed (N5). */
  pages_excluded?: number;
  /** Per-reason counts for excluded URLs, e.g. { MAX_DEPTH_REACHED: 45 }. */
  excluded_by_reason?: Record<string, number>;
  /** URLs still waiting to be processed. Queued always means still waiting;
   * excluded URLs live in their own bucket. */
  pages_queued?: number;
};

export type CrawlListResponse = {
  total: number;
  limit: number;
  offset: number;
  crawls: CrawlListItem[];
};

export type CrawlCreateConfig = {
  max_pages?: number;
  max_depth?: number;
  worker_count?: number;
  categories?: string[] | null;
  include_patterns?: string[];
  exclude_patterns?: string[];
  exclude_resource_types?: string[];
};

export type CrawlCreateRequest = {
  url: string;
  crawl_id?: string;
  config?: CrawlCreateConfig;
};

export type CrawlCreateResponse = {
  crawl_id: string;
  status: CrawlStatus;
  message: string;
  is_duplicate?: boolean;
  existing_crawl_id?: string | null;
};

export type LoginResponse = {
  access_token: string;
};

/**
 * Payload fields the SSE handlers actually read. The backend emits these on
 * crawl.progress / crawl.stats_updated / crawl.status_changed / page.available
 * / finding.available frames (see the crawl event stream). `payload` is kept
 * for forward compatibility with event types that carry an opaque object.
 */
export type ApiEventData = {
  crawl_id?: string | null;
  latest_url?: string | null;
  progress?: number;
  pages_discovered?: number;
  pages_processed?: number;
  pages_failed?: number;
  findings_count?: number;
  status?: string;
  /** False while discovery is still running (crawl.progress frames);
   * true on crawl.status_changed / crawl.completed frames, once the
   * discovered total is final. */
  discovery_complete?: boolean;
  elapsed_seconds?: number;
  finding_id?: string | null;
  page_id?: number;
  url?: string | null;
  payload?: Record<string, unknown>;
};

export type ApiEvent = {
  id?: string;
  event: string;
  data: ApiEventData;
};

export type PaginatedResponse<T> = {
    total: number;
    page: number;
    per_page: number;
    total_pages: number;
    [key: string]: T[] | number;
};

export type CrawlPage = {
    id: number;
    url?: string;
    status_code?: number;
    /** Canonical field (backend adds it in Phase 2). */
    findings_count?: number;
    /** Field the backend returns today: per-severity counts, `total` included. */
    finding_counts?: Record<string, number>;
    title?: string;
};

export type Finding = {
    id: string;
    category?: string;
    severity?: string;
    canvas_zone?: string;
    status?: string;
    title?: string;
    description?: string;
    /** Backend field name for the finding text (AuditFindingResponse.explanation). */
    explanation?: string;
    rule_id?: string;
    evidence?: string;
    remediation?: string | null;
    /** Canonical field (backend adds it in Phase 2). */
    page_url?: string;
    /** Field the backend returns today on AuditFindingResponse. */
    url?: string;
};

export type Telemetry = {
  crawl_id: string;
  total_dropped: number;
  dropped_reasons: Array<Record<string, unknown>>;
  recent_events?: Array<Record<string, unknown>>;
  /** Legacy aliases kept as fallbacks; the backend returns the canonical keys above. */
  total_dropped_links?: number;
  reason_counts?: Array<Record<string, unknown>> | Record<string, number>;
  reasons?: Array<Record<string, unknown>> | Record<string, number>;
  events?: Array<Record<string, unknown>>;
};
export type DlqResponse = {
  crawl_id: string;
  total_failed_tasks: number;
  items: Array<Record<string, unknown>>;
  /** Legacy aliases kept as fallbacks. */
  count?: number;
  total?: number;
};
export type GraphResponse = {
  crawl_id: string;
  nodes: Array<Record<string, unknown>>;
  edges: Array<Record<string, unknown>>;
};

/** Structured reason for an ask or retrieve result, from the backend
 * reason_codes module. Present when a leg failed or degraded, or when
 * the question is not covered. Absent on a clean answered result. */
export type ReasonCode = {
  code: string;
  detail: string;
};

export type AskEvidence = {
  rank: number;
  chunk_id: number;
  page_id: number;
  url?: string | null;
  title?: string | null;
  heading_path?: string[];
  snippet?: string | null;
  rerank_score?: number | null;
  bm25_score?: number | null;
};

export type AskHop = {
  answer?: string | null;
  answered: boolean;
  enriched: boolean;
  enriched_query?: string | null;
  evidence: AskEvidence[];
  graph_people?: Array<Record<string, unknown>>;
  hop: number;
  named_entities?: string[];
  route?: string | null;
  sub_question: string;
  verdict: string;
  reason?: ReasonCode | null;
};

export type AskResponse = {
  answer?: string | null;
  answered: boolean;
  crawl_id: string;
  embeddings_available: boolean;
  enriched: boolean;
  evidence: AskEvidence[];
  hops?: AskHop[] | null;
  llm_status?: Record<string, unknown> | null;
  multi_hop: boolean;
  named_entities?: string[];
  question: string;
  reranked: boolean;
  retrieval_mode: string;
  route: string;
  trace_id?: string | null;
  verdict: string;
  reason?: ReasonCode | null;
};

export type RetrieveResult = {
  chunk_id: number;
  page_id: number;
  url?: string | null;
  title?: string | null;
  heading_path?: string[];
  breadcrumb?: string | null;
  snippet?: string | null;
  start_offset?: number | null;
  end_offset?: number | null;
  bm25_rank?: number | null;
  vector_rank?: number | null;
  rrf_score?: number | null;
  rerank_score?: number | null;
};

export type RetrieveResponse = {
  query: string;
  crawl_id: string;
  retrieval_mode: string;
  embeddings_available: boolean;
  reranked: boolean;
  total_candidates: number;
  results: RetrieveResult[];
  reason?: ReasonCode | null;
};

export type EntityNode = {
  id: number;
  name: string;
  label: string;
  source: string;
  mention_count: number;
};

export type EntityEdge = {
  source: string;
  source_label: string;
  target: string;
  target_label: string;
  relation: string;
  role: string;
  weight: number;
  chunk_id?: number | null;
  page_id?: number | null;
};

export type EntityGraphResponse = {
  crawl_id: string;
  total_nodes: number;
  total_edges: number;
  nodes: EntityNode[];
  edges: EntityEdge[];
};

export type EntityListResponse = {
  crawl_id: string;
  total_entities: number;
  entities: EntityNode[];
};

export type PageLinkItem = {
  url: string;
  link_text?: string | null;
  is_internal?: boolean;
  page_id?: number;
};

export type PageLinksResponse = {
  page_id: number;
  counts: { incoming: number; outgoing: number };
  incoming: PageLinkItem[];
  outgoing: PageLinkItem[];
};

export type PageMetadataResponse = {
  page_id: number;
  url: string;
  canonical_url?: string;
  status_code?: number;
  fetched_at?: string | null;
  extraction_methods?: string[];
  available_formats?: { markdown?: boolean; html?: boolean; text?: boolean };
  markdown_byte_size?: number;
  screenshot_available?: boolean;
  metadata?: Record<string, unknown>;
};

export type PageDetail = {
  id: number;
  crawl_id?: string;
  url: string;
  canonical_url?: string;
  path?: string;
  status_code?: number;
  extraction_methods?: string[];
  markdown_file_id?: string | null;
  markdown_byte_size?: number;
  markdown_token_count?: number;
  summary?: string | null;
  screenshot_file_id?: string | null;
  fetched_at?: string | null;
  contacts?: Array<{ kind: string; value: string }>;
  metadata?: Record<string, unknown>;
};

export type PageDetailResponse = {
  page: PageDetail;
  findings: Finding[];
};

export type JsonObject = Record<string, unknown>;
export type PageContentResponse = unknown;
export type ExportFormat = 'markdown' | 'html' | 'text';
export type ExportRequest = {
  scope?: string | null;
  format?: ExportFormat;
  include_patterns?: string[];
  exclude_patterns?: string[];
  exclude_resource_types?: Array<'image' | 'document' | 'stylesheet' | 'script' | 'font' | 'media'>;
  include_assets?: boolean;
  include_metadata?: boolean;
  include_manifest?: boolean;
};
export type JobResponse = {
  job_id: string;
  crawl_id: string;
  status: string;
};
export type ExportStatusResponse = JobResponse & {
  error_code?: string | null;
  error_message?: string | null;
};
export type PreviewStatusResponse = ExportStatusResponse;
