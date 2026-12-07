export type Role = 'admin' | 'investigator'
export type CaseStatus = 'Open' | 'In Progress' | 'Under Review' | 'Closed' | 'open' | 'in_progress' | 'closed'
export type FileType = 'Image' | 'Document' | 'Video' | 'Audio' | 'Other'

export interface User {
  id: string
  name: string
  email: string
  role: Role
  status: 'Active' | 'Inactive'
  onboardingStatus?: 'invited' | 'password_set' | 'completed'
  invitedAt?: string | null
  created: string
}
export interface Case {
  id: string
  caseNumber?: string
  title: string
  description: string
  investigatorId?: string
  investigatorIds?: string[]
  status: CaseStatus
  archivedAt?: string | null
  archivedBy?: string | null
  archivedByName?: string | null
  archiveReason?: string | null
  archiveIntegritySummary?: {
    verified_count: number
    mismatched_count: number
    unavailable_count: number
    total_count: number
    summary_text: string
    verified_at?: string
  } | null
  created: string
  updated: string
  assignedInvestigators?: {
    investigator_id: string
    full_name: string
  }[]
}
export interface Evidence {
  id: string
  caseId: string
  filename: string
  type: FileType
  size: number
  storagePath?: string
  activeStoragePath?: string
  archiveStoragePath?: string | null
  hasArchive?: boolean
  isRecovered?: boolean
  description: string
  source: string
  evidenceNumber?: string
  collectorId: string
  collectorName?: string | null
  collectedAt: string
  registeredAt: string
  registeredById?: string
  registeredByName?: string | null
  initialCustodianId?: string | null
  initialCustodianName?: string | null
  custodianId: string
  custodianName?: string | null
  hash: string
}
export interface CustodyRecord {
  id: string
  evidenceId: string
  evidenceNumber?: string
  eventType?: 'INITIAL_CUSTODY' | 'TRANSFER' | string
  fromId: string | null
  fromName?: string | null
  toId: string
  toName?: string | null
  at: string
  collectedAt?: string | null
  collectorId?: string | null
  collectorName?: string | null
  reason: string
  remarks: string
  isLegacyFallback?: boolean
}
export interface Verification {
  id: string
  evidenceId: string
  at: string
  userId: string
  registeredHash: string
  comparisonHash: string
  filename: string
  method: 'Stored File' | 'Uploaded File'
  result: 'Match' | 'Mismatch'
}
export interface EvidenceRecovery {
  id: string
  evidenceId: string
  method: 'protected_backup' | 'local_original'
  reason: string
  registeredHash: string
  recoveredHash: string
  previousStoragePath: string
  newStoragePath: string
  preservedAlteredPath?: string | null
  alteredHash?: string | null
  previousObjectStatus: string
  recoveredBy: string
  recoveredByName?: string | null
  recoveredAt: string
}
export interface Note {
  id: string
  caseId: string
  authorId: string
  at: string
  content: string
}
export interface AuditEntry {
  id: string
  at: string
  userId: string
  action: string
  recordType: string
  recordId: string
  caseId?: string
  details: string
  rawDetails?: Record<string, any>
  resolvedUsers?: Record<string, string>
}
