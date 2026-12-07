import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ArrowRightLeft, Lock, RotateCcw, Shield, ShieldCheck } from 'lucide-react'
import { useApp } from '../store/AppContext'
import { Button, Card, CustodyTimeline, DataTable, EmptyState, HashDisplay, MetaCard, Mono, PageHeader, SectionTitle, StatusBadge } from '../components/ui'
import { AccessDenied } from '../components/Layout'
import { RecoverEvidenceModal, TransferModal } from '../components/EvidenceModals'
import { FileViewerModal, OriginalFileCard } from '../components/FileViewer'
import { downloadEvidenceFile } from '../services/evidenceFiles'
import { api, getLastServerTime } from '../services/api'
import { fmtDT, fmtSize } from '../lib/utils'
import type { CustodyRecord } from '../lib/types'

export default function EvidenceDetail() {
  const { id } = useParams()
  const {
    cases,
    evidence,
    custody,
    verifications,
    recoveries,
    isAdmin,
    canAccessCase,
    userName,
    transferPermission,
    refreshEvidenceCustody,
    refreshEvidenceVerifications,
    refreshEvidenceRecoveries,
    initializeEvidenceArchive,
    refreshAudit,
    refreshNotifications,
    markNotificationRead,
    toast,
  } = useApp()

  const [transfer, setTransfer] = useState(false)
  const [recoverOpen, setRecoverOpen] = useState(false)
  const [initArchiveBusy, setInitArchiveBusy] = useState(false)
  const [viewing, setViewing] = useState(false)
  const [fileBlob, setFileBlob] = useState<Blob | null>(null)
  const [loadingFile, setLoadingFile] = useState(false)

  const e = evidence.find((x) => x.id === id)

  useEffect(() => {
    setFileBlob(null)
    if (!e?.id) return
    let active = true
    void (async () => {
      await Promise.all([
        refreshEvidenceCustody(e.id),
        refreshEvidenceVerifications(e.id),
        refreshEvidenceRecoveries(e.id),
      ])
      const watermark = getLastServerTime()
      if (active) void markNotificationRead('evidence', e.id, 'overview', watermark)
    })()
    return () => {
      active = false
    }
  }, [e?.id, refreshEvidenceCustody, refreshEvidenceVerifications, refreshEvidenceRecoveries, markNotificationRead])

  if (!e) {
    return (
      <EmptyState
        title="Evidence not found"
        description={`No evidence with ID ${id}.`}
        action={<Link to="/evidence"><Button>Back to evidence</Button></Link>}
      />
    )
  }
  if (!canAccessCase(e.caseId)) return <AccessDenied />

  const linkedCase = cases.find((c) => c.id === e.caseId)
  const caseLabel = linkedCase ? `${linkedCase.caseNumber} — ${linkedCase.title}` : e.caseId

  const transfers = custody
    .filter((c) => c.evidenceId === e.id)
    .sort((a, b) => {
      const aInit = a.eventType === 'INITIAL_CUSTODY' || !a.fromId ? 0 : 1
      const bInit = b.eventType === 'INITIAL_CUSTODY' || !b.fromId ? 0 : 1
      if (aInit !== bInit) return aInit - bInit
      return a.at.localeCompare(b.at)
    })

  const hasPersistedInitial = transfers.some((t) => t.eventType === 'INITIAL_CUSTODY' || !t.fromId)

  const legacyInitialFallback: CustodyRecord = {
    id: `legacy-${e.id}`,
    evidenceId: e.id,
    eventType: 'INITIAL_CUSTODY',
    fromId: null,
    toId: e.collectorId,
    toName: e.collectorName ?? null,
    at: e.collectedAt,
    reason: e.source ? `Collected from ${e.source}` : 'Legacy collection metadata (pre-migration)',
    remarks: `Registered in system on ${fmtDT(e.registeredAt)} (no persisted initial custody record)`,
    isLegacyFallback: true,
  }

  const records: CustodyRecord[] = hasPersistedInitial ? transfers : [legacyInitialFallback, ...transfers]
  const latestTransfer = transfers[transfers.length - 1]
  const collectorDisplay = e.collectorName || userName(e.collectorId)
  const initialRecord = transfers.find((t) => t.eventType === 'INITIAL_CUSTODY' || !t.fromId)
  const initialCustodianDisplay =
    e.initialCustodianName ||
    (initialRecord ? initialRecord.toName || userName(initialRecord.toId) : null) ||
    '—'
  const registeredByDisplay = e.registeredByName || (e.registeredById ? userName(e.registeredById) : '—')
  const custodianDisplay =
    e.custodianName ||
    (latestTransfer && latestTransfer.toId === e.custodianId ? latestTransfer.toName : null) ||
    (e.custodianId === e.collectorId ? e.collectorName : null) ||
    userName(e.custodianId)
  const vers = verifications.filter((v) => v.evidenceId === e.id).sort((a, b) => b.at.localeCompare(a.at))
  const recs = recoveries.filter((r) => r.evidenceId === e.id).sort((a, b) => b.recoveredAt.localeCompare(a.recoveredAt))
  const latestVer = vers[0]
  const integrityStatus = latestVer
    ? latestVer.result === 'Match'
      ? e.isRecovered
        ? 'Verified (Recovered Copy)'
        : 'Verified'
      : 'Integrity Mismatch'
    : e.isRecovered
    ? 'Recovered (Pending Re-Verification)'
    : 'Not Yet Verified'
  const perm = transferPermission(e)
  const source = { file: fileBlob }

  const handleInitArchive = async () => {
    setInitArchiveBusy(true)
    try {
      await initializeEvidenceArchive(e.id)
      toast('Protected archive initialized and SHA-256 verified')
    } catch (err: any) {
      toast(err?.detail || err?.message || 'Unable to initialize protected archive.', 'error')
    } finally {
      setInitArchiveBusy(false)
    }
  }

  const view = async () => {
    if (fileBlob) {
      setViewing(true)
      return
    }
    setLoadingFile(true)
    try {
      const blob = await api.evidence.preview(e.id)
      setFileBlob(blob)
      setViewing(true)
      void refreshAudit()
    } catch (err: any) {
      toast(err?.detail || 'Failed to load file preview.', 'error')
    } finally {
      setLoadingFile(false)
    }
  }

  const download = async () => {
    setLoadingFile(true)
    try {
      const blob = await api.evidence.download(e.id)
      if (downloadEvidenceFile({ file: blob }, e.filename)) {
        void refreshAudit()
      } else {
        toast('File unavailable.', 'error')
      }
    } catch (err: any) {
      toast(err?.detail || 'Failed to download evidence file.', 'error')
    } finally {
      setLoadingFile(false)
    }
  }

  return (
    <>
      <PageHeader
        title={e.filename}
        description={e.evidenceNumber ? `${e.evidenceNumber} · ${e.id}` : e.id}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to={`/verify?evidence=${e.id}`}>
              <Button variant="primary" size="sm" className="whitespace-nowrap">
                <ShieldCheck size={15} />Verify
              </Button>
            </Link>
            <Button size="sm" className="whitespace-nowrap" disabled={!perm.ok} onClick={() => setTransfer(true)}>
              <ArrowRightLeft size={15} />Transfer Custody
            </Button>
            {isAdmin && !e.hasArchive && (
              <Button size="sm" className="whitespace-nowrap" disabled={initArchiveBusy} onClick={() => void handleInitArchive()}>
                <Shield size={15} />{initArchiveBusy ? 'Initializing…' : 'Initialize Backup'}
              </Button>
            )}
            {isAdmin && (
              <Button size="sm" className="whitespace-nowrap" onClick={() => setRecoverOpen(true)}>
                <RotateCcw size={15} />Recover Original Evidence
              </Button>
            )}
          </div>
        }
      />
      {!perm.ok && (
        <p className="text-xs text-mute -mt-3 mb-5 flex items-center gap-1.5">
          <Lock size={12} />Transfer unavailable: {perm.reason}
        </p>
      )}

      <div className="grid gap-5 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 min-w-0 flex">
          <Card className="p-5 sm:p-6 w-full flex flex-col">
            <div className="mb-5">
              <SectionTitle>Evidence Record</SectionTitle>
            </div>
            <MetaCard
              items={[
                { label: 'Evidence Number', value: e.evidenceNumber || '—', mono: true },
                {
                  label: 'Associated Case',
                  value: (
                    <Link to={`/cases/${e.caseId}`} className="font-mono text-[13px] text-gold hover:underline">
                      {caseLabel}
                    </Link>
                  ),
                },
                { label: 'Original Filename', value: e.filename, mono: true },
                { label: 'File Type', value: e.type },
                { label: 'File Size', value: fmtSize(e.size), mono: true },
                { label: 'Source', value: e.source || '—' },
                { label: 'Collector', value: collectorDisplay },
                { label: 'Initial Custodian', value: initialCustodianDisplay },
                { label: 'Current Custodian', value: <span className="text-gold font-medium">{custodianDisplay}</span> },
                { label: 'Registered By', value: registeredByDisplay },
                { label: 'Collection Timestamp', value: fmtDT(e.collectedAt), mono: true },
                { label: 'Registration Timestamp', value: fmtDT(e.registeredAt), mono: true },
                {
                  label: 'Active Storage State',
                  value: e.isRecovered ? (
                    <span className="text-gold font-medium">Recovered Active Copy</span>
                  ) : (
                    'Original Registered Object'
                  ),
                },
                {
                  label: 'Protected Backup',
                  value: e.hasArchive ? 'Initialized (evidence-archive)' : 'Not Initialized',
                },
              ]}
            />
            <div className="mt-5 pt-4 border-t border-line">
              <div className="text-xs uppercase tracking-wider text-mute mb-1">Description</div>
              <p className="text-sm text-ink">{e.description || '—'}</p>
            </div>
            <div className="mt-5">
              <HashDisplay label="Registered SHA-256 Hash" hash={e.hash} />
              <p className="flex items-center gap-1.5 text-xs text-mute/70 mt-2">
                <Lock size={12} />Original evidence information and the registered hash are read-only.
              </p>
            </div>
          </Card>
        </div>

        <div className="lg:col-span-5 min-w-0 lg:h-0 lg:min-h-full flex flex-col gap-5">
          <Card className="p-5 sm:p-6 shrink-0">
            <SectionTitle>Original Evidence File</SectionTitle>
            <div className="mt-3">
              <OriginalFileCard
                filename={e.filename}
                fileType={e.type}
                size={e.size}
                available={true}
                loading={loadingFile}
                onView={() => void view()}
                onDownload={() => void download()}
              />
            </div>
          </Card>

          <Card className="p-5 sm:p-6 flex-1 flex flex-col min-h-0">
            <SectionTitle>Chain of Custody</SectionTitle>
            <div className="mt-4 flex-1 min-h-0 overflow-y-auto max-h-[360px] lg:max-h-none pr-1">
              <CustodyTimeline records={records} />
            </div>
          </Card>
        </div>
      </div>

      <div className={`mt-5 grid gap-5 items-stretch ${recs.length > 0 || isAdmin ? 'lg:grid-cols-2' : 'grid-cols-1'}`}>
        <Card className="p-5 sm:p-6 min-w-0 flex flex-col">
          <SectionTitle>Verification History</SectionTitle>
          <div className="mt-3 flex-1">
            <DataTable
              rows={vers}
              rowKey={(v) => v.id}
              pageSize={5}
              columns={[
                { key: 'at', header: 'Timestamp', cell: (v) => <Mono>{fmtDT(v.at)}</Mono> },
                { key: 'u', header: 'Verified By', cell: (v) => userName(v.userId) },
                { key: 'm', header: 'Method', hide: 'md', cell: (v) => v.method },
                { key: 'r', header: 'Result', cell: (v) => <StatusBadge status={v.result} /> },
              ]}
              empty={<EmptyState title="Not yet verified" description="Run an integrity check from the Verify Evidence page." />}
            />
          </div>
        </Card>

        {(recs.length > 0 || isAdmin) && (
          <Card className="p-5 sm:p-6 min-w-0 flex flex-col">
            <SectionTitle>Recovery History</SectionTitle>
            <div className="mt-3 flex-1">
              <DataTable
                rows={recs}
                rowKey={(r) => r.id}
                pageSize={5}
                columns={[
                  { key: 'at', header: 'Timestamp', cell: (r) => <Mono>{fmtDT(r.recoveredAt)}</Mono> },
                  { key: 'u', header: 'Recovered By', cell: (r) => r.recoveredByName || userName(r.recoveredBy) },
                  {
                    key: 'm',
                    header: 'Method',
                    cell: (r) => (r.method === 'protected_backup' ? 'Protected Backup' : 'Local Original'),
                  },
                  {
                    key: 's',
                    header: 'Previous State',
                    hide: 'md',
                    cell: (r) =>
                      r.previousObjectStatus === 'mismatched_preserved'
                        ? 'Altered Copy Preserved'
                        : r.previousObjectStatus === 'missing'
                        ? 'Missing'
                        : 'Matched',
                  },
                ]}
                empty={<EmptyState title="No recoveries recorded" description="This evidence item has not required recovery." />}
              />
            </div>
          </Card>
        )}
      </div>

      <FileViewerModal
        open={viewing}
        onClose={() => setViewing(false)}
        filename={e.filename}
        fileType={e.type}
        size={e.size}
        source={source}
        onDownload={() => void download()}
      />
      <TransferModal open={transfer} onClose={() => setTransfer(false)} evidence={e} />
      <RecoverEvidenceModal
        open={recoverOpen}
        onClose={() => setRecoverOpen(false)}
        evidence={e}
        integrityStatus={integrityStatus}
        onRecovered={() => {
          setFileBlob(null)
          void refreshEvidenceRecoveries(e.id)
        }}
      />
    </>
  )
}
