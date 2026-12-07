import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { AlertTriangle, Archive, Check, ChevronDown, FileArchive, Loader2, Plus, RefreshCw, Search, X } from 'lucide-react'
import { useApp } from '../store/AppContext'
import { api, getLastServerTime, type CaseItem } from '../services/api'
import { Button, DataTable, Field, FilterSelect, Input, LinkCell, Modal, ModalActions, PageHeader, SearchInput, StatusBadge, Textarea, Mono } from '../components/ui'
import { cn, fmtD } from '../lib/utils'
import type { Case, CaseStatus } from '../lib/types'

const toTitleCase = (v: string) => v.replace(/\b\w/g, (c) => c.toUpperCase())
const toSentenceCase = (v: string) =>
  v.replace(/(^\s*|[.!?]\s+)([a-z])/g, (_, prefix, ch) => prefix + ch.toUpperCase())

export const caseStatuses: { value: string; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'closed', label: 'Closed' },
]

export function CaseForm({
  initial,
  adminFields,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: Case
  adminFields: boolean
  submitLabel: string
  onSubmit: (v: { case_number?: string; title: string; description: string; investigatorId?: string; investigatorIds?: string[]; status?: CaseStatus }) => Promise<void>
  onCancel: () => void
}) {
  const { users, cases } = useApp()
  const initialInvIds = useMemo(
    () =>
      initial?.investigatorIds?.length
        ? initial.investigatorIds
        : initial?.investigatorId
        ? [initial.investigatorId]
        : [],
    [initial],
  )
  const investigators = useMemo(
    () => users.filter((u) => u.role === 'investigator' && (u.status === 'Active' || initialInvIds.includes(u.id))),
    [users, initialInvIds],
  )
  const activeCountByInv = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const c of cases) {
      const s = c.status.toLowerCase()
      if (s === 'open' || s === 'in_progress') {
        const ids = c.investigatorIds?.length ? c.investigatorIds : c.investigatorId ? [c.investigatorId] : []
        for (const invId of ids) {
          counts[invId] = (counts[invId] || 0) + 1
        }
      }
    }
    return counts
  }, [cases])

  const [caseNumber, setCaseNumber] = useState(initial?.caseNumber || '')
  useEffect(() => {
    if (initial || !adminFields) return
    let active = true
    api.cases
      .getNextNumber()
      .then((res) => {
        if (active && res?.next_case_number) {
          setCaseNumber(res.next_case_number)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [initial, adminFields])
  const [title, setTitle] = useState(initial?.title ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [investigatorIds, setInvIds] = useState<string[]>(initialInvIds)
  const [invSearch, setInvSearch] = useState('')
  const [invOpen, setInvOpen] = useState(false)
  const invBoxRef = useRef<HTMLDivElement>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!invOpen) return
    const handleClickOutside = (e: MouseEvent) => {
      if (invBoxRef.current && !invBoxRef.current.contains(e.target as Node)) {
        setInvOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [invOpen])

  const selectedInvs = investigators.filter((u) => investigatorIds.includes(u.id))
  const filteredInvestigators = useMemo(() => {
    const q = invSearch.trim().toLowerCase()
    if (!q) return investigators
    return investigators.filter((u) => u.name.toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q))
  }, [investigators, invSearch])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const er: Record<string, string> = {}
    if (initial && !caseNumber.trim()) er.caseNumber = 'Case number is required'
    if (!title.trim()) er.title = 'Case title is required'
    if (!description.trim()) er.description = 'Description is required'
    setErrors(er)
    if (Object.keys(er).length) return

    try {
      setSubmitting(true)
      await onSubmit({
        case_number: initial ? caseNumber.trim() : undefined,
        title: title.trim(),
        description: description.trim(),
        investigatorId: investigatorIds[0] || undefined,
        investigatorIds,
        status: initial ? initial.status : 'open',
      })
    } catch (err: any) {
      setErrors({ form: err.detail || err.message || 'Failed to save case' })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5 py-1">
      {errors.form && (
        <div className="p-3 rounded-lg border border-bad/30 bg-bad/10 text-bad text-xs">
          {errors.form}
        </div>
      )}

      {adminFields && (
        <Field label="Case Number" error={errors.caseNumber}>
          <Input
            value={caseNumber || 'Auto-assigned on create'}
            maxLength={50}
            readOnly
            disabled
            tabIndex={-1}
            className="font-mono cursor-default"
          />
        </Field>
      )}

      <Field label="Case Title" error={errors.title}>
        <Input
          value={title}
          maxLength={200}
          onChange={(e) => setTitle(toTitleCase(e.target.value))}
          placeholder="e.g. Insider Data Exfiltration"
          disabled={submitting}
        />
      </Field>

      <Field label="Description" error={errors.description}>
        <Textarea
          rows={4}
          value={description}
          maxLength={5000}
          onChange={(e) => setDescription(toSentenceCase(e.target.value))}
          placeholder="Detailed scope and context of the investigation…"
          disabled={submitting}
        />
      </Field>

      {adminFields && (
        <div ref={invBoxRef} className="relative">
          <span className="block text-xs font-medium text-mute mb-1.5">Assigned Investigators</span>
          {selectedInvs.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-2">
              {selectedInvs.map((u) => (
                <span
                  key={u.id}
                  className="inline-flex items-center gap-1.5 rounded-md border border-gold/30 bg-gold/10 px-2 py-1 text-xs text-gold"
                >
                  <span>{u.name}</span>
                  {!submitting && (
                    <button
                      type="button"
                      onClick={() => setInvIds((prev) => prev.filter((id) => id !== u.id))}
                      aria-label={`Remove ${u.name}`}
                      className="hover:text-ink"
                    >
                      <X size={12} />
                    </button>
                  )}
                </span>
              ))}
            </div>
          )}
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-mute pointer-events-none" />
            <Input
              value={invSearch}
              onFocus={() => setInvOpen(true)}
              onChange={(e) => {
                setInvSearch(e.target.value)
                if (!invOpen) setInvOpen(true)
              }}
              placeholder="Search investigators by name or email…"
              className="pl-9 pr-14"
              maxLength={150}
              disabled={submitting}
            />
            <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
              {investigatorIds.length > 0 && !submitting && (
                <button
                  type="button"
                  onClick={() => {
                    setInvIds([])
                    setInvSearch('')
                  }}
                  aria-label="Clear investigators"
                  className="p-1 text-mute hover:text-ink rounded"
                >
                  <X size={14} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setInvOpen((o) => !o)}
                aria-label="Toggle investigator list"
                className="p-1 text-mute hover:text-ink rounded"
                disabled={submitting}
              >
                <ChevronDown size={15} className={cn('transition-transform', invOpen && 'rotate-180')} />
              </button>
            </div>
          </div>

          {invOpen && (
            <div className="absolute z-30 mt-1 w-full rounded-lg border border-line bg-panel shadow-2xl max-h-56 overflow-y-auto py-1">
              {filteredInvestigators.length === 0 ? (
                <div className="px-3 py-3 text-xs text-mute text-center">No matching investigators found</div>
              ) : (
                filteredInvestigators.map((u) => {
                  const count = activeCountByInv[u.id] || 0
                  const isSelected = investigatorIds.includes(u.id)
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        setInvIds((prev) =>
                          prev.includes(u.id) ? prev.filter((id) => id !== u.id) : [...prev, u.id],
                        )
                      }}
                      className={cn(
                        'w-full flex items-center justify-between gap-3 px-3 py-2 text-sm text-left hover:bg-surface transition-colors',
                        isSelected && 'text-gold bg-gold/5',
                      )}
                    >
                      <span className="truncate font-medium">{u.name}</span>
                      <span className="flex items-center gap-2 shrink-0 text-xs text-mute">
                        <span>{count} {count === 1 ? 'open/in-progress case' : 'open/in-progress cases'}</span>
                        {isSelected && <Check size={14} className="text-gold" />}
                      </span>
                    </button>
                  )
                })
              )}
            </div>
          )}
          {errors.investigatorId && <span className="block text-xs text-bad mt-1">{errors.investigatorId}</span>}
        </div>
      )}

      <ModalActions>
        <Button type="button" onClick={onCancel} disabled={submitting}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={submitting} className="flex items-center gap-2">
          {submitting && <Loader2 size={14} className="animate-spin" />}
          {submitting ? 'Saving…' : submitLabel}
        </Button>
      </ModalActions>
    </form>
  )
}

export default function Cases() {
  const { isAdmin, visibleCases, loadingCases, refreshCases, refreshAudit, notifications, refreshNotifications, markNotificationRead, createCase, toast } = useApp()
  const nav = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const statusParam = searchParams.get('status') || ''
  const qParam = searchParams.get('q') || ''
  const viewParam: 'active' | 'archived' = searchParams.get('view') === 'archived' ? 'archived' : 'active'

  const [archiveView, setArchiveView] = useState<'active' | 'archived'>(viewParam)
  const [archivedCases, setArchivedCases] = useState<Case[]>([])
  const [loadingArchived, setLoadingArchived] = useState(false)
  const [q, setQ] = useState(qParam)
  const [status, setStatus] = useState(statusParam)
  const [open, setOpen] = useState(false)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulkScope, setBulkScope] = useState<'all' | 'selected'>('all')
  const [bulkFormat, setBulkFormat] = useState<'pdf' | 'zip'>('pdf')
  const [bulkIncludeArchived, setBulkIncludeArchived] = useState(false)
  const [bulkSelectedIds, setBulkSelectedIds] = useState<Set<string>>(() => new Set())
  const [bulkCaseSearch, setBulkCaseSearch] = useState('')
  const [bulkAllCases, setBulkAllCases] = useState<Case[]>([])
  const [loadingBulkCases, setLoadingBulkCases] = useState(false)
  const [bulkLoading, setBulkLoading] = useState(false)
  const [bulkError, setBulkError] = useState<string | null>(null)

  // Sync state if search params change externally (e.g. navigation)
  useEffect(() => {
    setStatus(searchParams.get('status') || '')
    setQ(searchParams.get('q') || '')
    setArchiveView(searchParams.get('view') === 'archived' ? 'archived' : 'active')
  }, [searchParams])

  const loadArchivedCases = useCallback(async (): Promise<boolean> => {
    try {
      setLoadingArchived(true)
      const res = await api.cases.list({ archive_filter: 'archived', limit: 100 })
      const mapped: Case[] = (res.items || []).map((item: CaseItem) => {
        const assignedList = item.assigned_investigators || []
        const invIds = assignedList.length > 0
          ? assignedList.map((a) => a.investigator_id)
          : item.investigator_id
          ? [item.investigator_id]
          : []
        return {
          id: item.id,
          caseNumber: item.case_number,
          title: item.title,
          description: item.description || '',
          status: item.status as CaseStatus,
          archivedAt: item.archived_at ?? null,
          archivedBy: item.archived_by ?? null,
          archivedByName: item.archived_by_name ?? null,
          archiveReason: item.archive_reason ?? null,
          archiveIntegritySummary: item.archive_integrity_summary ?? null,
          investigatorId: invIds[0],
          investigatorIds: invIds,
          assignedInvestigators: assignedList,
          created: item.created_at,
          updated: item.updated_at,
        }
      })
      setArchivedCases(mapped)
      return true
    } catch (err: any) {
      toast(err?.detail || err?.message || 'Failed to retrieve archived cases', 'error')
      return false
    } finally {
      setLoadingArchived(false)
    }
  }, [toast])

  useEffect(() => {
    let active = true
    const load = archiveView === 'archived' ? loadArchivedCases : () => refreshCases('active')
    void (async () => {
      const ok = await load()
      const watermark = getLastServerTime()
      if (active && ok) void markNotificationRead('cases', undefined, undefined, watermark)
    })()
    return () => {
      active = false
    }
  }, [archiveView, refreshCases, loadArchivedCases, markNotificationRead])

  const handleViewChange = (nextView: 'active' | 'archived') => {
    setArchiveView(nextView)
    if (nextView === 'archived') {
      setStatus('')
    }
    setSearchParams((prev) => {
      const p = new URLSearchParams(prev)
      if (nextView === 'archived') {
        p.set('view', 'archived')
        p.delete('status')
      } else {
        p.delete('view')
      }
      return p
    }, { replace: true })
  }

  const handleStatusChange = (newStatus: string) => {
    setStatus(newStatus)
    setSearchParams((prev) => {
      const p = new URLSearchParams(prev)
      if (newStatus) p.set('status', newStatus)
      else p.delete('status')
      return p
    }, { replace: true })
  }

  const handleQueryChange = (newQ: string) => {
    setQ(newQ)
    setSearchParams((prev) => {
      const p = new URLSearchParams(prev)
      if (newQ) p.set('q', newQ)
      else p.delete('q')
      return p
    }, { replace: true })
  }

  const sourceCases = archiveView === 'archived' ? archivedCases : visibleCases
  const rows = useMemo(() => {
    return sourceCases
      .filter((c) => {
        const matchesStatus =
          archiveView === 'archived' || !status
            ? true
            : status === 'open_all'
            ? c.status.toLowerCase() === 'open' || c.status.toLowerCase() === 'in_progress'
            : c.status.toLowerCase() === status.toLowerCase()
        const query = q.toLowerCase()
        const matchesQuery =
          !q ||
          (c.caseNumber || '').toLowerCase().includes(query) ||
          c.title.toLowerCase().includes(query) ||
          c.id.toLowerCase().includes(query)
        return matchesStatus && matchesQuery
      })
      .sort((a, b) => b.created.localeCompare(a.created))
  }, [sourceCases, q, status, archiveView])

  const loadBulkCaseOptions = useCallback(async () => {
    try {
      setLoadingBulkCases(true)
      const res = await api.cases.list({ archive_filter: 'all', limit: 100 })
      const mapped: Case[] = (res.items || []).map((item: CaseItem) => ({
        id: item.id,
        caseNumber: item.case_number,
        title: item.title,
        description: item.description || '',
        status: item.status as CaseStatus,
        archivedAt: item.archived_at ?? null,
        archivedBy: item.archived_by ?? null,
        created: item.created_at,
        updated: item.updated_at,
      }))
      setBulkAllCases(mapped)
    } catch {
      setBulkAllCases(visibleCases)
    } finally {
      setLoadingBulkCases(false)
    }
  }, [visibleCases])

  const eligibleBulkCases = useMemo(() => {
    const qLower = bulkCaseSearch.trim().toLowerCase()
    return bulkAllCases.filter((c) => {
      if (!bulkIncludeArchived && c.archivedAt) return false
      if (!qLower) return true
      return (
        (c.caseNumber || '').toLowerCase().includes(qLower) ||
        c.title.toLowerCase().includes(qLower)
      )
    })
  }, [bulkAllCases, bulkIncludeArchived, bulkCaseSearch])

  const toggleBulkCase = (id: string) => {
    setBulkSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
    setBulkError(null)
  }

  const handleBulkGenerate = async () => {
    if (bulkScope === 'selected' && bulkSelectedIds.size === 0) {
      setBulkError('Select at least one case to generate reports.')
      return
    }
    setBulkLoading(true)
    setBulkError(null)
    try {
      const blob = await api.reports.getBulkCasesReport({
        scope: bulkScope,
        case_ids: bulkScope === 'selected' ? Array.from(bulkSelectedIds) : [],
        include_archived: bulkIncludeArchived,
        status:
          bulkScope === 'all' && archiveView === 'active' && status && status !== 'open_all'
            ? (status as 'open' | 'in_progress' | 'closed')
            : null,
        output_format: bulkFormat,
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      const todayStamp = new Date().toISOString().slice(0, 10)
      a.href = url
      a.download =
        bulkFormat === 'pdf'
          ? `ForensiTrack_Bulk_Case_Report_${todayStamp}.pdf`
          : `ForensiTrack_Case_Reports_${todayStamp}.zip`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      setBulkOpen(false)
      toast(bulkFormat === 'pdf' ? 'Bulk case report PDF downloaded' : 'Bulk case reports ZIP downloaded')
      void refreshAudit()
    } catch (err: any) {
      setBulkError(err?.detail || err?.message || 'Failed to generate bulk case reports.')
    } finally {
      setBulkLoading(false)
    }
  }

  return (
    <>
      <PageHeader
        title={isAdmin ? 'Case Management' : 'My Cases'}
        description={isAdmin ? 'Create, assign and track every investigation.' : 'Investigations assigned to you.'}
        actions={
          isAdmin ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  setBulkScope('all')
                  setBulkFormat('pdf')
                  setBulkIncludeArchived(false)
                  setBulkSelectedIds(new Set())
                  setBulkCaseSearch('')
                  setBulkError(null)
                  setBulkOpen(true)
                  void loadBulkCaseOptions()
                }}
              >
                <FileArchive size={16} />
                Generate Bulk Reports
              </Button>
              <Button variant="primary" onClick={() => setOpen(true)}>
                <Plus size={16} />
                Create Case
              </Button>
            </div>
          ) : undefined
        }
      />

      <div className="flex justify-end mb-4">
        <div
          role="tablist"
          aria-label="Case archive view"
          className="inline-flex items-center rounded-lg border border-line bg-surface p-1 gap-1"
        >
          {(
            [
              { value: 'active', label: 'Active Cases' },
              { value: 'archived', label: 'Archived Cases' },
            ] as const
          ).map((tab) => {
            const active = archiveView === tab.value
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleViewChange(tab.value)}
                className={cn(
                  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer',
                  active
                    ? 'bg-gold/15 text-gold border border-gold/40'
                    : 'text-mute hover:text-ink hover:bg-panel border border-transparent'
                )}
              >
                {tab.value === 'archived' && <Archive size={13} />}
                {tab.label}
              </button>
            )
          })}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <SearchInput className="flex-1" value={q} onChange={handleQueryChange} placeholder="Search by case number, title or ID…" />
        {archiveView === 'active' && (
          <FilterSelect label="All statuses" value={status} onChange={handleStatusChange} options={caseStatuses} />
        )}
      </div>

      <DataTable
        loading={archiveView === 'archived' ? loadingArchived : loadingCases}
        skeletonRows={5}
        rows={rows}
        rowKey={(c) => c.id}
        onRowClick={(c) => nav(`/cases/${c.id}`)}
        columns={[
          {
            key: 'id',
            header: 'Case Number',
            cell: (c) => {
              const hasUnread = (notifications.unreadCases[c.id] || []).length > 0
              return (
                <span className="inline-flex items-center gap-2">
                  <LinkCell to={`/cases/${c.id}`}>{c.caseNumber || c.id}</LinkCell>
                  {hasUnread && (
                    <span
                      aria-label="Unread case updates"
                      title="Unread updates"
                      className="h-2 w-2 rounded-full bg-gold shrink-0"
                    />
                  )}
                </span>
              )
            },
          },
          {
            key: 't',
            header: 'Case Title',
            cell: (c) => <span className="block max-w-[320px] font-medium">{c.title}</span>,
          },
          {
            key: 's',
            header: 'Status',
            cell: (c) => <StatusBadge status={c.status} />,
          },
          {
            key: 'd',
            header: 'Date Created',
            hide: 'lg',
            cell: (c) => <Mono>{fmtD(c.created)}</Mono>,
          },
        ]}
      />

      <Modal open={open} onClose={() => setOpen(false)} title="Create Case" description="Record a new forensic investigation case in the database.">
        <CaseForm
          adminFields
          submitLabel="Create Case"
          onCancel={() => setOpen(false)}
          onSubmit={async (v) => {
            const c = await createCase(v)
            toast(`Case ${c.caseNumber || c.id} created successfully`)
            setOpen(false)
          }}
        />
      </Modal>

      {isAdmin && (
        <Modal
          open={bulkOpen}
          onClose={() => {
            if (!bulkLoading) setBulkOpen(false)
          }}
          title="Generate Bulk Case Reports"
          description="Download case reports as a single combined PDF or a ZIP of separate PDFs."
        >
          <div className="space-y-4">
            <div>
              <div className="text-xs font-medium uppercase tracking-wider text-mute mb-2">
                Output Format
              </div>
              <div className="space-y-2 rounded-lg border border-line bg-well/40 p-3">
                <label className="flex items-start gap-2.5 text-sm text-ink cursor-pointer">
                  <input
                    type="radio"
                    name="bulk-format"
                    checked={bulkFormat === 'pdf'}
                    onChange={() => {
                      setBulkFormat('pdf')
                      setBulkError(null)
                    }}
                    disabled={bulkLoading}
                    className="mt-0.5 accent-[#d4af37]"
                  />
                  <span>
                    <span className="font-medium">Combined PDF (Single File)</span>
                    <span className="block text-xs text-mute">
                      Merge all included case reports into one continuous PDF document.
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-2.5 text-sm text-ink cursor-pointer">
                  <input
                    type="radio"
                    name="bulk-format"
                    checked={bulkFormat === 'zip'}
                    onChange={() => {
                      setBulkFormat('zip')
                      setBulkError(null)
                    }}
                    disabled={bulkLoading}
                    className="mt-0.5 accent-[#d4af37]"
                  />
                  <span>
                    <span className="font-medium">Separate PDFs (ZIP Archive)</span>
                    <span className="block text-xs text-mute">
                      Download one individual PDF file per case inside a ZIP archive.
                    </span>
                  </span>
                </label>
              </div>
            </div>

            <div>
              <div className="text-xs font-medium uppercase tracking-wider text-mute mb-2">
                Report Scope
              </div>
              <div className="space-y-2 rounded-lg border border-line bg-well/40 p-3">
                <label className="flex items-start gap-2.5 text-sm text-ink cursor-pointer">
                  <input
                    type="radio"
                    name="bulk-scope"
                    checked={bulkScope === 'all'}
                    onChange={() => {
                      setBulkScope('all')
                      setBulkError(null)
                    }}
                    disabled={bulkLoading}
                    className="mt-0.5 accent-[#d4af37]"
                  />
                  <span>
                    <span className="font-medium">All Cases</span>
                    <span className="block text-xs text-mute">
                      {archiveView === 'active' && status && status !== 'open_all'
                        ? `All eligible cases matching status filter (${status.replace('_', ' ')}).`
                        : 'All eligible cases across the system.'}
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-2.5 text-sm text-ink cursor-pointer">
                  <input
                    type="radio"
                    name="bulk-scope"
                    checked={bulkScope === 'selected'}
                    onChange={() => {
                      setBulkScope('selected')
                      setBulkError(null)
                    }}
                    disabled={bulkLoading}
                    className="mt-0.5 accent-[#d4af37]"
                  />
                  <span>
                    <span className="font-medium">
                      Selected Cases ({bulkSelectedIds.size} selected)
                    </span>
                    <span className="block text-xs text-mute">
                      Choose specific cases below to include in the ZIP archive.
                    </span>
                  </span>
                </label>
              </div>
            </div>

            {bulkScope === 'selected' && (
              <div className="space-y-2 rounded-lg border border-line bg-surface p-3">
                <div className="flex items-center justify-between gap-2">
                  <Input
                    value={bulkCaseSearch}
                    onChange={(e) => setBulkCaseSearch(e.target.value)}
                    placeholder="Filter cases by number or title…"
                    className="h-8 text-xs"
                    disabled={bulkLoading}
                  />
                  {bulkSelectedIds.size > 0 && (
                    <button
                      type="button"
                      onClick={() => setBulkSelectedIds(new Set())}
                      className="text-xs text-mute hover:text-ink underline shrink-0 cursor-pointer"
                    >
                      Clear ({bulkSelectedIds.size})
                    </button>
                  )}
                </div>
                <div className="max-h-44 overflow-y-auto divide-y divide-line/60 rounded border border-line bg-well/40">
                  {loadingBulkCases ? (
                    <div className="p-3 text-xs text-mute flex items-center gap-2">
                      <Loader2 size={13} className="animate-spin" />
                      Loading cases…
                    </div>
                  ) : eligibleBulkCases.length === 0 ? (
                    <div className="p-3 text-xs text-mute">No matching cases available.</div>
                  ) : (
                    eligibleBulkCases.map((c) => (
                      <label
                        key={c.id}
                        className="flex items-center justify-between gap-3 px-3 py-2 text-xs hover:bg-panel cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={bulkSelectedIds.has(c.id)}
                            onChange={() => toggleBulkCase(c.id)}
                            disabled={bulkLoading}
                            className="accent-[#d4af37]"
                          />
                          <span className="font-mono text-gold shrink-0">{c.caseNumber || c.id}</span>
                          <span className="truncate text-ink">{c.title}</span>
                        </span>
                        <span className="text-[11px] text-mute shrink-0">
                          {c.archivedAt ? 'Archived' : c.status.replace('_', ' ')}
                        </span>
                      </label>
                    ))
                  )}
                </div>
              </div>
            )}

            <label className="flex items-start gap-2.5 text-sm text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={bulkIncludeArchived}
                onChange={(e) => {
                  const checked = e.target.checked
                  setBulkIncludeArchived(checked)
                  if (!checked) {
                    const archivedSet = new Set(bulkAllCases.filter((c) => c.archivedAt).map((c) => c.id))
                    setBulkSelectedIds((prev) => {
                      const next = new Set(prev)
                      archivedSet.forEach((id) => next.delete(id))
                      return next
                    })
                  }
                  setBulkError(null)
                }}
                disabled={bulkLoading}
                className="mt-0.5 accent-[#d4af37]"
              />
              <span>
                <span className="font-medium">Include Archived Cases</span>
                <span className="block text-xs text-mute">
                  When unchecked, only non-archived cases (Open, In Progress, Closed) are included.
                </span>
              </span>
            </label>

            <div className="rounded-lg border border-line bg-surface/60 px-3.5 py-2 text-xs text-mute">
              Maximum <strong className="text-ink">25 case reports per export</strong>.
            </div>

            {bulkError && (
              <div className="flex items-start gap-2 rounded-lg border border-bad/40 bg-bad/10 px-3.5 py-2.5 text-xs text-bad">
                <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                <span>{bulkError}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button size="sm" onClick={() => setBulkOpen(false)} disabled={bulkLoading}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={bulkLoading || (bulkScope === 'selected' && bulkSelectedIds.size === 0)}
                onClick={() => void handleBulkGenerate()}
              >
                {bulkLoading ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <FileArchive size={13} />
                )}
                {bulkLoading
                  ? 'Generating Reports…'
                  : bulkFormat === 'pdf'
                  ? 'Generate PDF'
                  : 'Generate ZIP'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
