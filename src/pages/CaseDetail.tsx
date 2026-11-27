import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { Download, FilePlus2, Loader2, Lock, Pencil, RotateCcw, Search, Send } from 'lucide-react'
import { useApp } from '../store/AppContext'
import { api } from '../services/api'
import { Button, Card, ConfirmDialog, DataTable, EmptyState, Field, Input, LinkCell, MetaCard, Modal, Mono, PageHeader, SectionTitle, Select, StatusBadge, Tabs, Textarea } from '../components/ui'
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
  const { cases, evidence, custody, notes, isAdmin, canAccessCase, userName, updateCase, addNote, refreshCaseDetails, refreshCases, toast } = useApp()
  const requestedTab = params.get('tab')
  const validTabs = ['overview', 'evidence', 'custody', 'notes']
  const [tab, setTab] = useState(requestedTab && validTabs.includes(requestedTab) ? requestedTab : 'overview')

  useEffect(() => {
    if (requestedTab && validTabs.includes(requestedTab)) {
      setTab(requestedTab)
    }
  }, [requestedTab])

  useEffect(() => {
    if (id) {
      void refreshCaseDetails(id)
    }
  }, [id, refreshCaseDetails])
  const [edit, setEdit] = useState(false)
  const [reg, setReg] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [note, setNote] = useState('')
  const [addingNote, setAddingNote] = useState(false)
  const [noteSearch, setNoteSearch] = useState('')
  const [noteSort, setNoteSort] = useState<'newest' | 'oldest'>('newest')
  const [downloadingPdf, setDownloadingPdf] = useState(false)
  const c = cases.find((x) => x.id === id)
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
        {isAdmin && (closed
          ? <Button onClick={() => setConfirm(true)}><RotateCcw size={15} />Reopen Case</Button>
          : <Button variant="danger" onClick={() => setConfirm(true)}><Lock size={15} />Close Case</Button>)}
      </>} />
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'overview', label: 'Overview' },
        { id: 'evidence', label: 'Evidence', count: ev.length },
        { id: 'custody', label: 'Custody History', count: cust.length },
        { id: 'notes', label: 'Case Notes', count: cn.length },
      ]} />

      {closed && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-line bg-panel px-4 py-2.5 text-xs text-mute">
          <Lock size={13} className="text-gold shrink-0" />
          <span>
            This case is closed. Editing details, registering evidence, adding notes, changing assignments, and ordinary custody transfers are disabled until an administrator reopens the case. Read-only viewing, verification, recovery, and PDF reports remain available.
          </span>
        </div>
      )}

      {tab === 'overview' && (
        <Card className="p-5 sm:p-6">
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
            onRowClick={(e) => nav(`/evidence/${e.id}`)}
            columns={[
              { key: 'id', header: 'Evidence ID', cell: (e) => <LinkCell to={`/evidence/${e.id}`}>{e.evidenceNumber || e.id}</LinkCell> },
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
          onRowClick={(r) => nav(`/evidence/${r.evidenceId}`)}
          columns={[
            {
              key: 'e',
              header: 'Evidence',
              cell: (r) => (
                <LinkCell to={`/evidence/${r.evidenceId}`}>
                  {r.evidenceNumber || ev.find((item) => item.id === r.evidenceId)?.evidenceNumber || r.evidenceId}
                </LinkCell>
              ),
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
              {cn.length === 0 && (
                <Card>
                  <EmptyState
                    title={noteSearch.trim() ? 'No matching notes' : 'No notes yet'}
                    description={noteSearch.trim() ? 'Try a different search term.' : undefined}
                  />
                </Card>
              )}
              {cn.map((n) => (
                <Card key={n.id} className="p-4 flex gap-3">
                  <span className="h-8 w-8 shrink-0 rounded-full bg-gold/15 text-gold grid place-items-center text-xs font-semibold">{initials(userName(n.authorId))}</span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-3"><span className="text-sm font-medium">{userName(n.authorId)}</span><span className="font-mono text-xs text-mute">{fmtDT(n.at)}</span></div>
                    <p className="text-sm text-mute mt-1 leading-relaxed">{n.content}</p>
                  </div>
                </Card>
              ))}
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
            await refreshCases()
            toast(closed ? 'Case reopened' : 'Case closed')
          } catch (err: any) {
            toast(err?.detail || err?.message || `Failed to ${closed ? 'reopen' : 'close'} case.`, 'error')
            throw err
          }
        }} />
    </>
  )
}
