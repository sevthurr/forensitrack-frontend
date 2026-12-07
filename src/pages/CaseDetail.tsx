import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { AlertTriangle, Archive, ArchiveRestore, Download, FilePlus2, Loader2, Lock, Pencil, RotateCcw, Search, Send } from 'lucide-react'
import { useApp } from '../store/AppContext'
import { api, getLastServerTime } from '../services/api'
import { Button, Card, ConfirmDialog, DataTable, EmptyState, Field, Input, LinkCell, MetaCard, Modal, Mono, PageHeader, SectionTitle, Select, Skeleton, StatusBadge, Tabs, Textarea } from '../components/ui'
import { AccessDenied } from '../components/Layout'
import { RegisterEvidenceModal } from '../components/EvidenceModals'
import { CaseForm } from './Cases'
import { fmtDT, initials } from '../lib/utils'

const toSentenceCase = (v: string) =>
  v.replace(/(^\s*|[.!?]\s+)([a-z])/g, (_, prefix, ch) => prefix + ch.toUpperCase())

export default function CaseDetail() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const nav = useNavigate()
  const { cases, evidence, custody, notes, isAdmin, canAccessCase, userName, updateCase, archiveCase, unarchiveCase, addNote, refreshCaseDetails, refreshCases, notifications, refreshNotifications, markNotificationRead, toast } = useApp()
  const requestedTab = params.get('tab')
  const validTabs = ['overview', 'evidence', 'custody', 'notes']
  const [tab, setTab] = useState(requestedTab && validTabs.includes(requestedTab) ? requestedTab : 'overview')
  const [resolving, setResolving] = useState(true)
  const [loadWatermark, setLoadWatermark] = useState<{ caseId: string; watermark: string } | null>(null)
  const viewedTabRef = useRef<{
    caseId: string
    tab: 'overview' | 'evidence' | 'custody' | 'notes'
    watermark: string
  } | null>(null)

  const flushViewedTab = useCallback(() => {
    const pending = viewedTabRef.current
    if (!pending) return
    viewedTabRef.current = null
    void markNotificationRead('cases', pending.caseId, pending.tab, pending.watermark)
  }, [markNotificationRead])

  const handleTabChange = useCallback(
    (nextTab: string) => {
      if (nextTab !== tab) {
        flushViewedTab()
        setTab(nextTab)
      }
    },
    [tab, flushViewedTab],
  )

  useEffect(() => {
    if (requestedTab && validTabs.includes(requestedTab) && requestedTab !== tab) {
      flushViewedTab()
      setTab(requestedTab)
    }
  }, [requestedTab])

  useEffect(() => {
    let active = true
    if (!id) {
      setResolving(false)
      setLoadWatermark(null)
      return
    }
    setResolving(true)
    setLoadWatermark(null)
    void (async () => {
      try {
        await refreshCaseDetails(id)
        const watermark = getLastServerTime()
        if (active && watermark) {
          setLoadWatermark({ caseId: id, watermark })
        }
      } finally {
        if (active) setResolving(false)
      }
    })()
    return () => {
      active = false
      flushViewedTab()
    }
  }, [id, refreshCaseDetails, flushViewedTab])
  const [edit, setEdit] = useState(false)
  const [reg, setReg] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [archiveModalOpen, setArchiveModalOpen] = useState(false)
  const [unarchiveConfirmOpen, setUnarchiveConfirmOpen] = useState(false)
  const [archiveReason, setArchiveReason] = useState<
    'Investigation Completed' | 'Retained for Future Reference' | 'Administrative Closure' | 'Other'
  >('Investigation Completed')
  const [customArchiveReason, setCustomArchiveReason] = useState('')
  const [archivingCase, setArchivingCase] = useState(false)
  const [archiveError, setArchiveError] = useState<string | null>(null)
  const [archiveIssues, setArchiveIssues] = useState<
    { evidence_id: string; evidence_number: string; filename: string; status: string; detail: string }[]
  >([])
  const [note, setNote] = useState('')
  const [addingNote, setAddingNote] = useState(false)
  const [noteSearch, setNoteSearch] = useState('')
  const [noteSort, setNoteSort] = useState<'newest' | 'oldest'>('newest')
  const [downloadingPdf, setDownloadingPdf] = useState(false)
  const c = cases.find((x) => x.id === id)

  useEffect(() => {
    if (!c?.id || resolving) return
    if (!loadWatermark || loadWatermark.caseId !== c.id) return
    const validTab = (['overview', 'evidence', 'custody', 'notes'].includes(tab) ? tab : 'overview') as
      | 'overview'
      | 'evidence'
      | 'custody'
      | 'notes'
    viewedTabRef.current = {
      caseId: c.id,
      tab: validTab,
      watermark: loadWatermark.watermark,
    }
  }, [c?.id, resolving, tab, loadWatermark])

  if (!c && resolving) {
    return (
      <div className="space-y-5">
        <div className="space-y-2">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-4 w-32" />
        </div>
        <div className="flex gap-4 border-b border-line pb-3">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-4 w-24" />
        </div>
        <Card className="p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="space-y-2">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-4 w-36" />
              </div>
            ))}
          </div>
          <div className="pt-4 border-t border-line space-y-2">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-4 w-full max-w-2xl" />
            <Skeleton className="h-4 w-2/3 max-w-xl" />
          </div>
        </Card>
      </div>
    )
  }
  if (!c) return <EmptyState title="Case not found" description={`No case with ID ${id}.`} action={<Link to="/cases"><Button>Back to cases</Button></Link>} />
  if (!canAccessCase(c.id)) return <AccessDenied />

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true)
    try {
      const blob = await api.reports.getCasePdf(c.id)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      const safeCaseNum = (c.caseNumber || c.id).replace(/[^A-Za-z0-9_-]/g, '_')
      a.href = url
      a.download = `${safeCaseNum}_Case_Report.pdf`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      toast('Case PDF report downloaded')
    } catch (err: any) {
      toast(err?.detail || err?.message || 'Failed to generate PDF report.', 'error')
    } finally {
      setDownloadingPdf(false)
    }
  }

  const ev = evidence.filter((e) => e.caseId === c.id)
  const evIds = new Set(ev.map((e) => e.id))
  const cust = custody.filter((x) => evIds.has(x.evidenceId)).sort((a, b) => b.at.localeCompare(a.at))
  const cn = notes
    .filter((n) => n.caseId === c.id)
    .filter((n) => {
      const q = noteSearch.trim().toLowerCase()
      if (!q) return true
      return n.content.toLowerCase().includes(q) || userName(n.authorId).toLowerCase().includes(q)
    })
    .sort((a, b) => (noteSort === 'newest' ? b.at.localeCompare(a.at) : a.at.localeCompare(b.at)))
  const closed = c.status.toLowerCase() === 'closed'
  const archived = Boolean(c.archivedAt)
  return (
    <>
      <PageHeader title={c.title} description={c.caseNumber || c.id} actions={<>
        <Button onClick={() => void handleDownloadPdf()} disabled={downloadingPdf}>
          <Download size={15} />{downloadingPdf ? 'Generating PDF…' : 'Download PDF Report'}
        </Button>
        {isAdmin && (
          <Button onClick={() => setEdit(true)} disabled={closed} title={closed ? 'Reopen the case before editing.' : undefined}>
            <Pencil size={15} />Edit Case
          </Button>
        )}
        {isAdmin && closed && !archived && (
          <Button
            onClick={() => {
              setArchiveReason('Investigation Completed')
              setCustomArchiveReason('')
              setArchiveError(null)
              setArchiveIssues([])
              setArchiveModalOpen(true)
            }}
          >
            <Archive size={15} />Archive Case
          </Button>
        )}
        {isAdmin && archived && (
          <Button onClick={() => setUnarchiveConfirmOpen(true)}>
            <ArchiveRestore size={15} />Unarchive Case
          </Button>
        )}
        {isAdmin && (closed
          ? (
            <Button
              onClick={() => setConfirm(true)}
              disabled={archived}
              title={archived ? 'Unarchive this case before reopening.' : undefined}
            >
              <RotateCcw size={15} />Reopen Case
            </Button>
          )
          : <Button variant="danger" onClick={() => setConfirm(true)}><Lock size={15} />Close Case</Button>)}
      </>} />
      <Tabs
        value={tab}
        onChange={handleTabChange}
        tabs={[
          { id: 'overview', label: 'Overview', dot: (notifications.unreadCases[c.id] || []).includes('overview') },
          { id: 'evidence', label: 'Evidence', count: resolving ? undefined : ev.length, dot: (notifications.unreadCases[c.id] || []).includes('evidence') },
          { id: 'custody', label: 'Custody History', count: resolving ? undefined : cust.length, dot: (notifications.unreadCases[c.id] || []).includes('custody') },
          { id: 'notes', label: 'Case Notes', count: resolving ? undefined : cn.length, dot: (notifications.unreadCases[c.id] || []).includes('notes') },
        ]}
      />

      {archived ? (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-gold/30 bg-gold/5 px-4 py-2.5 text-xs text-ink">
          <Archive size={13} className="text-gold shrink-0" />
          <span>
            <strong>Archived Case</strong> — This investigation is preserved for historical reference. Evidence, custody records, and reports remain accessible. Unarchive before reopening.
          </span>
        </div>
      ) : closed ? (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-line bg-panel px-4 py-2.5 text-xs text-mute">
          <Lock size={13} className="text-gold shrink-0" />
          <span>
            This case is closed. Editing details, registering evidence, adding notes, changing assignments, and ordinary custody transfers are disabled until an administrator reopens the case. Read-only viewing, verification, recovery, and PDF reports remain available.
          </span>
        </div>
      ) : null}

      {tab === 'overview' && (
        <div className="space-y-4">
          <Card className={`p-5 sm:p-6 ${(notifications.unreadCases[c.id] || []).includes('overview') ? 'border-gold/40' : ''}`}>
            {(notifications.unreadCases[c.id] || []).includes('overview') && (
              <div className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-gold/30 bg-gold/10 px-2.5 py-0.5 text-[11px] font-medium text-gold">
                <span className="h-1.5 w-1.5 rounded-full bg-gold" />
                New case update
              </div>
            )}
            <MetaCard cols={3} items={[
              { label: 'Case Number', value: c.caseNumber || c.id, mono: true },
              { label: 'Status', value: <StatusBadge status={c.status} /> },
              {
                label: 'Assigned Investigators',
                value:
                  c.assignedInvestigators && c.assignedInvestigators.length > 0
                    ? c.assignedInvestigators.map((a) => a.full_name || userName(a.investigator_id)).join(', ')
                    : c.investigatorIds && c.investigatorIds.length > 0
                    ? c.investigatorIds.map((invId) => userName(invId)).join(', ')
                    : userName(c.investigatorId || null),
              },
              { label: 'Created', value: fmtDT(c.created), mono: true },
              { label: 'Last Updated', value: fmtDT(c.updated), mono: true },
              { label: 'Evidence Items', value: ev.length },
            ]} />
            <div className="mt-5 pt-5 border-t border-line">
              <div className="text-xs uppercase tracking-wider text-mute mb-1">Description</div>
              <p className="text-sm leading-relaxed max-w-3xl">{c.description}</p>
            </div>
            {!isAdmin && <p className="text-xs text-mute/70 mt-5">Closing, reopening and reassigning cases is limited to administrators.</p>}
          </Card>

          {archived && (
            <Card className="p-5 sm:p-6">
              <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-gold mb-4">
                <Archive size={13} />
                <span>Archive Information</span>
              </div>
              <MetaCard cols={2} items={[
                { label: 'Archived On', value: c.archivedAt ? fmtDT(c.archivedAt) : '—', mono: true },
                { label: 'Archived By', value: c.archivedByName || userName(c.archivedBy || null) },
                { label: 'Archive Reason', value: c.archiveReason || '—' },
                {
                  label: 'Evidence Integrity Summary',
                  value: c.archiveIntegritySummary?.summary_text || 'Not recorded',
                },
              ]} />
            </Card>
          )}
        </div>
      )}

      {tab === 'evidence' && (
        <>
          <SectionTitle
            action={
              <Button variant="primary" onClick={() => setReg(true)} disabled={closed} title={closed ? 'Reopen the case to register evidence.' : undefined}>
                <FilePlus2 size={16} />Register Evidence
              </Button>
            }
          >
            Linked Evidence
          </SectionTitle>
          <DataTable
            rows={ev}
            rowKey={(e) => e.id}
            pageSize={6}
            loading={resolving}
            skeletonRows={4}
            onRowClick={(e) => nav(`/evidence/${e.id}`)}
            columns={[
              {
                key: 'id',
                header: 'Evidence ID',
                cell: (e) => {
                  const isNew = notifications.unreadCaseEvidence.includes(e.id)
                  return (
                    <span className="inline-flex items-center gap-2">
                      <LinkCell to={`/evidence/${e.id}`}>{e.evidenceNumber || e.id}</LinkCell>
                      {isNew && (
                        <span
                          aria-label="New evidence item"
                          className="inline-flex items-center gap-1 rounded-full border border-gold/30 bg-gold/10 px-2 py-0.5 text-[10px] font-medium text-gold shrink-0"
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-gold" />
                          New
                        </span>
                      )}
                    </span>
                  )
                },
              },
              { key: 'f', header: 'Filename', cell: (e) => <span className="block max-w-[240px] truncate font-medium">{e.filename}</span> },
              { key: 't', header: 'Type', hide: 'md', cell: (e) => e.type },
              { key: 'o', header: 'Collector', hide: 'sm', cell: (e) => userName(e.collectorId) },
            ]}
            empty={<EmptyState title="No evidence registered" description={closed ? 'This case is closed.' : 'Register the first item for this case.'} />}
          />
        </>
      )}

      {tab === 'custody' && (
        <DataTable
          rows={cust}
          rowKey={(r) => r.id}
          pageSize={8}
          loading={resolving}
          skeletonRows={4}
          onRowClick={(r) => nav(`/evidence/${r.evidenceId}`)}
          columns={[
            {
              key: 'e',
              header: 'Evidence',
              cell: (r) => {
                const isNew = notifications.unreadCustody.includes(r.id)
                return (
                  <span className="inline-flex items-center gap-2">
                    <LinkCell to={`/evidence/${r.evidenceId}`}>
                      {r.evidenceNumber || ev.find((item) => item.id === r.evidenceId)?.evidenceNumber || r.evidenceId}
                    </LinkCell>
                    {isNew && (
                      <span
                        aria-label="New custody record"
                        className="inline-flex items-center gap-1 rounded-full border border-gold/30 bg-gold/10 px-2 py-0.5 text-[10px] font-medium text-gold shrink-0"
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-gold" />
                        New
                      </span>
                    )}
                  </span>
                )
              },
            },
            {
              key: 'f',
              header: 'Sender',
              cell: (r) => {
                if (r.fromId) return r.fromName || userName(r.fromId)
                const evItem = ev.find((item) => item.id === r.evidenceId)
                const coll = r.collectorName || (r.collectorId ? userName(r.collectorId) : null) || evItem?.collectorName || (evItem?.collectorId ? userName(evItem.collectorId) : null)
                return <span className="text-mute">{coll ? `Initial collection (${coll})` : 'Initial collection'}</span>
              },
            },
            { key: 't', header: 'Receiver', cell: (r) => r.toName || userName(r.toId) },
            { key: 'at', header: 'Timestamp', hide: 'sm', cell: (r) => <Mono>{fmtDT(r.at)}</Mono> },
            { key: 'r', header: 'Reason', hide: 'md', cell: (r) => r.reason },
          ]}
        />
      )}

      {tab === 'notes' && (
        <div className="grid gap-5 lg:grid-cols-5 items-start">
          <Card className="lg:col-span-2 p-5 h-fit lg:sticky lg:top-6">
            <SectionTitle>Add Note</SectionTitle>
            {closed ? (
              <p className="text-xs text-mute flex items-center gap-1.5">
                <Lock size={12} />Case is closed. Reopen the case before adding notes.
              </p>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault()
                  if (addingNote) return
                  const formatted = toSentenceCase(note.trim())
                  if (!formatted) return toast('Enter a note first', 'error')
                  setAddingNote(true)
                  try {
                    await addNote(c.id, formatted)
                    setNote('')
                    toast('Note added')
                  } catch (err: any) {
                    toast(err?.detail || 'Failed to add note', 'error')
                  } finally {
                    setAddingNote(false)
                  }
                }}
                className="space-y-3"
              >
                <Field label="Note">
                  <Textarea
                    value={note}
                    maxLength={10000}
                    disabled={addingNote}
                    onChange={(e) => setNote(toSentenceCase(e.target.value))}
                    placeholder="Findings, decisions, follow-ups…"
                  />
                </Field>
                <Button type="submit" variant="primary" className="w-full" disabled={addingNote}>
                  {addingNote ? (
                    <>
                      <Loader2 size={15} className="animate-spin" />
                      Adding Note…
                    </>
                  ) : (
                    <>
                      <Send size={15} />
                      Add Note
                    </>
                  )}
                </Button>
              </form>
            )}
          </Card>
          <div className="lg:col-span-3 space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-mute pointer-events-none" />
                <Input
                  value={noteSearch}
                  onChange={(e) => setNoteSearch(e.target.value)}
                  placeholder="Search notes or author…"
                  className="pl-9"
                  aria-label="Search case notes"
                />
              </div>
              <Select
                value={noteSort}
                onChange={(e) => setNoteSort(e.target.value as 'newest' | 'oldest')}
                className="sm:w-44"
                aria-label="Sort case notes"
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
              </Select>
            </div>
            <div className="max-h-[520px] overflow-y-auto pr-1 space-y-3">
              {resolving ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <Card key={`note-skel-${idx}`} className="p-4 flex gap-3">
                    <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex items-center gap-3">
                        <Skeleton className="h-4 w-28" />
                        <Skeleton className="h-3 w-32" />
                      </div>
                      <Skeleton className="h-4 w-full" />
                      <Skeleton className="h-4 w-3/4" />
                    </div>
                  </Card>
                ))
              ) : cn.length === 0 ? (
                <Card>
                  <EmptyState
                    title={noteSearch.trim() ? 'No matching notes' : 'No notes yet'}
                    description={noteSearch.trim() ? 'Try a different search term.' : undefined}
                  />
                </Card>
              ) : (
                cn.map((n) => {
                  const isNew = notifications.unreadNotes.includes(n.id)
                  return (
                    <Card
                      key={n.id}
                      className={`p-4 flex gap-3 ${isNew ? 'border-gold/40 bg-gold/[0.04]' : ''}`}
                    >
                      <span className="h-8 w-8 shrink-0 rounded-full bg-gold/15 text-gold grid place-items-center text-xs font-semibold">{initials(userName(n.authorId))}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="text-sm font-medium">{userName(n.authorId)}</span>
                          <span className="font-mono text-xs text-mute">{fmtDT(n.at)}</span>
                          {isNew && (
                            <span
                              aria-label="New case note"
                              className="inline-flex items-center gap-1 rounded-full border border-gold/30 bg-gold/10 px-2 py-0.5 text-[10px] font-medium text-gold"
                            >
                              <span className="h-1.5 w-1.5 rounded-full bg-gold" />
                              New
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-mute mt-1 leading-relaxed">{n.content}</p>
                      </div>
                    </Card>
                  )
                })
              )}
            </div>
          </div>
        </div>
      )}

      <Modal open={edit} onClose={() => setEdit(false)} title="Edit Case" description={isAdmin ? undefined : 'You can edit the title and description of assigned cases.'}>
        <CaseForm initial={c} adminFields={isAdmin} submitLabel="Save Changes" onCancel={() => setEdit(false)}
          onSubmit={async (v) => { await updateCase(c.id, isAdmin ? v : { title: v.title, description: v.description }); toast('Case updated'); setEdit(false) }} />
      </Modal>
      <RegisterEvidenceModal open={reg} onClose={() => setReg(false)} fixedCaseId={c.id} />
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} danger={!closed} title={closed ? 'Reopen case?' : 'Close case?'}
        message={closed ? `${c.caseNumber || c.id} will return to In Progress.` : `${c.caseNumber || c.id} will be marked Closed. It can be reopened later by an administrator.`}
        confirmLabel={closed ? 'Reopen Case' : 'Close Case'}
        onConfirm={async () => {
          try {
            await updateCase(
              c.id,
              { status: closed ? 'In Progress' : 'Closed' },
              closed ? 'Case reopened (In Progress).' : 'Case closed.',
            )
            await refreshCases(archived ? 'archived' : 'active')
            toast(closed ? 'Case reopened' : 'Case closed')
          } catch (err: any) {
            toast(err?.detail || err?.message || `Failed to ${closed ? 'reopen' : 'close'} case.`, 'error')
            throw err
          }
        }} />
      <Modal
        open={archiveModalOpen}
        onClose={() => {
          if (!archivingCase) setArchiveModalOpen(false)
        }}
        title="Archive Closed Case"
        description={`Verify all registered evidence for ${c.caseNumber || c.id} and retain this case for historical reference.`}
      >
        <div className="space-y-4">
          <Field label="Archive Reason">
            <Select
              value={archiveReason}
              onChange={(e) => {
                setArchiveReason(e.target.value as any)
                setArchiveError(null)
              }}
              disabled={archivingCase}
            >
              <option value="Investigation Completed">Investigation Completed</option>
              <option value="Retained for Future Reference">Retained for Future Reference</option>
              <option value="Administrative Closure">Administrative Closure</option>
              <option value="Other">Other (specify)</option>
            </Select>
          </Field>

          {archiveReason === 'Other' && (
            <Field label="Specify Reason">
              <Input
                value={customArchiveReason}
                maxLength={500}
                onChange={(e) => {
                  setCustomArchiveReason(toSentenceCase(e.target.value))
                  setArchiveError(null)
                }}
                placeholder="Enter reason for archiving this case…"
                disabled={archivingCase}
              />
            </Field>
          )}

          <p className="text-xs text-mute leading-relaxed">
            Before archiving completes, ForensiTrack will verify stored SHA-256 hashes for all registered evidence in this case. If any item is mismatched or unavailable, archiving will be blocked for review.
          </p>

          {archiveError && (
            <div className="rounded-lg border border-bad/40 bg-bad/10 px-3.5 py-2.5 text-xs text-bad space-y-2">
              <div className="flex items-start gap-2 font-medium">
                <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                <span>{archiveError}</span>
              </div>
              {archiveIssues.length > 0 && (
                <ul className="space-y-1 pl-5 list-disc text-ink/90">
                  {archiveIssues.map((issue) => (
                    <li key={issue.evidence_id}>
                      <span className="font-mono">{issue.evidence_number}</span> ({issue.filename}) —{' '}
                      <span className="uppercase font-medium text-bad">{issue.status}</span>: {issue.detail}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button size="sm" onClick={() => setArchiveModalOpen(false)} disabled={archivingCase}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={archivingCase || (archiveReason === 'Other' && !customArchiveReason.trim())}
              onClick={async () => {
                if (archiveReason === 'Other' && !customArchiveReason.trim()) {
                  setArchiveError('Please specify a custom archive reason.')
                  return
                }
                setArchivingCase(true)
                setArchiveError(null)
                setArchiveIssues([])
                try {
                  await archiveCase(c.id, archiveReason, customArchiveReason.trim())
                  await refreshCases('archived')
                  setArchiveModalOpen(false)
                  toast('Case verified and archived')
                } catch (err: any) {
                  setArchiveError(err?.detail || err?.message || 'Failed to archive case.')
                  const issues = err?.data?.detail?.issues
                  if (Array.isArray(issues)) setArchiveIssues(issues)
                } finally {
                  setArchivingCase(false)
                }
              }}
            >
              {archivingCase ? <Loader2 size={13} className="animate-spin" /> : <Archive size={13} />}
              {archivingCase ? 'Verifying & Archiving…' : 'Verify & Archive Case'}
            </Button>
          </div>
        </div>
      </Modal>
      <ConfirmDialog
        open={unarchiveConfirmOpen}
        onClose={() => setUnarchiveConfirmOpen(false)}
        title="Unarchive case?"
        message={`${c.caseNumber || c.id} will return to Active Cases with its Closed status intact. You can reopen it separately afterward.`}
        confirmLabel="Unarchive Case"
        onConfirm={async () => {
          try {
            await unarchiveCase(c.id)
            await refreshCases('active')
            toast('Case unarchived')
          } catch (err: any) {
            toast(err?.detail || err?.message || 'Failed to unarchive case.', 'error')
            throw err
          }
        }}
      />
    </>
  )
}
