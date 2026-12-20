import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, LoaderCircle, StopCircle } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { cancelExport, cancelExportPreview, createExport, createExportPreview, downloadExport, getExportPreviewStatus, getExportStatus } from '../api/client';
import { useExportPreviewStream } from '../api/use-export-preview-stream';
import type { StreamState } from '../api/sse';
import type { ExportStatusResponse } from '../api/types';
import { useAuth } from '../auth';
import { ErrorState, LoadingState } from '../components/feedback/States';
import { canDownloadExport, isExportTerminal } from '../lib/export-status';
import { createPollRunner, type PollRunner } from '../lib/poll-runner';

const POLL_INTERVAL_MS = 3000;
const MAX_POLL_FAILURES = 3;

export function ExportsPage() {
  const { crawlId = '' } = useParams();
  const { token, signOutExpired } = useAuth();
  const [job, setJob] = useState<ExportStatusResponse | null>(null);
  const [preview, setPreview] = useState<ExportStatusResponse | null>(null);
  const [includeAssets, setIncludeAssets] = useState(false);
  const [error, setError] = useState('');
  const [previewEvents, setPreviewEvents] = useState<unknown[]>([]);
  const [streamState, setStreamState] = useState<StreamState>('disconnected');
  // First successful poll after a job is created (the initial load).
  const [jobLoaded, setJobLoaded] = useState(false);
  const [previewLoaded, setPreviewLoaded] = useState(false);
  // True once a poller has given up after repeated failures: polling stops
  // and the error state offers a Retry that reloads.
  const [jobPollFailed, setJobPollFailed] = useState(false);
  const [previewPollFailed, setPreviewPollFailed] = useState(false);

  const loadJob = useCallback(async () => {
    if (!token || !job?.job_id) return;
    const status = await getExportStatus(token, crawlId, job.job_id, signOutExpired);
    setJob(status);
    setJobLoaded(true);
  }, [crawlId, job?.job_id, signOutExpired, token]);
  const loadPreview = useCallback(async () => {
    if (!token || !preview?.job_id) return;
    const status = await getExportPreviewStatus(token, crawlId, preview.job_id, signOutExpired);
    setPreview(status);
    setPreviewLoaded(true);
  }, [crawlId, preview?.job_id, signOutExpired, token]);

  // Poll runners survive re-renders via refs; their load closures read the
  // latest loader through refs so a stale job id is never polled.
  const loadJobRef = useRef(loadJob);
  loadJobRef.current = loadJob;
  const loadPreviewRef = useRef(loadPreview);
  loadPreviewRef.current = loadPreview;
  const jobPollerRef = useRef<PollRunner | null>(null);
  const previewPollerRef = useRef<PollRunner | null>(null);
  if (!jobPollerRef.current) {
    jobPollerRef.current = createPollRunner(() => loadJobRef.current(), {
      maxConsecutiveFailures: MAX_POLL_FAILURES,
      onGiveUp: () => {
        setJobPollFailed(true);
        setError('Export status polling failed repeatedly. The job may still be running — retry to check again.');
      },
    });
  }
  if (!previewPollerRef.current) {
    previewPollerRef.current = createPollRunner(() => loadPreviewRef.current(), {
      maxConsecutiveFailures: MAX_POLL_FAILURES,
      onGiveUp: () => {
        setPreviewPollFailed(true);
        setError('Export preview polling failed repeatedly. The preview may still be running — retry to check again.');
      },
    });
  }

  useEffect(() => {
    if (!job || isExportTerminal(job.status) || jobPollFailed) return undefined;
    const timer = window.setInterval(() => { void jobPollerRef.current?.tick(); }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [job, jobPollFailed]);
  useEffect(() => {
    if (!token || !preview?.job_id || isExportTerminal(preview.status) || previewPollFailed) return undefined;
    const timer = window.setInterval(() => { void previewPollerRef.current?.tick(); }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [preview, previewPollFailed, token]);

  useExportPreviewStream({ token, crawlId, previewId: preview?.job_id ?? null, onEvent: (event) => setPreviewEvents((items) => [...items, event.data]), onStateChange: setStreamState, onUnauthorized: signOutExpired, onError: setError });

  function retryPolling() {
    setError('');
    setJobPollFailed(false);
    setPreviewPollFailed(false);
    jobPollerRef.current?.reset();
    previewPollerRef.current?.reset();
    // A failed reload must surface as an error state, not an unhandled rejection.
    void loadJob().catch((value: unknown) => setError(value instanceof Error ? value.message : 'Unable to load export status.'));
    void loadPreview().catch((value: unknown) => setError(value instanceof Error ? value.message : 'Unable to load export preview status.'));
  }
  async function startExport() {
    if (!token) return;
    setError('');
    setJobPollFailed(false);
    jobPollerRef.current?.reset();
    try {
      const created = await createExport(token, crawlId, { format: 'markdown', include_assets: includeAssets, include_metadata: true, include_manifest: true }, signOutExpired);
      setJobLoaded(false);
      setJob(created);
    }
    catch (value) { setError(value instanceof Error ? value.message : 'Unable to start export.'); }
  }
  async function startPreview() {
    if (!token) return;
    setError('');
    setPreviewPollFailed(false);
    previewPollerRef.current?.reset();
    try {
      const created = await createExportPreview(token, crawlId, { format: 'markdown', include_assets: includeAssets }, signOutExpired);
      setPreviewLoaded(false);
      setPreview(created);
      setPreviewEvents([]);
    }
    catch (value) { setError(value instanceof Error ? value.message : 'Unable to start export preview.'); }
  }
  async function cancel(kind: 'export' | 'preview') {
    if (!token) return;
    try { if (kind === 'export' && job) setJob(await cancelExport(token, crawlId, job.job_id, signOutExpired)); if (kind === 'preview' && preview) setPreview(await cancelExportPreview(token, crawlId, preview.job_id, signOutExpired)); }
    catch (value) { setError(value instanceof Error ? value.message : 'Unable to cancel job.'); }
  }
  async function download() {
    if (!token || !job || !canDownloadExport(job.status)) return;
    try { const result = await downloadExport(token, crawlId, job.job_id, signOutExpired); const anchor = document.createElement('a'); anchor.href = URL.createObjectURL(result.blob); anchor.download = `${crawlId}-export.zip`; anchor.click(); URL.revokeObjectURL(anchor.href); }
    catch (value) { setError(value instanceof Error ? value.message : 'Unable to download export.'); }
  }
  return <div className="space-stack"><div className="page-heading"><div><div className="eyebrow">Content exports</div><h1>Exports</h1><p>Server-managed archive jobs are separate from legacy report exports.</p></div></div>{error && <ErrorState message={error} onRetry={retryPolling} />}<section className="panel export-options"><label className="checkbox-filter"><input type="checkbox" checked={includeAssets} onChange={(event) => setIncludeAssets(event.target.checked)} />Include assets</label><div className="action-row"><button className="button button-primary" onClick={() => void startExport()} disabled={Boolean(job && !isExportTerminal(job.status))}><LoaderCircle size={15} />Create archive</button><button className="button button-quiet" onClick={() => void startPreview()} disabled={Boolean(preview && !isExportTerminal(preview.status))}>Preview export</button></div></section>{job && (jobLoaded ? <JobCard title="Archive job" job={job} onCancel={() => void cancel('export')} onDownload={() => void download()} /> : <LoadingState />)} {preview && (previewLoaded ? <JobCard title={`Preview job · ${streamState}`} job={preview} onCancel={() => void cancel('preview')} /> : <LoadingState />)} {previewEvents.length > 0 && <section className="panel result-panel"><div className="panel-header"><div><h2>Preview decisions</h2><p>Live event payloads from the authenticated preview stream.</p></div></div><pre className="json-output">{JSON.stringify(previewEvents, null, 2)}</pre></section>}</div>;
}

function JobCard({ title, job, onCancel, onDownload }: { title: string; job: ExportStatusResponse; onCancel: () => void; onDownload?: () => void }) {
  return <section className="panel job-card"><div><div className="eyebrow">{title}</div><h2>{job.status}</h2><p className="mono-text">{job.job_id}</p>{job.error_message && <div className="error-box">{job.error_message}</div>}</div><div className="action-row">{onDownload && <button className="button button-primary" disabled={!canDownloadExport(job.status)} onClick={onDownload}><Download size={15} />Download</button>} {!isExportTerminal(job.status) && <button className="button button-danger" onClick={onCancel}><StopCircle size={15} />Cancel</button>}</div></section>;
}
