import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { AlertTriangle, CheckCircle2, Download, FileText, Loader2, RotateCcw, Search, ShieldCheck, Upload, XCircle } from 'lucide-react'
import { useApp } from '../store/AppContext'
import { RecoverEvidenceModal } from '../components/EvidenceModals'
import { Button, Card, DataTable, EmptyState, Field, HashDisplay, Input, Loading, MetaCard, Modal, ModalActions, Mono, PageHeader, SectionTitle, StatusBadge, Tabs, Textarea } from '../components/ui'
import { triggerDownload } from '../lib/files'
import { api } from '../services/api'
import { cn, fmtDT, fmtSize } from '../lib/utils'
import type { Verification } from '../lib/types'

type Method = Verification['method']

function formatVerificationError(err: any): string {
  const detail = typeof err?.detail === 'string' ? err.detail : typeof err?.message === 'string' ? err.message : ''
  if (detail.includes('FILE_NOT_FOUND')) {
    return 'Evidence file is missing from private storage (FILE_NOT_FOUND). No verification record was created.'
  }
  if (detail.includes('STORAGE_ERROR')) {
    return 'Unable to retrieve the evidence file from private storage (STORAGE_ERROR). Please try again or contact an administrator.'
  }
  return detail || 'Verification could not be completed. No verification was recorded.'
}

const toSentenceCase = (v: string) =>
  v.replace(/(^\s*|[.!?]\s+)([a-z])/g, (_, prefix, ch) => prefix + ch.toUpperCase())

function buildExaminationFilename(filename: string): string {
  const clean = filename.replace(/[^\w.-]/g, '_') || 'evidence.bin'
  const dot = clean.lastIndexOf('.')
  if (dot > 0) {
    return `${clean.slice(0, dot)}_FORENSIC_EXAMINATION${clean.slice(dot)}`
  }
  return `${clean}_FORENSIC_EXAMINATION`
}

export default function Verify() {
  const { cases, visibleEvidence, verifications, verifyEvidence, refreshEvidenceVerifications, refreshAudit, isAdmin, userName, toast } = useApp()
  const [params] = useSearchParams()
  const [tab, setTab] = useState<'stored' | 'uploaded'>('stored')
  const [evId, setEvId] = useState(params.get('evidence') ?? '')
  const [evSearch, setEvSearch] = useState('')
  const [evOpen, setEvOpen] = useState(false)
  const evBoxRef = useRef<HTMLDivElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Verification | null>(null)
  const [error, setError] = useState('')
  const [examOpen, setExamOpen] = useState(false)
  const [examReason, setExamReason] = useState('')
  const [examBusy, setExamBusy] = useState(false)
  const [examError, setExamError] = useState('')
  const [recoverOpen, setRecoverOpen] = useState(false)
  const ref = useRef<HTMLInputElement>(null)

  const ev = visibleEvidence.find((e) => e.id === evId)
  const filteredEvidence = useMemo(() => {
    const q = evSearch.trim().toLowerCase()
    if (!q) return visibleEvidence
    return visibleEvidence.filter((e) =>
      `${e.evidenceNumber || ''} ${e.id} ${e.filename}`.toLowerCase().includes(q),
    )
  }, [visibleEvidence, evSearch])

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (evBoxRef.current && !evBoxRef.current.contains(event.target as Node)) {
        setEvOpen(false)
      }
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [])
  const linkedCase = ev ? cases.find((c) => c.id === ev.caseId) : undefined
  const caseLabel = linkedCase
    ? linkedCase.caseNumber
      ? `${linkedCase.caseNumber} — ${linkedCase.title}`
      : linkedCase.title
    : ev?.caseId ?? ''

  const history = verifications.filter((v) => v.evidenceId === evId).sort((a, b) => b.at.localeCompare(a.at))
  const stored = tab === 'stored'
  const canRun = stored ? !!ev && !busy : !!ev && !!file && !busy

  useEffect(() => {
    if (!ev?.id) return
    void refreshEvidenceVerifications(ev.id)
  }, [ev?.id, refreshEvidenceVerifications])

  const reset = () => { setResult(null); setError('') }

  const openExamModal = () => {
    setExamReason('')
    setExamError('')
    setExamOpen(true)
  }

  const handleExamDownload = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!ev) return
    const trimmed = examReason.trim()
    if (!trimmed) {
      setExamError('Reason for examination is required.')
      return
    }
    setExamBusy(true)
    setExamError('')
    try {
      const blob = await api.evidence.examineDownload(ev.id, trimmed)
      const url = URL.createObjectURL(blob)
      triggerDownload(url, buildExaminationFilename(ev.filename))
      setTimeout(() => URL.revokeObjectURL(url), 2000)
      toast('Altered evidence downloaded for forensic examination')
      setExamOpen(false)
      setExamReason('')
      void refreshAudit()
    } catch (err: any) {
      const detail = typeof err?.detail === 'string' ? err.detail : err?.message
      setExamError(detail || 'Failed to download altered evidence for forensic examination.')
    } finally {
      setExamBusy(false)
    }
  }

  const run = async () => {
    if (!ev) return
    if (!stored && !file) return
    setBusy(true)
    reset()
    try {
      const method: Method = stored ? 'Stored File' : 'Uploaded File'
      const v = await verifyEvidence(ev.id, method, stored ? undefined : file ?? undefined)
      setResult(v)
    } catch (err: any) {
      setError(formatVerificationError(err))
      toast('Verification could not be completed', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader title="Verify Evidence" description="Confirm that evidence still matches its registered SHA-256 hash." />
      <Tabs value={tab} onChange={(t) => { setTab(t as 'stored' | 'uploaded'); reset() }} tabs={[{ id: 'stored', label: 'Verify Stored File' }, { id: 'uploaded', label: 'Verify Uploaded File' }]} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5 sm:p-6 space-y-5">
          <div ref={evBoxRef} className="relative">
            <Field label="Evidence">
              <div className="relative">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-mute pointer-events-none" />
                <Input
                  value={evOpen ? evSearch : ev ? `${ev.evidenceNumber || ev.id} — ${ev.filename}` : ''}
                  onFocus={() => {
                    setEvSearch('')
                    setEvOpen(true)
                  }}
                  onChange={(e) => {
                    setEvSearch(e.target.value)
                    setEvOpen(true)
                  }}
                  placeholder="Search by evidence ID or filename…"
                  className="pl-9"
                  aria-label="Search evidence"
                />
              </div>
            </Field>
            {evOpen && (
              <div className="absolute z-20 mt-1 w-full rounded-lg border border-line bg-panel shadow-xl max-h-56 overflow-y-auto">
                {filteredEvidence.length === 0 ? (
                  <div className="px-3 py-2.5 text-xs text-mute">No matching evidence found.</div>
                ) : (
                  filteredEvidence.map((e) => (
                    <button
                      key={e.id}
                      type="button"
                      onClick={() => {
                        setEvId(e.id)
                        setEvSearch('')
                        setEvOpen(false)
                        reset()
                      }}
                      className={cn(
                        'w-full text-left px-3 py-2 text-xs transition-colors flex items-center justify-between gap-2 hover:bg-surface',
                        e.id === evId ? 'bg-gold/10 text-gold' : 'text-ink',
                      )}
                    >
                      <span className="truncate font-medium">
                        <span className="font-mono">{e.evidenceNumber || e.id}</span> — {e.filename}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
          {ev ? (
            <>
              <MetaCard items={[
                { label: 'Evidence ID', value: ev.evidenceNumber || ev.id, mono: true },
                { label: 'Filename', value: ev.filename, mono: true },
                {
                  label: 'Case',
                  value: (
                    <Link to={`/cases/${ev.caseId}`} className="text-gold hover:underline">
                      {caseLabel}
                    </Link>
                  ),
                },
                { label: 'File Type', value: ev.type },
              ]} />
              <HashDisplay label="Registered SHA-256" hash={ev.hash} />
            </>
          ) : (
            <p className="text-sm text-mute">Select an evidence item to see its registered hash.</p>
          )}
        </Card>

        <Card className="p-5 sm:p-6 space-y-5">
          {stored ? (
            <div>
              <div className="text-xs font-medium text-mute mb-1.5">Stored Evidence File</div>
              <div className="rounded-lg border border-line bg-surface px-4 py-4 text-sm">
                {!ev ? (
                  <span className="text-mute">Select evidence to check stored-file verification readiness.</span>
                ) : (
                  <div className="space-y-1">
                    <div>
                      <span className="font-mono text-[13px]">{ev.filename}</span>{' '}
                      <span className="text-mute">· {fmtSize(ev.size)}</span>
                    </div>
                    <p className="text-xs text-mute">
                      Stored in private evidence storage. Running verification retrieves and hashes the actual stored bytes on the server.
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <Field label="Comparison File">
              <input ref={ref} type="file" hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); reset() }} />
              <button type="button" onClick={() => ref.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); setFile(e.dataTransfer.files?.[0] ?? null); reset() }}
                className="w-full rounded-lg border border-dashed border-line bg-surface hover:border-gold/60 px-4 py-8 text-center transition-colors">
                <Upload size={22} className="mx-auto text-gold mb-2" />
                {file ? <span className="block text-sm"><span className="font-mono text-[13px]">{file.name}</span> <span className="text-mute">· {fmtSize(file.size)}</span></span> : <span className="block text-sm text-mute">Drop a file here or click to choose</span>}
              </button>
            </Field>
          )}
          <Button variant="primary" className="w-full" onClick={run} disabled={!canRun}>
            {busy ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                Verifying…
              </>
            ) : (
              <>
                <ShieldCheck size={16} />
                Verify Integrity
              </>
            )}
          </Button>
        </Card>
      </div>

      {busy && <Card className="mt-4"><Loading label={stored ? 'Retrieving stored file & calculating SHA-256…' : 'Calculating SHA-256…'} /></Card>}
      {error && <Card className="mt-4 p-4 border-bad/40 text-sm text-bad">{error}</Card>}
      {result && (
        <Card className={cn('mt-4 p-5 sm:p-6 border-2', result.result === 'Match' ? 'border-ok/50' : 'border-bad/50')}>
          <div className="flex items-start gap-3.5 mb-4">
            <span className={cn('h-10 w-10 rounded-xl grid place-items-center shrink-0', result.result === 'Match' ? 'bg-ok/10 text-ok' : 'bg-bad/10 text-bad')}>
              {result.result === 'Match' ? <CheckCircle2 size={20} /> : <XCircle size={20} />}
            </span>
            <div>
              <h2 className={cn('text-lg font-semibold leading-snug', result.result === 'Match' ? 'text-ok' : 'text-bad')}>{result.result === 'Match' ? 'Integrity Verified' : 'Integrity Mismatch Detected'}</h2>
              <p className="text-sm text-mute mt-0.5">{result.result === 'Match' ? 'The file matches the registered SHA-256 hash.' : 'The file does not match the registered SHA-256 hash.'}</p>
            </div>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <HashDisplay label="Registered SHA-256" hash={result.registeredHash} />
            <HashDisplay label="Calculated SHA-256" hash={result.comparisonHash} tone={result.result === 'Match' ? 'ok' : 'bad'} />
          </div>
          {result.result === 'Mismatch' && (
            <div className="mt-5 pt-4 border-t border-bad/30 space-y-3">
              <div className="flex items-start gap-2.5 text-sm text-bad">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                <p>
                  {isAdmin
                    ? 'The stored evidence no longer matches its registered SHA-256 hash. Review the verification history, audit logs, and custody records to investigate the discrepancy. Document your findings in the case notes and review available storage-level logs.'
                    : 'The stored evidence no longer matches its registered SHA-256 hash. Report the discrepancy to the Administrator and document the finding in the case notes. Do not treat the modified file as verified original evidence.'}
                </p>
              </div>
              {ev && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {isAdmin && (
                    <Button size="sm" variant="primary" onClick={openExamModal}>
                      <Download size={14} />
                      Download for Forensic Examination
                    </Button>
                  )}
                  {isAdmin && (
                    <Button size="sm" onClick={() => setRecoverOpen(true)}>
                      <RotateCcw size={14} />
                      Recover Original Evidence
                    </Button>
                  )}
                  <Link to={`/evidence/${ev.id}`}>
                    <Button size="sm">
                      <FileText size={14} />
                      View Evidence Details
                    </Button>
                  </Link>
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      <div className="mt-6">
        <SectionTitle>Verification History</SectionTitle>
        {ev ? (
          <DataTable rows={history} rowKey={(v) => v.id} pageSize={5} columns={[
            { key: 'at', header: 'Timestamp', cell: (v) => <Mono>{fmtDT(v.at)}</Mono> },
            { key: 'u', header: 'Verified By', cell: (v) => userName(v.userId) },
            { key: 'm', header: 'Method', hide: 'md', cell: (v) => v.method },
            { key: 'f', header: 'File', hide: 'lg', cell: (v) => <span className="font-mono text-[13px]">{v.filename || ev.filename}</span> },
            { key: 'h', header: 'Calculated Hash', hide: 'xl', cell: (v) => <span className="font-mono text-xs text-mute">{v.comparisonHash.slice(0, 16)}…</span> },
            { key: 'r', header: 'Result', cell: (v) => <StatusBadge status={v.result} /> },
          ]} empty={<EmptyState title="No verifications yet" description="Results for this item will appear here." />} />
        ) : (
          <Card><EmptyState title="No evidence selected" description="Choose an evidence item to view its verification history." /></Card>
        )}
      </div>
      <Modal
        open={examOpen}
        onClose={() => { if (!examBusy) setExamOpen(false) }}
        title="Download Altered Evidence"
        description="This file does not match its registered SHA-256 hash. Downloading it is permitted for forensic examination only. The file must not be treated as verified original evidence."
      >
        <form onSubmit={handleExamDownload} className="space-y-4">
          <Field label="Reason for Examination" error={examError}>
            <Textarea
              value={examReason}
              maxLength={500}
              disabled={examBusy}
              onChange={(e) => setExamReason(toSentenceCase(e.target.value))}
              placeholder="Describe why this altered file is being retrieved for forensic examination…"
            />
          </Field>
          <ModalActions>
            <Button type="button" onClick={() => setExamOpen(false)} disabled={examBusy}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={examBusy}>
              {examBusy ? 'Downloading…' : 'Confirm Download'}
            </Button>
          </ModalActions>
        </form>
      </Modal>

      {ev && (
        <RecoverEvidenceModal
          open={recoverOpen}
          onClose={() => setRecoverOpen(false)}
          evidence={ev}
          integrityStatus="Integrity Mismatch"
          onRecovered={() => {
            setResult(null)
            setError('')
          }}
        />
      )}
    </>
  )
}
