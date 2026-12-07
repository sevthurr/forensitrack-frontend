import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AuditEntry, Case, CaseStatus, CustodyRecord, Evidence, EvidenceRecovery, Note, Role, User, Verification } from '../lib/types'
import { checkUserChange } from '../lib/userRules'
import { api, type CaseItem, type EvidenceItem } from '../services/api'
import { supabase } from '../lib/supabase'

export interface Toast {
  id: number
  message: string
  tone: 'success' | 'error' | 'info'
}

interface Perm {
  ok: boolean
  reason: string
}

interface RegisterInput {
  caseId: string
  file: File
  hash: string
  description: string
  source: string
  collectorId: string
  collectedAt: string
}

interface Ctx {
  users: User[]
  cases: Case[]
  evidence: Evidence[]
  custody: CustodyRecord[]
  verifications: Verification[]
  recoveries: EvidenceRecovery[]
  notes: Note[]
  audit: AuditEntry[]
  me: User | null
  aal: 'aal1' | 'aal2' | null
  hasVerifiedMfa: boolean
  isAdmin: boolean
  loadingAuth: boolean
  loadingCases: boolean
  loadingUsers: boolean
  loadingEvidence: boolean
  login: (email: string, password: string) => Promise<{ ok: boolean; error?: string; nextStep?: 'mfa-setup' | 'mfa-verify' | 'dashboard' }>
  completeMfaLogin: (action: 'enroll' | 'verify') => Promise<void>
  logout: () => Promise<void>
  refreshCases: (archiveFilter?: 'active' | 'archived' | 'all') => Promise<boolean>
  refreshUsers: () => Promise<void>
  refreshEvidence: () => Promise<boolean>
  refreshAudit: () => Promise<void>
  notifications: {
    cases: boolean
    evidence: boolean
    unreadCases: Record<string, ('overview' | 'evidence' | 'custody' | 'notes')[]>
    unreadEvidence: string[]
    unreadCaseEvidence: string[]
    unreadCustody: string[]
    unreadNotes: string[]
  }
  refreshNotifications: () => Promise<string | undefined>
  markNotificationRead: (
    section: 'cases' | 'evidence',
    entityId?: string,
    tab?: 'overview' | 'evidence' | 'custody' | 'notes',
    readUpTo?: string
  ) => Promise<void>
  refreshEvidenceCustody: (evidenceId: string) => Promise<void>
  refreshEvidenceVerifications: (evidenceId: string) => Promise<void>
  refreshEvidenceRecoveries: (evidenceId: string) => Promise<void>
  refreshCaseDetails: (caseId: string) => Promise<boolean>
  user: (id: string | null) => User | undefined
  userName: (id: string | null) => string
  canAccessCase: (caseId: string) => boolean
  visibleCases: Case[]
  visibleEvidence: Evidence[]
  visibleAudit: AuditEntry[]
  createCase: (c: { case_number?: string; title: string; description: string; investigatorId?: string; investigatorIds?: string[]; status?: CaseStatus }) => Promise<Case>
  updateCase: (id: string, patch: Partial<Case>, detail?: string) => Promise<void>
  archiveCase: (
    id: string,
    reason: 'Investigation Completed' | 'Retained for Future Reference' | 'Administrative Closure' | 'Other',
    customReason?: string
  ) => Promise<Case>
  unarchiveCase: (id: string) => Promise<Case>
  addNote: (caseId: string, content: string) => Promise<void>
  registerEvidence: (i: RegisterInput) => Promise<Evidence>
  verifyEvidence: (evidenceId: string, method: Verification['method'], file?: File) => Promise<Verification>
  initializeEvidenceArchive: (evidenceId: string, localFile?: File) => Promise<Evidence>
  recoverEvidence: (evidenceId: string, method: 'protected_backup' | 'local_original', reason: string, localFile?: File) => Promise<EvidenceRecovery>
  getEvidenceFile: (evidenceId: string) => File | undefined
  logEvidenceAccess: (evidenceId: string, kind: 'viewed' | 'downloaded') => void
  transferPermission: (e: Evidence) => Perm
  transferCustody: (evidenceId: string, toId: string, reason: string, remarks: string) => Promise<void>
  saveUser: (u: Partial<User> & { name: string; email: string; role: Role; status: User['status'] }) => Promise<{ ok: boolean; error?: string }>
  resendInvite: (userId: string) => Promise<{ ok: boolean; error?: string }>
  resetUserMfa: (userId: string) => Promise<{ ok: boolean; error?: string }>
  setupPassword: (password: string, confirmPassword: string) => Promise<void>
  renameMe: (name: string, email?: string) => Promise<void>
  toasts: Toast[]
  toast: (message: string, tone?: Toast['tone']) => void
  dismissToast: (id: number) => void
}

const g = globalThis as { __forensiTrackCtx?: React.Context<Ctx | null> }
const AppCtx = (g.__forensiTrackCtx ??= createContext<Ctx | null>(null))
export const useApp = () => {
  const c = useContext(AppCtx)
  if (!c) throw new Error('useApp outside provider')
  return c
}

let uid = 1

function mapCaseItem(item: CaseItem): Case {
  const assignedList = (item.assigned_investigators || []).map((a) => ({
    investigator_id: a.investigator_id,
    full_name: a.full_name,
  }))
  const invIds = assignedList.length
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
}

function normalizeFileType(mime?: string | null): Evidence['type'] {
  if (!mime) return 'Other'
  if (mime === 'Image' || mime === 'Document' || mime === 'Video' || mime === 'Audio' || mime === 'Other') return mime
  const lower = mime.toLowerCase()
  if (lower.startsWith('image/') || lower.includes('image')) return 'Image'
  if (lower.startsWith('video/') || lower.includes('video')) return 'Video'
  if (lower.startsWith('audio/') || lower.includes('audio')) return 'Audio'
  if (lower.includes('pdf') || lower.startsWith('text/') || lower.includes('document') || lower.includes('word') || lower.includes('msword') || lower.includes('officedocument')) return 'Document'
  return 'Other'
}

function mapEvidenceItem(res: EvidenceItem): Evidence {
  const rawDesc = res.source_description || ''
  const sepIdx = rawDesc.indexOf(' — ')
  const source = sepIdx !== -1 ? rawDesc.slice(0, sepIdx) : rawDesc
  const description = sepIdx !== -1 ? rawDesc.slice(sepIdx + 3) : ''

  return {
    id: res.id,
    caseId: res.case_id,
    evidenceNumber: res.evidence_number,
    filename: res.original_filename,
    type: normalizeFileType(res.file_type),
    size: res.file_size ?? 0,
    storagePath: res.storage_path,
    activeStoragePath: res.active_storage_path ?? res.storage_path,
    archiveStoragePath: res.archive_storage_path ?? null,
    hasArchive: Boolean(res.has_archive ?? res.archive_storage_path),
    isRecovered: Boolean(res.is_recovered ?? (res.active_storage_path && res.active_storage_path !== res.storage_path)),
    description,
    source,
    collectorId: res.collected_by,
    collectorName: res.collected_by_name ?? null,
    collectedAt: res.collected_at,
    registeredAt: res.created_at,
    registeredById: res.registered_by,
    registeredByName: res.registered_by_name ?? null,
    initialCustodianId: res.initial_custodian ?? null,
    initialCustodianName: res.initial_custodian_name ?? null,
    custodianId: res.current_custodian,
    custodianName: res.current_custodian_name ?? null,
    hash: res.sha256_hash,
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [users, setUsers] = useState<User[]>([])
  const [cases, setCases] = useState<Case[]>([])
  const [evidence, setEvidence] = useState<Evidence[]>([])
  const [custody, setCustody] = useState<CustodyRecord[]>([])
  const [verifications, setVerifications] = useState<Verification[]>([])
  const [recoveries, setRecoveries] = useState<EvidenceRecovery[]>([])
  const [notes, setNotes] = useState<Note[]>([])
  const evidenceRef = useRef(evidence)
  evidenceRef.current = evidence
  const custodyRef = useRef(custody)
  custodyRef.current = custody
  const notesRef = useRef(notes)
  notesRef.current = notes
  const [audit, setAudit] = useState<AuditEntry[]>([])
  const [files] = useState<Record<string, File>>({})
  const [me, setMe] = useState<User | null>(null)
  const [aal, setAal] = useState<'aal1' | 'aal2' | null>(null)
  const [hasVerifiedMfa, setHasVerifiedMfa] = useState(false)
  const [loadingAuth, setLoadingAuth] = useState(true)
  const [loadingCases, setLoadingCases] = useState(false)
  const [loadingUsers, setLoadingUsers] = useState(false)
  const [loadingEvidence, setLoadingEvidence] = useState(false)
  const [notifications, setNotifications] = useState<{
    cases: boolean
    evidence: boolean
    unreadCases: Record<string, ('overview' | 'evidence' | 'custody' | 'notes')[]>
    unreadEvidence: string[]
    unreadCaseEvidence: string[]
    unreadCustody: string[]
    unreadNotes: string[]
  }>({
    cases: false,
    evidence: false,
    unreadCases: {},
    unreadEvidence: [],
    unreadCaseEvidence: [],
    unreadCustody: [],
    unreadNotes: [],
  })
  const [toasts, setToasts] = useState<Toast[]>([])
  const isLoggingIn = useRef(false)

  const isAdmin = me?.role === 'admin'

  const toast = useCallback((message: string, tone: Toast['tone'] = 'success') => {
    const id = uid++
    setToasts((t) => [...t, { id, message, tone }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200)
  }, [])
  const dismissToast = (id: number) => setToasts((t) => t.filter((x) => x.id !== id))

  const user = (id: string | null) => users.find((u) => u.id === id)
  const userName = (id: string | null) => {
    if (!id) return 'None'
    if (me && me.id === id) return me.name
    return user(id)?.name ?? id
  }

  const canAccessCase = (caseId: string) => {
    if (!me) return false
    if (isAdmin) return true
    return cases.some((c) => c.id === caseId)
  }

  const visibleCases = cases
  const visibleEvidence = evidence
  const visibleAudit = audit

  // Fetch real cases from FastAPI
  const refreshCases = useCallback(async (archiveFilter: 'active' | 'archived' | 'all' = 'active'): Promise<boolean> => {
    try {
      setLoadingCases(true)
      const res = await api.cases.list({ archive_filter: archiveFilter })
      const formatted = (res.items || []).map(mapCaseItem)
      setCases(formatted)
      return true
    } catch (err: any) {
      console.error('Failed to load cases:', err)
      toast(err.detail || 'Failed to retrieve cases from backend', 'error')
      return false
    } finally {
      setLoadingCases(false)
    }
  }, [toast])

  // Fetch real users from FastAPI (administrators can list all users; investigators see themselves)
  const refreshUsers = useCallback(async () => {
    try {
      setLoadingUsers(true)
      const res = await api.users.list()
      const mapped: User[] = (res.items || []).map((u) => ({
        id: u.id,
        name: u.full_name,
        email: u.email || '',
        role: u.role === 'administrator' ? 'admin' : 'investigator',
        status: u.is_active ? 'Active' : 'Inactive',
        onboardingStatus: u.onboarding_status || 'completed',
        invitedAt: u.invited_at ?? null,
        created: u.created_at,
      }))
      setUsers(mapped)
    } catch {
      // If forbidden (e.g. investigator role), keep me in users
      if (me) {
        setUsers([me])
      }
    } finally {
      setLoadingUsers(false)
    }
  }, [me])

  const refreshEvidence = useCallback(async (): Promise<boolean> => {
    try {
      setLoadingEvidence(true)
      const res = await api.evidence.list({ limit: 100 })
      setEvidence((res.items || []).map(mapEvidenceItem))
      return true
    } catch {
      // Keep existing evidence if fetch fails
      return false
    } finally {
      setLoadingEvidence(false)
    }
  }, [])

  const refreshNotifications = useCallback(async (): Promise<string | undefined> => {
    if (!me || me.onboardingStatus !== 'completed' || aal !== 'aal2') return undefined
    try {
      const res = await api.notifications.getIndicators()
      setNotifications({
        cases: Boolean(res.cases),
        evidence: Boolean(res.evidence),
        unreadCases: res.unread_cases || {},
        unreadEvidence: res.unread_evidence || [],
        unreadCaseEvidence: res.unread_case_evidence || [],
        unreadCustody: res.unread_custody || [],
        unreadNotes: res.unread_notes || [],
      })
      return res.server_time
    } catch {
      // Preserve existing unread state on transient network errors
      return undefined
    }
  }, [me, aal])

  const markNotificationRead = useCallback(async (
    section: 'cases' | 'evidence',
    entityId?: string,
    tab?: 'overview' | 'evidence' | 'custody' | 'notes',
    readUpTo?: string
  ) => {
    if (!me || me.onboardingStatus !== 'completed' || aal !== 'aal2') return

    // Optimistically clear the relevant indicator immediately for instantaneous UI feedback
    setNotifications((prev) => {
      if (!entityId) {
        return section === 'cases'
          ? { ...prev, cases: false }
          : { ...prev, evidence: false }
      }
      if (section === 'cases') {
        const subTab = tab || 'overview'
        const currentTabs = prev.unreadCases[entityId] || []
        const nextTabs = currentTabs.filter((t) => t !== subTab)
        const nextUnreadCases = { ...prev.unreadCases }
        if (nextTabs.length > 0) {
          nextUnreadCases[entityId] = nextTabs
        } else {
          delete nextUnreadCases[entityId]
        }
        const caseNoteIds = subTab === 'notes'
          ? new Set(notesRef.current.filter((n) => n.caseId === entityId).map((n) => n.id))
          : null
        const caseEvIds = subTab === 'evidence'
          ? new Set(evidenceRef.current.filter((e) => e.caseId === entityId).map((e) => e.id))
          : null
        const caseCustodyIds = subTab === 'custody'
          ? new Set(custodyRef.current.filter((r) => evidenceRef.current.some((e) => e.id === r.evidenceId && e.caseId === entityId)).map((r) => r.id))
          : null
        return {
          ...prev,
          cases: Object.keys(nextUnreadCases).length > 0 ? prev.cases : false,
          unreadCases: nextUnreadCases,
          unreadNotes: caseNoteIds ? prev.unreadNotes.filter((id) => !caseNoteIds.has(id)) : prev.unreadNotes,
          unreadCaseEvidence: caseEvIds ? prev.unreadCaseEvidence.filter((id) => !caseEvIds.has(id)) : prev.unreadCaseEvidence,
          unreadCustody: caseCustodyIds ? prev.unreadCustody.filter((id) => !caseCustodyIds.has(id)) : prev.unreadCustody,
        }
      }
      // section === 'evidence' with entityId
      const nextUnreadEvidence = prev.unreadEvidence.filter((id) => id !== entityId)
      const nextUnreadCaseEvidence = prev.unreadCaseEvidence.filter((id) => id !== entityId)
      const evObj = evidenceRef.current.find((e) => e.id === entityId)
      let nextUnreadCases = prev.unreadCases
      if (evObj) {
        const caseEvRemaining = evidenceRef.current.some(
          (e) => e.caseId === evObj.caseId && nextUnreadCaseEvidence.includes(e.id),
        )
        const evCustodyIds = new Set(custodyRef.current.filter((r) => r.evidenceId === entityId).map((r) => r.id))
        const nextUnreadCustody = prev.unreadCustody.filter((id) => !evCustodyIds.has(id))
        const caseCustodyRemaining = custodyRef.current.some(
          (r) =>
            evidenceRef.current.some((e) => e.id === r.evidenceId && e.caseId === evObj.caseId) &&
            nextUnreadCustody.includes(r.id),
        )
        const existingTabs = prev.unreadCases[evObj.caseId] || []
        const filteredTabs = existingTabs.filter((t) => {
          if (t === 'evidence' && !caseEvRemaining) return false
          if (t === 'custody' && !caseCustodyRemaining) return false
          return true
        })
        nextUnreadCases = { ...prev.unreadCases }
        if (filteredTabs.length > 0) {
          nextUnreadCases[evObj.caseId] = filteredTabs
        } else {
          delete nextUnreadCases[evObj.caseId]
        }
        return {
          ...prev,
          cases: Object.keys(nextUnreadCases).length > 0 ? prev.cases : false,
          evidence: nextUnreadEvidence.length > 0 ? prev.evidence : false,
          unreadCases: nextUnreadCases,
          unreadEvidence: nextUnreadEvidence,
          unreadCaseEvidence: nextUnreadCaseEvidence,
          unreadCustody: nextUnreadCustody,
        }
      }
      return {
        ...prev,
        evidence: nextUnreadEvidence.length > 0 ? prev.evidence : false,
        unreadEvidence: nextUnreadEvidence,
        unreadCaseEvidence: nextUnreadCaseEvidence,
      }
    })

    try {
      await api.notifications.markRead(section, entityId, tab, readUpTo)
      await refreshNotifications()
    } catch {
      // Reconcile from server on failure
      await refreshNotifications()
    }
  }, [me, aal, refreshNotifications])

  const refreshAudit = useCallback(async () => {
    if (!me) return
    try {
      const res = await api.audit.list({ limit: 200 })
      const mapped: AuditEntry[] = (res.items || []).map((a) => {
        const detailEntries = Object.entries(a.details || {})
        const detailText = detailEntries.length
          ? detailEntries.map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(' · ')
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
      })
      setAudit(mapped)
    } catch {
      // Ignore if not admin
    }
  }, [me])

  const refreshCaseDetails = useCallback(async (caseId: string): Promise<boolean> => {
    try {
      const [fetchedCase, caseNotes, caseCustody] = await Promise.all([
        api.cases.get(caseId).catch(() => null),
        api.cases.getNotes(caseId).catch(() => null),
        api.custody.getCaseCustody(caseId).catch(() => null),
      ])
      if (fetchedCase) {
        const mappedCase = mapCaseItem(fetchedCase)
        setCases((prev) => {
          const idx = prev.findIndex((x) => x.id === mappedCase.id)
          if (idx === -1) return [...prev, mappedCase]
          const next = [...prev]
          next[idx] = mappedCase
          return next
        })
      }
      if (caseNotes) {
        const mappedNotes: Note[] = caseNotes.map((n) => ({
          id: n.id,
          caseId: n.case_id,
          authorId: n.author_name || n.author_id,
          at: n.created_at,
          content: n.content,
        }))
        setNotes((prev) => [
          ...prev.filter((n) => n.caseId !== caseId),
          ...mappedNotes,
        ])
      }
      if (caseCustody) {
        const mappedCustody: CustodyRecord[] = caseCustody.map((r) => ({
          id: r.id,
          evidenceId: r.evidence_id,
          evidenceNumber: r.evidence_number ?? undefined,
          eventType: r.event_type === 'INITIAL_CUSTODY' ? 'INITIAL_CUSTODY' : 'TRANSFER',
          fromId: r.from_custodian ?? null,
          fromName: r.from_custodian_name ?? null,
          toId: r.to_custodian,
          toName: r.to_custodian_name ?? null,
          at: r.transferred_at,
          collectedAt: r.collected_at ?? null,
          collectorId: r.collected_by ?? null,
          collectorName: r.collected_by_name ?? null,
          reason: r.transfer_reason,
          remarks: '',
        }))
        const fetchedIds = new Set(mappedCustody.map((c) => c.evidenceId))
        setCustody((prev) => [
          ...prev.filter((c) => !fetchedIds.has(c.evidenceId)),
          ...mappedCustody,
        ])
      }
      return Boolean(fetchedCase)
    } catch {
      return false
    }
  }, [])

  const readMfaStatus = useCallback(async (): Promise<{ level: 'aal1' | 'aal2'; hasVerified: boolean }> => {
    try {
      const [{ data: aalData }, { data: factorData }] = await Promise.all([
        supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
        supabase.auth.mfa.listFactors(),
      ])
      const verifiedTotp = (factorData?.totp || []).some((f) => f.status === 'verified')
      const level = aalData?.currentLevel === 'aal2' ? 'aal2' : 'aal1'
      return { level, hasVerified: verifiedTotp }
    } catch {
      return { level: 'aal1', hasVerified: false }
    }
  }, [])

  // Restore authenticated session on mount and load profile
  const initUserSession = useCallback(async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) {
        setMe(null)
        setAal(null)
        setHasVerifiedMfa(false)
        setLoadingAuth(false)
        return
      }

      const profile = await api.auth.getMe(session.access_token)
      if (!profile.is_active) {
        await supabase.auth.signOut().catch(() => {})
        setMe(null)
        setAal(null)
        setHasVerifiedMfa(false)
        setLoadingAuth(false)
        toast('Account is inactive. Please contact an administrator.', 'error')
        return
      }

      const mfaState = await readMfaStatus()
      const resolvedAal = profile.aal || mfaState.level

      const currentUser: User = {
        id: profile.id,
        name: profile.full_name,
        email: session.user.email || '',
        role: profile.role === 'administrator' ? 'admin' : 'investigator',
        status: profile.is_active ? 'Active' : 'Inactive',
        onboardingStatus: profile.onboarding_status || 'completed',
        invitedAt: profile.invited_at ?? null,
        created: profile.created_at,
      }
      setMe(currentUser)
      setAal(resolvedAal)
      setHasVerifiedMfa(mfaState.hasVerified)
    } catch (err: any) {
      console.warn('Session initialization error:', err)
      setMe(null)
      setAal(null)
      setHasVerifiedMfa(false)
    } finally {
      setLoadingAuth(false)
    }
  }, [readMfaStatus, toast])

  useEffect(() => {
    initUserSession()

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event) => {
      if (event === 'SIGNED_OUT') {
        setMe(null)
        setAal(null)
        setHasVerifiedMfa(false)
        setCases([])
        setUsers([])
        setEvidence([])
        setCustody([])
        setVerifications([])
        setNotes([])
        setAudit([])
      } else if (event === 'TOKEN_REFRESHED') {
        initUserSession()
      } else if (event === 'SIGNED_IN') {
        if (!isLoggingIn.current) {
          initUserSession()
        }
      }
    })

    return () => {
      subscription.unsubscribe()
    }
  }, [initUserSession])

  // Load cases, users, evidence, and audit logs only when fully onboarded AND AAL2 MFA-verified
  useEffect(() => {
    if (me && me.onboardingStatus === 'completed' && aal === 'aal2') {
      refreshCases()
      refreshUsers()
      refreshEvidence()
      refreshAudit()
      refreshNotifications()
    }
  }, [me, aal, refreshCases, refreshUsers, refreshEvidence, refreshAudit, refreshNotifications])

  // Refresh unread indicators on window focus, tab visibility, and every 15s while visible
  useEffect(() => {
    if (!me || me.onboardingStatus !== 'completed' || aal !== 'aal2') return

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refreshNotifications()
      }
    }

    const handleFocus = () => {
      void refreshNotifications()
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('focus', handleFocus)
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshNotifications()
      }
    }, 15_000)

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('focus', handleFocus)
      window.clearInterval(intervalId)
    }
  }, [me, aal, refreshNotifications])

  const login = async (
    email: string,
    pass: string,
  ): Promise<{ ok: boolean; error?: string; nextStep?: 'mfa-setup' | 'mfa-verify' | 'dashboard' }> => {
    isLoggingIn.current = true
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password: pass,
      })
      if (error) {
        return { ok: false, error: error.message || 'Invalid email or password' }
      }
      if (!data.session) {
        return { ok: false, error: 'Failed to establish an authenticated session' }
      }

      // Verify profile and active status through FastAPI using fresh token
      let profile
      try {
        profile = await api.auth.getMe(data.session.access_token)
      } catch (beErr: any) {
        console.error('FastAPI profile error during login:', beErr)
        await supabase.auth.signOut().catch(() => {})
        return {
          ok: false,
          error: beErr.detail || beErr.message || 'Backend server unavailable. Please make sure FastAPI is running at http://127.0.0.1:8000',
        }
      }

      if (!profile.is_active) {
        await supabase.auth.signOut().catch(() => {})
        return { ok: false, error: 'Your account is deactivated. Contact an administrator.' }
      }

      if (profile.onboarding_status === 'invited') {
        await supabase.auth.signOut().catch(() => {})
        return { ok: false, error: 'Please complete password setup from your invitation link before signing in.' }
      }

      const mfaState = await readMfaStatus()
      const resolvedAal = profile.aal || mfaState.level

      const currentUser: User = {
        id: profile.id,
        name: profile.full_name,
        email: data.session.user.email || email,
        role: profile.role === 'administrator' ? 'admin' : 'investigator',
        status: profile.is_active ? 'Active' : 'Inactive',
        onboardingStatus: profile.onboarding_status || 'completed',
        invitedAt: profile.invited_at ?? null,
        created: profile.created_at,
      }
      setMe(currentUser)
      setAal(resolvedAal)
      setHasVerifiedMfa(mfaState.hasVerified)

      if (resolvedAal === 'aal2' && currentUser.onboardingStatus === 'completed') {
        return { ok: true, nextStep: 'dashboard' }
      }
      return { ok: true, nextStep: mfaState.hasVerified ? 'mfa-verify' : 'mfa-setup' }
    } catch (err: any) {
      return { ok: false, error: err.detail || err.message || 'Authentication failed' }
    } finally {
      isLoggingIn.current = false
    }
  }

  const completeMfaLogin = async (action: 'enroll' | 'verify'): Promise<void> => {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) {
      throw new Error('Authentication session expired. Please sign in again.')
    }
    const updated = await api.auth.completeMfaLogin(action, session.access_token)
    setAal('aal2')
    setHasVerifiedMfa(true)
    setMe((prev) =>
      prev
        ? {
            ...prev,
            onboardingStatus: updated.onboarding_status || 'completed',
          }
        : prev,
    )
  }

  const logout = async () => {
    await api.auth.logEvent('USER_LOGOUT').catch(() => {})
    await supabase.auth.signOut()
    setMe(null)
    setAal(null)
    setHasVerifiedMfa(false)
    setCases([])
    setUsers([])
    setNotifications({
      cases: false,
      evidence: false,
      unreadCases: {},
      unreadEvidence: [],
      unreadCaseEvidence: [],
      unreadCustody: [],
      unreadNotes: [],
    })
  }

  const createCase = async (c: { case_number?: string; title: string; description: string; investigatorId?: string; investigatorIds?: string[]; status?: CaseStatus }): Promise<Case> => {
    const created = await api.cases.create({
      case_number: c.case_number?.trim() || undefined,
      title: c.title,
      description: c.description,
    })

    const targetIds = Array.from(
      new Set(
        c.investigatorIds && c.investigatorIds.length > 0
          ? c.investigatorIds
          : c.investigatorId
          ? [c.investigatorId]
          : [],
      ),
    )
    const assignedIds: string[] = []
    for (const invId of targetIds) {
      try {
        await api.cases.assignInvestigator(created.id, invId)
        assignedIds.push(invId)
      } catch (err: any) {
        console.warn('Investigator assignment failed:', err)
        toast(err?.detail || err?.message || 'Case created, but an investigator assignment failed', 'error')
      }
    }

    const formatted = {
      ...mapCaseItem(created),
      investigatorId: assignedIds[0],
      investigatorIds: assignedIds,
    }
    await Promise.all([refreshCases(), refreshAudit()])
    return formatted
  }

  const updateCase = async (id: string, patch: Partial<Case>, _detail?: string): Promise<void> => {
    const existing = cases.find((c) => c.id === id)
    if (patch.title !== undefined || patch.description !== undefined) {
      await api.cases.update(id, {
        title: patch.title,
        description: patch.description,
      })
    }
    if (patch.status) {
      const normStatus = patch.status.toLowerCase().replace(' ', '_') as 'open' | 'in_progress' | 'closed'
      if (['open', 'in_progress', 'closed'].includes(normStatus)) {
        await api.cases.updateStatus(id, normStatus)
      }
    }
    if (patch.investigatorIds !== undefined) {
      const prevIds = new Set(existing?.investigatorIds ?? (existing?.investigatorId ? [existing.investigatorId] : []))
      const nextIds = new Set(patch.investigatorIds)
      for (const oldId of prevIds) {
        if (!nextIds.has(oldId)) {
          await api.cases.unassignInvestigator(id, oldId)
        }
      }
      for (const newId of nextIds) {
        if (!prevIds.has(newId)) {
          await api.cases.assignInvestigator(id, newId)
        }
      }
    } else if (patch.investigatorId !== undefined && patch.investigatorId !== existing?.investigatorId) {
      if (existing?.investigatorId) {
        await api.cases.unassignInvestigator(id, existing.investigatorId).catch(() => {})
      }
      if (patch.investigatorId) {
        await api.cases.assignInvestigator(id, patch.investigatorId)
      }
    }
    await refreshCases()
    await refreshAudit()
  }

  const archiveCase = async (
    id: string,
    reason: 'Investigation Completed' | 'Retained for Future Reference' | 'Administrative Closure' | 'Other',
    customReason?: string
  ): Promise<Case> => {
    const updated = await api.cases.archive(id, {
      reason,
      custom_reason: reason === 'Other' ? customReason : undefined,
    })
    const mapped = mapCaseItem(updated)
    setCases((prev) => {
      const idx = prev.findIndex((x) => x.id === mapped.id)
      if (idx === -1) return [...prev, mapped]
      const next = [...prev]
      next[idx] = mapped
      return next
    })
    await refreshAudit()
    return mapped
  }

  const unarchiveCase = async (id: string): Promise<Case> => {
    const updated = await api.cases.unarchive(id)
    const mapped = mapCaseItem(updated)
    setCases((prev) => {
      const idx = prev.findIndex((x) => x.id === mapped.id)
      if (idx === -1) return [...prev, mapped]
      const next = [...prev]
      next[idx] = mapped
      return next
    })
    await refreshAudit()
    return mapped
  }

  const addNote = async (caseId: string, content: string): Promise<void> => {
    const note = await api.cases.addNote(caseId, content)
    setNotes((prev) => [
      ...prev,
      {
        id: note.id,
        caseId: note.case_id,
        authorId: note.author_id,
        at: note.created_at,
        content: note.content,
      },
    ])
    await Promise.all([refreshCases(), refreshAudit()])
  }

  const registerEvidence = async (i: RegisterInput): Promise<Evidence> => {
    const maxEvNum = evidence.reduce((max, item) => {
      const match = (item.evidenceNumber || '').match(/^EV-(\d+)$/i)
      return match ? Math.max(max, parseInt(match[1], 10)) : max
    }, 0)
    const evidenceNumber = `EV-${String(maxEvNum + 1).padStart(3, '0')}`
    const combinedSourceDesc = [i.source.trim(), i.description.trim()].filter(Boolean).join(' — ')

    const formData = new FormData()
    formData.append('case_id', i.caseId)
    formData.append('evidence_number', evidenceNumber)
    formData.append('collected_by', i.collectorId || me!.id)
    formData.append('collected_at', i.collectedAt || new Date().toISOString())
    formData.append('source_description', combinedSourceDesc)
    formData.append('file', i.file)

    const res = await api.evidence.register(formData)
    const ev = mapEvidenceItem(res)
    setEvidence((l) => [ev, ...l])
    await Promise.all([refreshCases(), refreshAudit()])
    return ev
  }

  const verifyEvidence = async (evidenceId: string, method: Verification['method'], file?: File): Promise<Verification> => {
    const res =
      method === 'Uploaded File'
        ? await (() => {
            if (!file) throw new Error('A comparison file is required for uploaded-file verification.')
            return api.evidence.verifyUpload(evidenceId, file)
          })()
        : await api.evidence.verifyStored(evidenceId)

    const v: Verification = {
      id: res.id,
      evidenceId: res.evidence_id,
      at: res.verified_at,
      userId: res.verified_by,
      registeredHash: res.registered_hash,
      comparisonHash: res.computed_hash,
      filename: file?.name ?? '',
      method: res.verification_method === 'uploaded_file' ? 'Uploaded File' : 'Stored File',
      result: res.is_match ? 'Match' : 'Mismatch',
    }
    setVerifications((l) => [v, ...l.filter((item) => item.id !== v.id)])
    void refreshAudit()
    return v
  }

  const getEvidenceFile = (evidenceId: string) => files[evidenceId]

  const logEvidenceAccess = (_evidenceId: string, _kind: 'viewed' | 'downloaded') => {
    // Audit events are logged securely server-side by FastAPI
  }

  const refreshEvidenceCustody = useCallback(async (evidenceId: string) => {
    try {
      const transfers = await api.custody.getEvidenceCustody(evidenceId)
      const mapped: CustodyRecord[] = (transfers || []).map((t) => ({
        id: t.id,
        evidenceId: t.evidence_id,
        eventType: t.event_type ?? (t.from_custodian ? 'TRANSFER' : 'INITIAL_CUSTODY'),
        fromId: t.from_custodian,
        fromName: t.from_custodian_name ?? null,
        toId: t.to_custodian,
        toName: t.to_custodian_name ?? null,
        at: t.transferred_at,
        collectedAt: t.collected_at ?? null,
        collectorId: t.collected_by ?? null,
        collectorName: t.collected_by_name ?? null,
        reason: t.transfer_reason,
        remarks:
          t.event_type === 'INITIAL_CUSTODY' || !t.from_custodian
            ? t.transferred_by_name
              ? `Registered by ${t.transferred_by_name}`
              : ''
            : t.transferred_by_name
            ? `Authorized by ${t.transferred_by_name}`
            : '',
      }))
      setCustody((prev) => [...prev.filter((c) => c.evidenceId !== evidenceId), ...mapped])
    } catch {
      // Ignore
    }
  }, [])

  const refreshEvidenceVerifications = useCallback(async (evidenceId: string) => {
    try {
      const items = await api.evidence.getVerificationHistory(evidenceId)
      const mapped: Verification[] = (items || []).map((v: any) => ({
        id: v.id,
        evidenceId: v.evidence_id,
        at: v.verified_at,
        userId: v.verified_by,
        registeredHash: v.registered_hash ?? v.expected_hash ?? '',
        comparisonHash: v.computed_hash ?? v.calculated_hash ?? '',
        filename: '',
        method: v.verification_method === 'uploaded_file' || v.verification_method === 'upload' ? 'Uploaded File' : 'Stored File',
        result: v.is_match ?? v.is_valid ? 'Match' : 'Mismatch',
      }))
      setVerifications((prev) => [...prev.filter((v) => v.evidenceId !== evidenceId), ...mapped])
    } catch {
      // Ignore
    }
  }, [])

  const refreshEvidenceRecoveries = useCallback(async (evidenceId: string) => {
    try {
      const items = await api.evidence.getRecoveryHistory(evidenceId)
      const mapped: EvidenceRecovery[] = (items || []).map((r) => ({
        id: r.id,
        evidenceId: r.evidence_id,
        method: r.recovery_method,
        reason: r.recovery_reason,
        registeredHash: r.registered_sha256,
        recoveredHash: r.recovered_sha256,
        previousStoragePath: r.previous_storage_path,
        newStoragePath: r.new_storage_path,
        preservedAlteredPath: r.preserved_altered_path,
        alteredHash: r.altered_sha256,
        previousObjectStatus: r.previous_object_status,
        recoveredBy: r.recovered_by,
        recoveredByName: r.recovered_by_name,
        recoveredAt: r.recovered_at,
      }))
      setRecoveries((prev) => [...prev.filter((r) => r.evidenceId !== evidenceId), ...mapped])
    } catch {
      // Ignore
    }
  }, [])

  const initializeEvidenceArchive = async (evidenceId: string, localFile?: File): Promise<Evidence> => {
    const res = await api.evidence.initializeArchive(evidenceId, localFile)
    const updated = mapEvidenceItem(res)
    setEvidence((prev) => prev.map((item) => (item.id === evidenceId ? updated : item)))
    void refreshAudit()
    return updated
  }

  const recoverEvidence = async (
    evidenceId: string,
    method: 'protected_backup' | 'local_original',
    reason: string,
    localFile?: File,
  ): Promise<EvidenceRecovery> => {
    const res = await api.evidence.recover(evidenceId, method, reason, localFile)
    const mapped: EvidenceRecovery = {
      id: res.id,
      evidenceId: res.evidence_id,
      method: res.recovery_method,
      reason: res.recovery_reason,
      registeredHash: res.registered_sha256,
      recoveredHash: res.recovered_sha256,
      previousStoragePath: res.previous_storage_path,
      newStoragePath: res.new_storage_path,
      preservedAlteredPath: res.preserved_altered_path,
      alteredHash: res.altered_sha256,
      previousObjectStatus: res.previous_object_status,
      recoveredBy: res.recovered_by,
      recoveredByName: res.recovered_by_name,
      recoveredAt: res.recovered_at,
    }
    setRecoveries((prev) => [mapped, ...prev.filter((r) => r.id !== mapped.id)])
    setEvidence((prev) =>
      prev.map((item) =>
        item.id === evidenceId
          ? {
              ...item,
              activeStoragePath: res.new_storage_path,
              hasArchive: res.has_archive,
              isRecovered: res.is_recovered,
            }
          : item,
      ),
    )
    await refreshEvidence()
    await refreshEvidenceVerifications(evidenceId)
    void refreshAudit()
    return mapped
  }

  const transferPermission = (e: Evidence): Perm => {
    if (!me) return { ok: false, reason: 'Not signed in.' }
    if (!canAccessCase(e.caseId)) return { ok: false, reason: 'You do not have access to this case.' }
    const linkedCase = cases.find((c) => c.id === e.caseId)
    if (linkedCase && linkedCase.status.toLowerCase() === 'closed') {
      return { ok: false, reason: 'Case is closed. Reopen the case before transferring custody.' }
    }
    if (isAdmin) return { ok: true, reason: '' }
    if (e.custodianId === me.id) return { ok: true, reason: '' }
    const custodianName = e.custodianName || userName(e.custodianId)
    return { ok: false, reason: `Only the current custodian (${custodianName}) can transfer this evidence.` }
  }

  const transferCustody = async (evidenceId: string, toId: string, reason: string, remarks: string): Promise<void> => {
    const res = await api.custody.transfer({
      evidence_id: evidenceId,
      to_custodian: toId,
      transfer_reason: remarks.trim() ? `${reason.trim()} — ${remarks.trim()}` : reason.trim(),
    })
    setEvidence((l) =>
      l.map((e) =>
        e.id === evidenceId
          ? { ...e, custodianId: toId, custodianName: res.to_custodian_name ?? e.custodianName }
          : e,
      ),
    )
    await refreshEvidence()
    await refreshEvidenceCustody(evidenceId)
    await refreshAudit()
  }

  const saveUser = async (u: Partial<User> & { name: string; email: string; role: Role; status: User['status'] }): Promise<{ ok: boolean; error?: string }> => {
    try {
      if (u.id) {
        const prev = users.find((x) => x.id === u.id)
        const chk = checkUserChange(users, me?.id ?? null, prev, u)
        if (chk.error) return { ok: false, error: chk.error }

        await api.users.update(u.id, {
          full_name: u.name,
          role: u.role === 'admin' ? 'administrator' : 'investigator',
        })
        if (prev && prev.status !== u.status) {
          await api.users.updateStatus(u.id, u.status === 'Active')
        }
      } else {
        await api.users.create({
          email: u.email,
          full_name: u.name,
          role: u.role === 'admin' ? 'administrator' : 'investigator',
        })
      }
      await refreshUsers()
      await refreshAudit()
      return { ok: true }
    } catch (err: any) {
      return { ok: false, error: err?.detail || err?.message || 'Failed to save user' }
    }
  }

  const resendInvite = async (userId: string): Promise<{ ok: boolean; error?: string }> => {
    try {
      await api.users.resendInvite(userId)
      await refreshUsers()
      await refreshAudit()
      return { ok: true }
    } catch (err: any) {
      return { ok: false, error: err?.detail || err?.message || 'Failed to resend invitation' }
    }
  }

  const resetUserMfa = async (userId: string): Promise<{ ok: boolean; error?: string }> => {
    try {
      await api.users.resetMfa(userId)
      await refreshUsers()
      await refreshAudit()
      return { ok: true }
    } catch (err: any) {
      return { ok: false, error: err?.detail || err?.message || 'Failed to reset MFA' }
    }
  }

  const setupPassword = async (password: string, confirmPassword: string): Promise<void> => {
    await api.auth.setupPassword(password, confirmPassword)
    // Terminate the invitation session so the user must sign in with their new password to activate
    await supabase.auth.signOut().catch(() => {})
    setMe(null)
  }

  const renameMe = async (name: string, email?: string): Promise<void> => {
    await api.users.updateProfileMe({ full_name: name, ...(email ? { email } : {}) })
    if (me) {
      setMe({ ...me, name, ...(email ? { email } : {}) })
    }
    await refreshUsers()
    await refreshAudit()
  }

  const value: Ctx = {
    users,
    cases,
    evidence,
    custody,
    verifications,
    recoveries,
    notes,
    audit,
    me,
    aal,
    hasVerifiedMfa,
    isAdmin: !!isAdmin,
    loadingAuth,
    loadingCases,
    loadingUsers,
    loadingEvidence,
    login,
    completeMfaLogin,
    logout,
    refreshCases,
    refreshUsers,
    refreshEvidence,
    refreshAudit,
    notifications,
    refreshNotifications,
    markNotificationRead,
    refreshEvidenceCustody,
    refreshEvidenceVerifications,
    refreshEvidenceRecoveries,
    refreshCaseDetails,
    user,
    userName,
    canAccessCase,
    visibleCases,
    visibleEvidence,
    visibleAudit,
    createCase,
    updateCase,
    archiveCase,
    unarchiveCase,
    addNote,
    registerEvidence,
    verifyEvidence,
    initializeEvidenceArchive,
    recoverEvidence,
    getEvidenceFile,
    logEvidenceAccess,
    transferPermission,
    transferCustody,
    saveUser,
    resendInvite,
    resetUserMfa,
    setupPassword,
    renameMe,
    toasts,
    toast,
    dismissToast,
  }

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>
}
