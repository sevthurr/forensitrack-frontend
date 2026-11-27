import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Search, Upload, X } from 'lucide-react'
import { useApp } from '../store/AppContext'
import { api, type CustodyRecipientItem } from '../services/api'
import type { Case, Evidence } from '../lib/types'
import { Button, Field, Input, Loading, Modal, ModalActions, Select, Textarea } from './ui'
import { cn, fmtSize, nowLocalInput } from '../lib/utils'
import { sha256Hex } from '../lib/sha256'

const toSentenceCase = (v: string) =>
  v.replace(/(^\s*|[.!?]\s+)([a-z])/g, (_, prefix, ch) => prefix + ch.toUpperCase())

function shortCaseId(c: Case): string {
  return c.caseNumber || `CASE-${c.id.slice(0, 6).toUpperCase()}`
}

export function RegisterEvidenceModal({ open, onClose, fixedCaseId }: { open: boolean; onClose: () => void; fixedCaseId?: string }) {
  return (
    <Modal open={open} onClose={onClose} title="Register Evidence" description="The SHA-256 hash is calculated from the selected file and recorded with the evidence." wide>
      <RegisterForm onClose={onClose} fixedCaseId={fixedCaseId} />
    </Modal>
  )
}

function RegisterForm({ onClose, fixedCaseId }: { onClose: () => void; fixedCaseId?: string }) {
  const { visibleCases, users, me, userName, registerEvidence, toast } = useApp()
  const [caseId, setCaseId] = useState(fixedCaseId ?? '')
  const [caseSearch, setCaseSearch] = useState('')
  const [caseOpen, setCaseOpen] = useState(false)
  const caseBoxRef = useRef<HTMLDivElement>(null)

  const [file, setFile] = useState<File | null>(null)
  const [description, setDescription] = useState('')
  const [source, setSource] = useState('')
  const [collectorId, setCollectorId] = useState(me!.id)
  const [collectorSearch, setCollectorSearch] = useState('')
  const [collectorOpen, setCollectorOpen] = useState(false)
  const collectorBoxRef = useRef<HTMLDivElement>(null)
  const [collectedAt, setCollectedAt] = useState(nowLocalInput())
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [hash, setHash] = useState('')
  const [hashing, setHashing] = useState(false)
  const [hashError, setHashError] = useState('')
  const ref = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!caseOpen && !collectorOpen) return
    const handleClickOutside = (e: MouseEvent) => {
      if (caseBoxRef.current && !caseBoxRef.current.contains(e.target as Node)) {
        setCaseOpen(false)
      }
      if (collectorBoxRef.current && !collectorBoxRef.current.contains(e.target as Node)) {
        setCollectorOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [caseOpen, collectorOpen])

  const activeCollectors = useMemo(
    () => users.filter((u) => u.status === 'Active'),
    [users],
  )
  const selectedCollector = activeCollectors.find((u) => u.id === collectorId)
  const filteredCollectors = useMemo(() => {
    const q = collectorSearch.trim().toLowerCase()
    if (!q) return activeCollectors
    return activeCollectors.filter((u) =>
      `${u.name} ${u.email ?? ''}`.toLowerCase().includes(q),
    )
  }, [activeCollectors, collectorSearch])

  const selectedCase = visibleCases.find((c) => c.id === caseId)

  const formatCaseOption = (c: Case) => {
    const inv = c.investigatorId ? userName(c.investigatorId) : 'Unassigned'
    return `${shortCaseId(c)} - ${c.title} - ${inv}`
  }

  const filteredCases = useMemo(() => {
    const q = caseSearch.trim().toLowerCase()
    if (!q) return visibleCases
    return visibleCases.filter((c) => {
      const inv = c.investigatorId ? userName(c.investigatorId) : 'Unassigned'
      const haystack = `${shortCaseId(c)} ${c.id} ${c.title} ${inv}`.toLowerCase()
      return haystack.includes(q)
    })
  }, [visibleCases, caseSearch, userName])

  const pick = async (f: File | null) => {
    setFile(f)
    setHash('')
    setHashError('')
    if (!f) return
    setHashing(true)
    try {
      const h = await sha256Hex(f)
      setHash(h)
    } catch {
      setHashError('The SHA-256 hash could not be calculated for this file. Registration is not possible.')
    } finally {
      setHashing(false)
    }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    const er: Record<string, string> = {}
    if (!caseId) er.caseId = 'Select a case'
    if (!file) er.file = 'Choose a file'
    else if (hashing) er.file = 'Hash calculation is still in progress'
    else if (!hash) er.file = hashError || 'The SHA-256 hash is required'
    if (!description.trim()) er.description = 'Description is required'
    if (!source.trim()) er.source = 'Source is required'
    if (!collectorId) er.collectorId = 'Collector is required'
    if (!collectedAt) er.collectedAt = 'Collection time is required'
    setErrors(er)
    if (Object.keys(er).length) return
    setBusy(true)
    try {
      const isoCollectedAt = new Date(collectedAt).toISOString()
      const ev = await registerEvidence({ caseId, file: file!, hash, description: description.trim(), source: source.trim(), collectorId, collectedAt: isoCollectedAt })
      toast(`${ev.evidenceNumber || ev.id} registered`)
      onClose()
    } catch (err: any) {
      setErrors({ file: err?.detail || err?.message || 'Failed to register evidence' })
    } finally {
      setBusy(false)
    }
  }

  if (busy) return <Loading label="Registering evidence…" />

  return (
    <form onSubmit={submit} className="space-y-4">
      <div ref={caseBoxRef} className="relative">
        <span className="block text-xs font-medium text-mute mb-1.5">Associated Case</span>
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-mute pointer-events-none" />
          <Input
            value={caseOpen ? caseSearch : selectedCase ? formatCaseOption(selectedCase) : ''}
            onFocus={() => {
              if (fixedCaseId) return
              setCaseSearch('')
              setCaseOpen(true)
            }}
            onChange={(e) => {
              if (fixedCaseId) return
              setCaseSearch(e.target.value)
              if (!caseOpen) setCaseOpen(true)
            }}
            placeholder="Search by case ID, title, or assigned investigator…"
            className="pl-9 pr-14"
            maxLength={150}
            disabled={!!fixedCaseId}
          />
          {!fixedCaseId && (
            <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
              {caseId && (
                <button
                  type="button"
                  onClick={() => {
                    setCaseId('')
                    setCaseSearch('')
                  }}
                  aria-label="Clear selected case"
                  className="p-1 text-mute hover:text-ink rounded"
                >
                  <X size={14} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setCaseOpen((o) => !o)}
                aria-label="Toggle case list"
                className="p-1 text-mute hover:text-ink rounded"
              >
                <ChevronDown size={15} className={cn('transition-transform', caseOpen && 'rotate-180')} />
              </button>
            </div>
          )}
        </div>

        {caseOpen && !fixedCaseId && (
          <div className="absolute z-30 mt-1 w-full rounded-lg border border-line bg-panel shadow-2xl max-h-56 overflow-y-auto py-1">
            {filteredCases.length === 0 ? (
              <div className="px-3 py-3 text-xs text-mute text-center">No matching cases found</div>
            ) : (
              filteredCases.map((c) => {
                const isSelected = caseId === c.id
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setCaseId(c.id)
                      setCaseSearch('')
                      setCaseOpen(false)
                    }}
                    className={cn(
                      'w-full flex items-center justify-between gap-3 px-3 py-2 text-sm text-left hover:bg-surface transition-colors',
                      isSelected && 'text-gold bg-gold/5',
                    )}
                  >
                    <span className="truncate">{formatCaseOption(c)}</span>
                    {isSelected && <Check size={14} className="text-gold shrink-0" />}
                  </button>
                )
              })
            )}
          </div>
        )}
        {errors.caseId && <span className="block text-xs text-bad mt-1">{errors.caseId}</span>}
      </div>

      <Field label="Evidence File" error={errors.file}>
        <input ref={ref} type="file" hidden onChange={(e) => pick(e.target.files?.[0] ?? null)} />
        <button type="button" onClick={() => ref.current?.click()} className="w-full rounded-lg border border-dashed border-line bg-surface hover:border-gold/60 px-4 py-5 text-center transition-colors">
          <Upload size={20} className="mx-auto text-gold mb-1.5" />
          {file ? (
            <span className="block text-sm"><span className="font-mono text-[13px]">{file.name}</span> <span className="text-mute">· {fmtSize(file.size)}</span></span>
          ) : (
            <span className="block text-sm text-mute">Click to choose a file</span>
          )}
        </button>
        {hashing && <span className="block text-xs text-mute mt-1.5">Calculating SHA-256…</span>}
        {hashError && <span className="block text-xs text-bad mt-1.5">{hashError}</span>}
      </Field>
      <Field label="SHA-256 Hash">
        <Input
          readOnly
          disabled
          tabIndex={-1}
          value={hash}
          maxLength={64}
          placeholder="Calculated automatically when a file is selected"
          className="font-mono text-xs cursor-default"
        />
      </Field>
      <Field label="Evidence Description" error={errors.description}>
        <Textarea
          value={description}
          maxLength={2000}
          onChange={(e) => setDescription(toSentenceCase(e.target.value))}
          placeholder="What is this item and how was it obtained?"
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Source" error={errors.source}>
          <Input
            value={source}
            maxLength={250}
            onChange={(e) => setSource(toSentenceCase(e.target.value))}
            placeholder="e.g. Suspect laptop NW-0447"
          />
        </Field>
        <div ref={collectorBoxRef} className="relative">
          <Field label="Collector" error={errors.collectorId}>
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-mute pointer-events-none" />
              <Input
                value={collectorOpen ? collectorSearch : selectedCollector?.name || userName(collectorId)}
                onFocus={() => {
                  setCollectorSearch('')
                  setCollectorOpen(true)
                }}
                onChange={(e) => {
                  setCollectorSearch(e.target.value)
                  setCollectorOpen(true)
                }}
                placeholder="Search collector by name or email…"
                className="pl-9"
              />
            </div>
          </Field>
          {collectorOpen && (
            <div className="absolute z-20 mt-1 w-full rounded-lg border border-line bg-panel shadow-xl max-h-48 overflow-y-auto">
              {filteredCollectors.length === 0 ? (
                <div className="px-3 py-2.5 text-xs text-mute">No matching collectors found.</div>
              ) : (
                filteredCollectors.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => {
                      setCollectorId(u.id)
                      setCollectorSearch('')
                      setCollectorOpen(false)
                    }}
                    className={`w-full text-left px-3 py-2 text-xs transition-colors flex items-center justify-between gap-2 hover:bg-surface ${
                      u.id === collectorId ? 'bg-gold/10 text-gold' : 'text-ink'
                    }`}
                  >
                    <span className="truncate font-medium">{u.name}</span>
                    {u.email && <span className="text-[11px] text-mute truncate">{u.email}</span>}
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>
      <Field label="Collection Date and Time" error={errors.collectedAt}>
        <Input type="datetime-local" value={collectedAt} onChange={(e) => setCollectedAt(e.target.value)} />
      </Field>
      <p className="text-xs text-mute rounded-lg border border-line bg-surface px-3 py-2">
        By registering this evidence, you (<span className="text-ink font-medium">{me?.name}</span>) accept initial custody at intake.
      </p>
      <ModalActions>
        <Button type="button" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Registering…' : 'Register Evidence'}
        </Button>
      </ModalActions>
    </form>
  )
}

export function TransferModal({ open, onClose, evidence }: { open: boolean; onClose: () => void; evidence: Evidence }) {
  return (
    <Modal open={open} onClose={onClose} title="Transfer Custody" description="Completed transfers are immutable and recorded in the audit log.">
      <TransferForm evidence={evidence} onClose={onClose} />
    </Modal>
  )
}

function TransferForm({ evidence, onClose }: { evidence: Evidence; onClose: () => void }) {
  const { userName, transferCustody, toast } = useApp()
  const [recipients, setRecipients] = useState<CustodyRecipientItem[]>([])
  const [loadingRecipients, setLoadingRecipients] = useState(true)
  const [recipientsError, setRecipientsError] = useState('')
  const [toId, setToId] = useState('')
  const [reason, setReason] = useState('')
  const [remarks, setRemarks] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitError, setSubmitError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoadingRecipients(true)
    setRecipientsError('')
    api.custody
      .getEligibleRecipients(evidence.id)
      .then((list) => {
        if (!cancelled) setRecipients(list || [])
      })
      .catch((err: any) => {
        if (!cancelled) setRecipientsError(err?.detail || err?.message || 'Unable to load eligible recipients.')
      })
      .finally(() => {
        if (!cancelled) setLoadingRecipients(false)
      })
    return () => {
      cancelled = true
    }
  }, [evidence.id])

  const recipientName = (id: string) =>
    recipients.find((r) => r.id === id)?.full_name || userName(id)

  const currentCustodianDisplay = evidence.custodianName || userName(evidence.custodianId)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    const er: Record<string, string> = {}
    if (!toId) er.toId = 'Select a receiving custodian'
    if (reason.trim().length < 3) er.reason = 'Reason must be at least 3 characters'
    setErrors(er)
    setSubmitError('')
    if (Object.keys(er).length) return

    setBusy(true)
    try {
      await transferCustody(evidence.id, toId, reason.trim(), remarks.trim())
      toast(`Custody of ${evidence.evidenceNumber || evidence.id} transferred to ${recipientName(toId)}`)
      onClose()
    } catch (err: any) {
      setSubmitError(err?.detail || err?.message || 'Custody transfer failed. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Evidence ID"><Input readOnly value={evidence.evidenceNumber || evidence.id} className="font-mono" /></Field>
        <Field label="Current Custodian"><Input readOnly value={currentCustodianDisplay} /></Field>
      </div>
      <Field label="Receiving Custodian" error={errors.toId || recipientsError}>
        <Select value={toId} disabled={busy || loadingRecipients} onChange={(e) => setToId(e.target.value)}>
          <option value="">
            {loadingRecipients ? 'Loading eligible recipients…' : recipients.length === 0 ? 'No eligible recipients available' : 'Select recipient…'}
          </option>
          {recipients.map((r) => (
            <option key={r.id} value={r.id}>
              {r.full_name} ({r.role === 'administrator' ? 'Administrator' : 'Investigator'})
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Transfer Reason" error={errors.reason}>
        <Input
          value={reason}
          maxLength={250}
          disabled={busy}
          onChange={(e) => setReason(toSentenceCase(e.target.value))}
          placeholder="e.g. Specialist analysis required"
        />
      </Field>
      <Field label="Remarks">
        <Textarea
          value={remarks}
          maxLength={1000}
          disabled={busy}
          onChange={(e) => setRemarks(toSentenceCase(e.target.value))}
          placeholder="Optional handling notes"
        />
      </Field>
      {submitError && (
        <div className="rounded-lg border border-bad/40 bg-bad/10 px-3.5 py-2.5 text-xs text-bad">
          {submitError}
        </div>
      )}
      <ModalActions>
        <Button type="button" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={busy || loadingRecipients}>
          {busy ? 'Transferring…' : 'Confirm Transfer'}
        </Button>
      </ModalActions>
    </form>
  )
}

function formatRecoveryError(err: any): string {
  const detail = typeof err?.detail === 'string' ? err.detail : typeof err?.message === 'string' ? err.message : ''
  if (detail.includes('BACKUP_MISSING')) {
    return 'Protected backup is missing or has not been initialized for this evidence item.'
  }
  if (detail.includes('BACKUP_INTEGRITY_MISMATCH')) {
    return 'Protected backup failed SHA-256 verification against the registered hash. Recovery aborted.'
  }
  if (detail.includes('LOCAL_HASH_MISMATCH')) {
    return 'Selected local file does not match the immutable registered SHA-256 hash. Only an exact original may be used.'
  }
  if (detail.includes('PRESERVATION_FAILED')) {
    return 'Failed to preserve the altered evidence copy before recovery. Recovery aborted to prevent data loss.'
  }
  if (detail.includes('STORAGE_ERROR')) {
    return 'Storage service error while retrieving or storing recovery files. Please try again.'
  }
  return detail || 'Evidence recovery failed. No active reference was changed.'
}

export function RecoverEvidenceModal({
  open,
  onClose,
  evidence,
  integrityStatus = 'Integrity Mismatch / Review Required',
  onRecovered,
}: {
  open: boolean
  onClose: () => void
  evidence: Evidence
  integrityStatus?: string
  onRecovered?: () => void
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title="Recover Original Evidence"
      description="Restore the active evidence file using a SHA-256 verified source. Any altered primary file is preserved before recovery."
    >
      {open && (
        <RecoverForm
          evidence={evidence}
          integrityStatus={integrityStatus}
          onClose={onClose}
          onRecovered={onRecovered}
        />
      )}
    </Modal>
  )
}

function RecoverForm({
  evidence,
  integrityStatus,
  onClose,
  onRecovered,
}: {
  evidence: Evidence
  integrityStatus: string
  onClose: () => void
  onRecovered?: () => void
}) {
  const { recoverEvidence, toast } = useApp()
  const hasBackup = Boolean(evidence.hasArchive)
  const [method, setMethod] = useState<'protected_backup' | 'local_original'>(
    hasBackup ? 'protected_backup' : 'local_original',
  )
  const [reason, setReason] = useState('')
  const [localFile, setLocalFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = reason.trim()
    if (!trimmed) {
      setError('Recovery reason is required.')
      return
    }
    if (method === 'protected_backup' && !hasBackup) {
      setError('Protected backup is not available for this evidence item.')
      return
    }
    if (method === 'local_original' && !localFile) {
      setError('Select the locally preserved original file to verify and restore.')
      return
    }

    setBusy(true)
    setError('')
    try {
      await recoverEvidence(
        evidence.id,
        method,
        trimmed,
        method === 'local_original' ? localFile ?? undefined : undefined,
      )
      toast('Original evidence verified and recovered')
      onRecovered?.()
      onClose()
    } catch (err: any) {
      setError(formatRecoveryError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="rounded-lg border border-line bg-surface p-3.5 space-y-2 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-xs text-gold">{evidence.evidenceNumber || evidence.id}</span>
          <span className="text-xs text-mute">Status: <span className="text-ink">{integrityStatus}</span></span>
        </div>
        <div className="font-mono text-xs text-ink break-all">{evidence.filename}</div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-mute mb-0.5">Registered SHA-256</div>
          <div className="font-mono text-xs text-ink break-all">{evidence.hash}</div>
        </div>
      </div>

      <Field label="Recovery Method">
        <div className="grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            disabled={!hasBackup || busy}
            onClick={() => { setMethod('protected_backup'); setError('') }}
            className={cn(
              'rounded-lg border px-3.5 py-2.5 text-left text-sm transition-colors',
              method === 'protected_backup'
                ? 'border-gold bg-gold/10 text-ink'
                : 'border-line bg-surface text-mute hover:text-ink',
              !hasBackup && 'opacity-50 cursor-not-allowed',
            )}
          >
            <div className="font-medium text-ink">Protected Backup</div>
            <div className="text-xs text-mute mt-0.5">
              {hasBackup ? 'Restore from evidence-archive' : 'No archive initialized'}
            </div>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => { setMethod('local_original'); setError('') }}
            className={cn(
              'rounded-lg border px-3.5 py-2.5 text-left text-sm transition-colors',
              method === 'local_original'
                ? 'border-gold bg-gold/10 text-ink'
                : 'border-line bg-surface text-mute hover:text-ink',
            )}
          >
            <div className="font-medium text-ink">Local Original</div>
            <div className="text-xs text-mute mt-0.5">Upload and verify local copy</div>
          </button>
        </div>
      </Field>

      {method === 'local_original' && (
        <Field label="Locally Preserved Original">
          <input
            ref={fileRef}
            type="file"
            hidden
            onChange={(e) => { setLocalFile(e.target.files?.[0] ?? null); setError('') }}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            className="w-full rounded-lg border border-dashed border-line bg-surface hover:border-gold/60 px-4 py-4 text-center transition-colors"
          >
            <Upload size={18} className="mx-auto text-gold mb-1" />
            {localFile ? (
              <span className="block text-sm">
                <span className="font-mono text-[13px]">{localFile.name}</span>{' '}
                <span className="text-mute">· {fmtSize(localFile.size)}</span>
              </span>
            ) : (
              <span className="block text-sm text-mute">Click to select local original file</span>
            )}
          </button>
          <p className="text-xs text-mute mt-1">
            The backend calculates SHA-256 from the uploaded bytes and rejects any file that differs from the registered hash.
          </p>
        </Field>
      )}

      <Field label="Reason for Recovery">
        <Textarea
          value={reason}
          maxLength={500}
          disabled={busy}
          onChange={(e) => setReason(toSentenceCase(e.target.value))}
          placeholder="Document why original evidence recovery is being performed…"
        />
      </Field>

      {error && (
        <div className="rounded-lg border border-bad/40 bg-bad/10 px-3.5 py-2.5 text-xs text-bad">
          {error}
        </div>
      )}

      <ModalActions>
        <Button type="button" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Verifying & Recovering…' : 'Confirm Recovery'}
        </Button>
      </ModalActions>
    </form>
  )
}
