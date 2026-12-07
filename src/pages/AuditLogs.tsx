import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { AlertTriangle, Archive, ArrowDown, ArrowUp, CheckCircle2, FileDown, FilterX, Info, Loader2, RefreshCw, ShieldCheck } from 'lucide-react'
import { useApp } from '../store/AppContext'
import { Badge, Button, DataTable, Drawer, Field, FilterSelect, Input, MetaCard, Modal, Mono, PageHeader, SearchInput } from '../components/ui'
import { api, type AuditLogItem, type AuditVerificationResult } from '../services/api'
import { fmtDT } from '../lib/utils'
import type { AuditEntry } from '../lib/types'

const ACTION_CATEGORY_OPTIONS: { value: string; label: string }[] = [
  { value: 'security', label: 'Authentication & Security' },
  { value: 'case', label: 'Case Management' },
  { value: 'evidence', label: 'Evidence & Files' },
  { value: 'verification', label: 'Integrity Verification' },
  { value: 'custody', label: 'Chain of Custody' },
  { value: 'user', label: 'User & Profile' },
]

const ACTION_LABELS: Record<string, string> = {
  USER_LOGIN: 'User Signed In',
  USER_LOGOUT: 'User Signed Out',
  PASSWORD_CHANGED: 'Password Changed',
  ACCOUNT_SETUP_COMPLETED: 'Account Setup Completed',
  ACCOUNT_ACTIVATED: 'Account Activated',
  MFA_ENROLLED: 'MFA Enrolled',
  MFA_VERIFIED: 'MFA Verified',
  MFA_RESET: 'MFA Reset',
  CASE_CREATED: 'Case Created',
  CASE_UPDATED: 'Case Updated',
  CASE_STATUS_CHANGED: 'Case Status Changed',
  CASE_ARCHIVED: 'Case Archived',
  CASE_UNARCHIVED: 'Case Unarchived',
  INVESTIGATOR_ASSIGNED: 'Investigator Assigned',
  INVESTIGATOR_UNASSIGNED: 'Investigator Unassigned',
  CASE_NOTE_ADDED: 'Case Note Added',
  EVIDENCE_REGISTERED: 'Evidence Registered',
  EVIDENCE_PREVIEWED: 'Evidence Previewed',
  EVIDENCE_DOWNLOADED: 'Evidence Downloaded',
  EVIDENCE_VERIFIED_STORED: 'Evidence Verified (Stored)',
  EVIDENCE_VERIFIED_UPLOAD: 'Evidence Verified (Upload)',
  EVIDENCE_INTEGRITY_MISMATCH: 'Evidence Integrity Mismatch',
  EVIDENCE_VERIFICATION_FAILED: 'Evidence Verification Failed',
  EVIDENCE_ACCESS_FAILED: 'Evidence Access Failed',
  EVIDENCE_FORENSIC_EXAMINATION_DOWNLOAD: 'Forensic Examination Download',
  EVIDENCE_ARCHIVE_INITIALIZED: 'Protected Archive Initialized',
  EVIDENCE_RECOVERED: 'Evidence Recovered',
  EVIDENCE_RECOVERY_FAILED: 'Evidence Recovery Failed',
  INITIAL_CUSTODY_RECORDED: 'Initial Custody Recorded',
  CUSTODY_TRANSFER: 'Custody Transferred',
  USER_INVITED: 'User Invited',
  INVITATION_RESENT: 'Invitation Resent',
  USER_CREATED: 'User Created',
  USER_UPDATED: 'User Updated',
  USER_STATUS_CHANGED: 'User Status Changed',
  PROFILE_UPDATED: 'Profile Updated',
  REPORT_GENERATED: 'Case Report Generated',
  BULK_REPORT_GENERATED: 'Bulk Case Reports Generated',
  AUDIT_LOGS_ARCHIVED: 'Audit Logs Archived',
  AUDIT_REPORT_GENERATED: 'Audit Report Generated',
}

function getActionCategory(action: string, recordType?: string): string {
  const a = action.toUpperCase()
  const rt = (recordType || '').toUpperCase()
  if (a.includes('LOGIN') || a.includes('LOGOUT') || a.includes('PASSWORD') || a.includes('SETUP') || a.includes('MFA') || a.includes('ACTIVATED') || rt === 'AUTH') return 'security'
  if (a.includes('VERIF')) return 'verification'
  if (a.includes('CUSTODY')) return 'custody'
  if (a.includes('EVIDENCE')) return 'evidence'
  if (a.includes('CASE') || a.includes('INVESTIGATOR')) return 'case'
  if (a.includes('USER') || a.includes('PROFILE')) return 'user'
  return 'other'
}

function formatAction(action: string): string {
  if (ACTION_LABELS[action]) return ACTION_LABELS[action]
  return action
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ')
}

function formatDetailKey(key: string): string {
  const known: Record<string, string> = {
    aal: 'Authentication Level',
    sha256_hash: 'SHA-256 Hash',
    registered_sha256: 'Registered SHA-256',
    calculated_sha256: 'Calculated SHA-256',
    recovered_sha256: 'Recovered SHA-256',
    altered_sha256: 'Altered SHA-256',
    case_id: 'Case ID',
    evidence_id: 'Evidence ID',
    investigator_id: 'Investigator ID',
    collector_id: 'Collector ID',
    custodian_id: 'Custodian ID',
    user_id: 'User ID',
  }
  if (known[key]) return known[key]
  return key
    .split('_')
    .map((w) => (w.toLowerCase() === 'id' ? 'ID' : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
    .join(' ')
}

const USER_ID_DETAIL_KEYS = new Set([
  'from_custodian',
  'to_custodian',
  'collected_by',
  'transferred_by',
  'investigator_id',
  'target_user_id',
  'user_id',
  'recovered_by',
  'initial_custodian_id',
  'collector_id',
  'registered_by',
])

const PAGE_SIZE = 10

function mapAuditItem(a: AuditLogItem): AuditEntry {
  const detailEntries = Object.entries(a.details || {})
  const detailText = detailEntries.length
    ? detailEntries
        .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
        .join(' · ')
    : '—'
  return {
    id: a.id,
    at: a.created_at,
    userId: a.actor_name || a.actor_id,
    action: a.action,
    recordType: a.entity_type,
    recordId: a.entity_id || '—',
    details: detailText,
    rawDetails: a.details || {},
    resolvedUsers: a.resolved_users || {},
  }
}

function formatReadableDate(isoDate: string): string {
  if (!isoDate) return 'selected date'
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return isoDate
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

export default function AuditLogs() {
  const { isAdmin, userName, user, me, toast } = useApp()
  const [params] = useSearchParams()
  const initialQuery = params.get('q') ?? ''
  const [q, setQ] = useState(initialQuery)
  const [debouncedQ, setDebouncedQ] = useState(initialQuery)
  const [category, setCategory] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc')
  const [page, setPage] = useState(1)
  const [rows, setRows] = useState<AuditEntry[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [selected, setSelected] = useState<AuditEntry | null>(null)
  const requestSeqRef = useRef(0)

  // Administrator-only audit integrity verification state
  const [verifyOpen, setVerifyOpen] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [verifyResult, setVerifyResult] = useState<AuditVerificationResult | null>(null)
  const [verifyError, setVerifyError] = useState<string | null>(null)

  // Administrator-only Archive Logs modal state
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [cutoffDate, setCutoffDate] = useState('')
  const [archiving, setArchiving] = useState(false)
  const [archiveError, setArchiveError] = useState<string | null>(null)

  // Administrator-only Generate Report modal state
  const [reportOpen, setReportOpen] = useState(false)
  const [includeRecent, setIncludeRecent] = useState(true)
  const [includeArchived, setIncludeArchived] = useState(false)
  const [useDateRange, setUseDateRange] = useState(false)
  const [reportFrom, setReportFrom] = useState('')
  const [reportTo, setReportTo] = useState('')
  const [generatingReport, setGeneratingReport] = useState(false)
  const [reportError, setReportError] = useState<string | null>(null)

  const runVerification = async () => {
    if (verifying) return
    setVerifying(true)
    setVerifyError(null)
    try {
      const res = await api.audit.verify()
      setVerifyResult(res)
    } catch (err: any) {
      setVerifyResult(null)
      setVerifyError(err?.detail || err?.message || 'Unable to verify audit log integrity.')
    } finally {
      setVerifying(false)
    }
  }

  useEffect(() => {
    const paramQ = params.get('q') ?? ''
    if (paramQ) {
      setQ(paramQ)
      setDebouncedQ(paramQ)
      setPage(1)
    }
  }, [params])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(q)
      setPage(1)
    }, 250)
    return () => window.clearTimeout(timer)
  }, [q])

  const fetchLogs = useCallback(async () => {
    const seq = ++requestSeqRef.current
    setLoading(true)
    setLoadError(null)
    try {
      const res = await api.audit.list({
        search: debouncedQ.trim() || undefined,
        category: category || undefined,
        start_date: from ? `${from}T00:00:00Z` : undefined,
        end_date: to ? `${to}T23:59:59.999Z` : undefined,
        sort_order: sortOrder,
        skip: (page - 1) * PAGE_SIZE,
        limit: PAGE_SIZE,
      })
      if (seq !== requestSeqRef.current) return
      setRows((res.items || []).map(mapAuditItem))
      setTotal(res.total || 0)
    } catch (err: any) {
      if (seq !== requestSeqRef.current) return
      setRows([])
      setTotal(0)
      setLoadError(err?.detail || err?.message || 'Unable to load activity logs.')
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false)
      }
    }
  }, [debouncedQ, category, from, to, sortOrder, page])

  useEffect(() => {
    void fetchLogs()
  }, [fetchLogs])

  const handleArchiveSubmit = async () => {
    if (!cutoffDate) {
      setArchiveError('Please select a cutoff date.')
      return
    }
    setArchiving(true)
    setArchiveError(null)
    try {
      const res = await api.audit.archive(cutoffDate)
      setArchiveOpen(false)
      setCutoffDate('')
      toast(res.message, res.archived_count > 0 ? 'success' : 'info')
      if (page !== 1) {
        setPage(1)
      } else {
        void fetchLogs()
      }
    } catch (err: any) {
      setArchiveError(err?.detail || err?.message || 'Unable to archive audit logs.')
    } finally {
      setArchiving(false)
    }
  }

  const handleGenerateReport = async () => {
    if (!includeRecent && !includeArchived) {
      setReportError('Select at least one scope (Recent Logs or Archived Logs).')
      return
    }
    if (useDateRange) {
      if (!reportFrom || !reportTo) {
        setReportError('Both From and To dates are required when filtering by custom date range.')
        return
      }
      if (reportFrom > reportTo) {
        setReportError('From date cannot be later than To date.')
        return
      }
    }
    setGeneratingReport(true)
    setReportError(null)
    try {
      const blob = await api.audit.generateReportPdf({
        include_recent: includeRecent,
        include_archived: includeArchived,
        use_date_range: useDateRange,
        start_date: useDateRange ? reportFrom : undefined,
        end_date: useDateRange ? reportTo : undefined,
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      const todayStamp = new Date().toISOString().slice(0, 10)
      a.href = url
      a.download = `ForensiTrack_Audit_Report_${todayStamp}.pdf`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      setReportOpen(false)
      toast('Audit report PDF generated.', 'success')
      void fetchLogs()
    } catch (err: any) {
      setReportError(err?.detail || err?.message || 'Unable to generate audit report.')
    } finally {
      setGeneratingReport(false)
    }
  }

  const dirty = q || category || from || to
  const clear = () => {
    setQ('')
    setDebouncedQ('')
    setCategory('')
    setFrom('')
    setTo('')
    setPage(1)
  }

  return (
    <>
      <PageHeader
        title={isAdmin ? 'Audit Logs' : 'My Activity Logs'}
        description={
          isAdmin
            ? 'Read-only record of system activity. Entries cannot be edited or deleted.'
            : 'Read-only record of your account activity. Entries cannot be edited or deleted.'
        }
        actions={
          isAdmin ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setArchiveError(null)
                  setArchiveOpen(true)
                }}
              >
                <Archive size={14} />
                Archive Logs
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setReportError(null)
                  setReportOpen(true)
                }}
              >
                <FileDown size={14} />
                Generate Report
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setVerifyOpen(true)
                  void runVerification()
                }}
                disabled={verifying}
              >
                <ShieldCheck size={14} />
                Verify Integrity
              </Button>
            </div>
          ) : undefined
        }
      />
      <div className="flex flex-col xl:flex-row xl:items-end gap-3 mb-4">
        <div className="flex-1 min-w-0">
          <SearchInput
            value={q}
            onChange={setQ}
            placeholder={isAdmin ? 'Search by user, action, or ID…' : 'Search by action or ID…'}
          />
        </div>
        <FilterSelect
          label="All actions"
          value={category}
          onChange={(v) => {
            setCategory(v)
            setPage(1)
          }}
          options={ACTION_CATEGORY_OPTIONS}
        />
        <div className="flex flex-wrap sm:flex-nowrap items-end gap-2.5">
          <Field label="From">
            <Input
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value)
                setPage(1)
              }}
              className="w-40"
            />
          </Field>
          <Field label="To">
            <Input
              type="date"
              value={to}
              onChange={(e) => {
                setTo(e.target.value)
                setPage(1)
              }}
              className="w-40"
            />
          </Field>
          <Button onClick={clear} disabled={!dirty}><FilterX size={15} />Clear filters</Button>
        </div>
      </div>
      {loadError && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 mb-4 text-sm text-bad">
          <span className="flex items-center gap-2">
            <AlertTriangle size={16} className="shrink-0" />
            {loadError}
          </span>
          <Button size="sm" variant="ghost" onClick={() => void fetchLogs()}>
            <RefreshCw size={13} />
            Retry
          </Button>
        </div>
      )}
      <DataTable
        rows={rows}
        rowKey={(a) => a.id}
        pageSize={PAGE_SIZE}
        loading={loading}
        serverPagination={{
          page,
          total,
          onPageChange: setPage,
        }}
        onRowClick={(a) => setSelected(a)}
        columns={[
          {
            key: 't',
            header: (
              <button
                type="button"
                onClick={() => {
                  setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))
                  setPage(1)
                }}
                className="inline-flex items-center gap-1.5 uppercase tracking-wider hover:text-ink transition-colors cursor-pointer"
                aria-label={`Sort by timestamp (${sortOrder === 'desc' ? 'newest first' : 'oldest first'})`}
                title={sortOrder === 'desc' ? 'Newest first — click to sort oldest first' : 'Oldest first — click to sort newest first'}
              >
                <span>Timestamp</span>
                {sortOrder === 'desc' ? (
                  <ArrowDown size={13} className="text-gold" />
                ) : (
                  <ArrowUp size={13} className="text-gold" />
                )}
              </button>
            ),
            cell: (a) => <Mono>{fmtDT(a.at)}</Mono>,
          },
          { key: 'u', header: 'User', cell: (a) => userName(a.userId) },
          {
            key: 'a',
            header: 'Action',
            cell: (a) => (
              <Badge tone="neutral">
                {formatAction(a.action)}
              </Badge>
            ),
          },
          { key: 'rt', header: 'Record Type', hide: 'lg', cell: (a) => a.recordType },
          { key: 'd', header: 'Details', hide: 'md', cell: (a) => <span className="block max-w-[340px] truncate text-mute" title={a.details}>{a.details}</span> },
        ]}
      />
      <Drawer
        open={!!selected}
        onClose={() => setSelected(null)}
        title="Audit Log Details"
        description={selected ? `${formatAction(selected.action)} · ${fmtDT(selected.at)}` : undefined}
        wide
      >
        {selected && (
          <div className="space-y-5">
            <MetaCard
              cols={2}
              items={[
                { label: 'Log ID', value: selected.id, mono: true },
                { label: 'Timestamp', value: fmtDT(selected.at), mono: true },
                { label: 'User / Actor', value: userName(selected.userId) },
                {
                  label: 'Action',
                  value: (
                    <Badge tone="neutral">
                      {formatAction(selected.action)}
                    </Badge>
                  ),
                },
                { label: 'Record Type', value: selected.recordType || '—' },
                { label: 'Record ID', value: selected.recordId || '—', mono: true },
              ]}
            />
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wider text-mute mb-2">
                Event Details
              </div>
              {selected.rawDetails && Object.keys(selected.rawDetails).length > 0 ? (
                <div className="rounded-lg border border-line bg-well/40 divide-y divide-line">
                  {Object.entries(selected.rawDetails).map(([key, val]) => {
                    if (USER_ID_DETAIL_KEYS.has(key) && typeof val === 'string' && val.trim() !== '') {
                      const uid = val.trim()
                      const resolvedName =
                        selected.resolvedUsers?.[uid] ||
                        (me?.id === uid ? me.name : undefined) ||
                        user(uid)?.name
                      return (
                        <div key={key} className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-1 sm:gap-4 px-3.5 py-2.5 text-sm">
                          <div className="text-xs font-medium text-mute">{formatDetailKey(key)}</div>
                          <div className="space-y-0.5">
                            <div className="text-ink">{resolvedName || 'Unavailable User'}</div>
                            <div className="font-mono text-xs text-mute break-all">User ID: {uid}</div>
                          </div>
                        </div>
                      )
                    }
                    const display =
                      key === 'aal' && typeof val === 'string'
                        ? val.toLowerCase() === 'aal2'
                          ? 'Multi-Factor Verified (AAL2)'
                          : val.toLowerCase() === 'aal1'
                          ? 'Password Only (AAL1)'
                          : val
                        : key === 'role' && typeof val === 'string'
                        ? val.charAt(0).toUpperCase() + val.slice(1).toLowerCase()
                        : key === 'is_match' && typeof val === 'boolean'
                        ? val
                          ? 'Match (true)'
                          : 'Mismatch (false)'
                        : val === null || val === undefined || val === ''
                        ? '—'
                        : typeof val === 'object'
                        ? JSON.stringify(val, null, 2)
                        : String(val)
                    const isMono = key.includes('id') || key.includes('hash') || key.includes('number') || key === 'ip'
                    return (
                      <div key={key} className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-1 sm:gap-4 px-3.5 py-2.5 text-sm">
                        <div className="text-xs font-medium text-mute">{formatDetailKey(key)}</div>
                        <div className={isMono ? 'font-mono text-xs text-ink break-all whitespace-pre-wrap' : 'text-ink break-words whitespace-pre-wrap'}>
                          {display}
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="rounded-lg border border-line bg-well/40 px-3.5 py-3 text-sm text-mute">
                  No additional event details recorded.
                </div>
              )}
            </div>
            <div className="flex justify-end pt-1">
              <Button onClick={() => setSelected(null)}>Close</Button>
            </div>
          </div>
        )}
      </Drawer>

      {isAdmin && (
        <Modal
          open={verifyOpen}
          onClose={() => setVerifyOpen(false)}
          title="Audit Log Integrity"
        >
          <div className="space-y-4">
            {verifying && (
              <div className="flex items-center gap-2.5 rounded-lg border border-line bg-well/40 px-4 py-3 text-sm text-ink">
                <Loader2 size={16} className="animate-spin text-gold shrink-0" />
                <span>Verifying audit log integrity…</span>
              </div>
            )}

            {!verifying && verifyError && (
              <div className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad flex items-start gap-2.5">
                <AlertTriangle size={17} className="shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">Unable to Verify Integrity</div>
                  <p className="text-xs mt-1 text-bad/90">{verifyError}</p>
                </div>
              </div>
            )}

            {!verifying && verifyResult && (
              <>
                {verifyResult.status === 'valid' && (
                  <div className="rounded-lg border border-ok/40 bg-ok/10 px-4 py-3 flex items-start gap-2.5">
                    <CheckCircle2 size={17} className="text-ok shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-semibold text-ok">Integrity Verified</div>
                      <p className="text-xs text-ink/80 mt-0.5">
                        All protected audit records passed integrity verification.
                      </p>
                    </div>
                  </div>
                )}

                {verifyResult.status === 'tampered' && (
                  <div className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 flex items-start gap-2.5">
                    <AlertTriangle size={17} className="text-bad shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-semibold text-bad">Integrity Check Failed</div>
                      <p className="text-xs text-ink/85 mt-1">
                        {verifyResult.first_failure?.detail || 'An unexpected change or missing record was detected in the audit log.'}
                      </p>
                    </div>
                  </div>
                )}

                {verifyResult.status === 'uninitialized' && (
                  <div className="rounded-lg border border-gold/40 bg-gold/10 px-4 py-3 flex items-start gap-2.5">
                    <Info size={17} className="text-gold shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-semibold text-gold">No Protected Audit Records Yet</div>
                      <p className="text-xs text-ink/80 mt-0.5">
                        New audit events will be protected automatically as activity is recorded.
                      </p>
                    </div>
                  </div>
                )}

                {verifyResult.status === 'verification_error' && (
                  <div className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 flex items-start gap-2.5">
                    <AlertTriangle size={17} className="text-bad shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-semibold text-bad">Unable to Verify Integrity</div>
                      <p className="text-xs text-ink/85 mt-1">
                        {verifyResult.first_failure?.detail || 'The system could not complete audit log verification.'}
                      </p>
                    </div>
                  </div>
                )}

                <div className="rounded-lg border border-line bg-well/40 divide-y divide-line text-sm">
                  <div className="flex items-center justify-between gap-4 px-4 py-3">
                    <span className="text-xs font-medium text-mute">Protected Audit Records</span>
                    <span className="font-mono text-sm font-medium text-ink">
                      {verifyResult.status === 'tampered'
                        ? `${verifyResult.verified_count} / ${verifyResult.chained_count}`
                        : verifyResult.verified_count}
                    </span>
                  </div>
                  <div className="px-4 py-3 space-y-1">
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-xs font-medium text-mute">Older Audit Records</span>
                      <span className="font-mono text-sm font-medium text-ink">
                        {verifyResult.legacy_unchained_count}
                      </span>
                    </div>
                    <p className="text-xs text-mute/80">
                      Created before hash-chain protection was enabled and not cryptographically verified.
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-4 px-4 py-3">
                    <span className="text-xs font-medium text-mute">Last Verified</span>
                    <span className="font-mono text-xs text-ink">
                      {fmtDT(verifyResult.verified_at)}
                    </span>
                  </div>
                </div>
              </>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button size="sm" onClick={() => void runVerification()} disabled={verifying}>
                <RefreshCw size={13} className={verifying ? 'animate-spin' : ''} />
                Re-verify
              </Button>
              <Button size="sm" variant="primary" onClick={() => setVerifyOpen(false)}>
                Close
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {isAdmin && (
        <Modal
          open={archiveOpen}
          onClose={() => {
            if (!archiving) setArchiveOpen(false)
          }}
          title="Archive Audit Logs"
        >
          <div className="space-y-4">
            <p className="text-xs text-mute leading-relaxed">
              Hide older audit records from the main Audit Logs table without deleting or modifying them.
              Archived records remain permanently stored, verifiable via Verify Integrity, and exportable via Generate Report.
            </p>
            <Field label="Archive records created before">
              <Input
                type="date"
                value={cutoffDate}
                onChange={(e) => {
                  setCutoffDate(e.target.value)
                  setArchiveError(null)
                }}
              />
            </Field>
            {cutoffDate && (
              <div className="rounded-lg border border-line bg-well/40 px-3.5 py-2.5 text-xs text-ink">
                Archive audit records created before{' '}
                <span className="font-semibold text-gold">{formatReadableDate(cutoffDate)}</span>.
              </div>
            )}
            {archiveError && (
              <div className="rounded-lg border border-bad/40 bg-bad/10 px-3.5 py-2.5 text-xs text-bad">
                {archiveError}
              </div>
            )}
            <div className="flex items-center justify-end gap-2 pt-1">
              <Button size="sm" onClick={() => setArchiveOpen(false)} disabled={archiving}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="primary"
                onClick={() => void handleArchiveSubmit()}
                disabled={archiving || !cutoffDate}
              >
                {archiving ? <Loader2 size={13} className="animate-spin" /> : <Archive size={13} />}
                Confirm Archive
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {isAdmin && (
        <Modal
          open={reportOpen}
          onClose={() => {
            if (!generatingReport) setReportOpen(false)
          }}
          title="Generate Audit Report"
        >
          <div className="space-y-4">
            <div>
              <div className="text-xs font-medium uppercase tracking-wider text-mute mb-2">
                Scope
              </div>
              <div className="space-y-2 rounded-lg border border-line bg-well/40 p-3">
                <label className="flex items-start gap-2.5 text-sm text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeRecent}
                    onChange={(e) => {
                      setIncludeRecent(e.target.checked)
                      setReportError(null)
                    }}
                    className="mt-0.5 accent-[#d4af37]"
                  />
                  <span>
                    <span className="font-medium">Recent Logs</span>
                    <span className="block text-xs text-mute">
                      All currently unarchived audit records, regardless of age.
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-2.5 text-sm text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeArchived}
                    onChange={(e) => {
                      setIncludeArchived(e.target.checked)
                      setReportError(null)
                    }}
                    className="mt-0.5 accent-[#d4af37]"
                  />
                  <span>
                    <span className="font-medium">Archived Logs</span>
                    <span className="block text-xs text-mute">
                      Audit records previously archived by an administrator.
                    </span>
                  </span>
                </label>
              </div>
            </div>

            <div>
              <label className="flex items-center gap-2.5 text-sm text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={useDateRange}
                  onChange={(e) => {
                    setUseDateRange(e.target.checked)
                    setReportError(null)
                  }}
                  className="accent-[#d4af37]"
                />
                <span>Filter by custom date range</span>
              </label>

              {useDateRange && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                  <Field label="From">
                    <Input
                      type="date"
                      value={reportFrom}
                      onChange={(e) => {
                        setReportFrom(e.target.value)
                        setReportError(null)
                      }}
                    />
                  </Field>
                  <Field label="To">
                    <Input
                      type="date"
                      value={reportTo}
                      onChange={(e) => {
                        setReportTo(e.target.value)
                        setReportError(null)
                      }}
                    />
                  </Field>
                </div>
              )}
            </div>

            {reportError && (
              <div className="rounded-lg border border-bad/40 bg-bad/10 px-3.5 py-2.5 text-xs text-bad">
                {reportError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button size="sm" onClick={() => setReportOpen(false)} disabled={generatingReport}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="primary"
                onClick={() => void handleGenerateReport()}
                disabled={generatingReport || (!includeRecent && !includeArchived)}
              >
                {generatingReport ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <FileDown size={13} />
                )}
                Generate Report
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
