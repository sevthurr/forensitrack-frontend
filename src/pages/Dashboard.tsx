import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Clock3, FolderCheck, FolderOpenDot, Package, AlertCircle, RefreshCw } from 'lucide-react'
import { useApp } from '../store/AppContext'
import { Badge, Button, Card, DataTable, KpiCard, LinkCell, Mono, PageHeader, SectionTitle, Select, EmptyState, ChartSkeleton } from '../components/ui'
import { fmtD } from '../lib/utils'
import { api, type DashboardStats, type EvidenceItem } from '../services/api'

const pieColors = ['#D4AF37', '#F5F5F5', '#A1A1AA', '#71717A', '#3F3F46']
const barFill = ['#F5F5F5', '#D4AF37', '#52525B']

function getTimeGreeting(): string {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

export default function Dashboard() {
  const { me, isAdmin } = useApp()
  const nav = useNavigate()
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [recentEvidence, setRecentEvidence] = useState<EvidenceItem[]>([])
  const [daysWindow, setDaysWindow] = useState<'7' | '30'>('30')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchDashboardData = async () => {
    try {
      setLoading(true)
      setError(null)
      const [statsData, evidenceRes] = await Promise.all([
        api.dashboard.getStats(),
        api.evidence.list({ limit: 100 }).catch(() => ({ total: 0, items: [] })),
      ])
      setStats(statsData)
      setRecentEvidence(evidenceRes.items || [])
    } catch (err: any) {
      console.error('Failed to load dashboard data:', err)
      setError(err.detail || err.message || 'Failed to connect to ForensiTrack API')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchDashboardData()
  }, [])

  const filteredRecentEvidence = useMemo(() => {
    const days = Number(daysWindow)
    const cutoffMs = Date.now() - days * 24 * 60 * 60 * 1000
    return recentEvidence.filter((item) => {
      const ts = new Date(item.created_at).getTime()
      return Number.isNaN(ts) || ts >= cutoffMs
    })
  }, [recentEvidence, daysWindow])

  const statusData = useMemo(() => {
    if (!stats) return []
    return [
      { name: 'Open', value: stats.open_cases },
      { name: 'In Progress', value: stats.in_progress_cases },
      { name: 'Closed', value: stats.closed_cases },
    ]
  }, [stats])

const categorizeFileType = (raw?: string | null): string => {
  if (!raw) return 'Others'
  const lower = raw.toLowerCase().trim()
  if (!lower) return 'Others'
  if (lower.startsWith('image/') || lower === 'image') return 'Image'
  if (lower.startsWith('video/') || lower === 'video') return 'Video'
  if (lower.startsWith('audio/') || lower === 'audio') return 'Audio'
  if (lower.includes('spreadsheet') || lower.includes('excel') || lower === 'text/csv') return 'Spreadsheet'
  if (
    lower.includes('pdf') ||
    lower.startsWith('text/') ||
    lower.includes('word') ||
    lower.includes('presentation') ||
    lower.includes('powerpoint') ||
    lower.includes('document') ||
    lower.includes('officedocument')
  ) {
    return 'Document'
  }
  if (
    lower.includes('zip') ||
    lower.includes('tar') ||
    lower.includes('gzip') ||
    lower.includes('rar') ||
    lower.includes('7z') ||
    lower.includes('archive') ||
    lower.includes('compressed')
  ) {
    return 'Archive'
  }
  return 'Others'
}

  const typeData = useMemo(() => {
    if (!stats || !stats.evidence_by_type) return []
    const grouped = new Map<string, number>()
    for (const t of stats.evidence_by_type) {
      const category = categorizeFileType(t.file_type)
      grouped.set(category, (grouped.get(category) || 0) + t.count)
    }
    return Array.from(grouped.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => {
        if (a.name === 'Others') return 1
        if (b.name === 'Others') return -1
        return b.value - a.value
      })
  }, [stats])

  const tip = { background: '#1F1F1F', border: '1px solid #2E2E2E', borderRadius: 8, color: '#F5F5F5', fontSize: 12 }
  const isInitialLoading = loading && !stats

  if (error && !stats) {
    return (
      <div className="py-16 flex flex-col items-center justify-center text-center max-w-md mx-auto">
        <div className="h-12 w-12 rounded-xl bg-bad/10 text-bad grid place-items-center mb-4">
          <AlertCircle size={24} />
        </div>
        <h2 className="font-display text-xl mb-2">Unable to Load Dashboard</h2>
        <p className="text-sm text-mute mb-6">{error}</p>
        <Button onClick={fetchDashboardData} variant="primary" className="flex items-center gap-2">
          <RefreshCw size={16} />
          Retry Request
        </Button>
      </div>
    )
  }

  const openCasesCount = stats?.open_cases || 0
  const inProgressCasesCount = stats?.in_progress_cases || 0
  const totalCasesCount = stats?.total_cases || 0
  const totalEvidenceCount = stats?.total_evidence || 0
  const closedCasesCount = stats?.closed_cases || 0
  const archivedCasesCount = stats?.archived_cases || 0
  const greeting = getTimeGreeting()
  const firstName = (me?.name || 'User').trim().split(/\s+/)[0] || 'User'

  return (
    <>
      <PageHeader
        title={`${greeting}, ${firstName}!`}
        description={
          isAdmin
            ? "Here's what's happening across your cases and evidence today."
            : "Here's a quick look at your assigned cases and evidence today."
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          icon={Package}
          label="Evidence Records"
          value={totalEvidenceCount}
          description="Registered items with hash references"
          loading={isInitialLoading}
          to="/evidence"
        />
        <KpiCard
          icon={FolderOpenDot}
          label="Open Cases"
          value={openCasesCount}
          description="Awaiting initial investigation"
          loading={isInitialLoading}
          to="/cases?status=open"
        />
        <KpiCard
          icon={Clock3}
          label="In Progress Cases"
          value={inProgressCasesCount}
          description="Active investigations"
          loading={isInitialLoading}
          to="/cases?status=in_progress"
        />
        <KpiCard
          icon={FolderCheck}
          label="Closed Cases"
          value={closedCasesCount}
          description={archivedCasesCount > 0 ? `Investigations completed · ${archivedCasesCount} archived` : 'Investigations completed'}
          loading={isInitialLoading}
          to="/cases?status=closed"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-5 mt-4">
        <Card className="p-5 lg:col-span-3">
          <SectionTitle>Cases by Status</SectionTitle>
          <div className="h-64">
            {isInitialLoading ? (
              <ChartSkeleton type="bar" />
            ) : totalCasesCount === 0 ? (
              <EmptyState title="No case records found" description="Create an investigation case to populate status analytics." />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={statusData} margin={{ left: -20, right: 8, top: 4 }}>
                  <CartesianGrid vertical={false} stroke="#2E2E2E" />
                  <XAxis dataKey="name" tick={{ fill: '#A1A1AA', fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fill: '#A1A1AA', fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tip} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
                  <Bar dataKey="value" name="Cases" radius={[6, 6, 0, 0]} maxBarSize={56}>
                    {statusData.map((_, i) => (
                      <Cell key={i} fill={barFill[i % barFill.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>

        <Card className="p-5 lg:col-span-2">
          <SectionTitle>Evidence by File Type</SectionTitle>
          <div className="h-44">
            {isInitialLoading ? (
              <ChartSkeleton type="pie" />
            ) : typeData.length === 0 || typeData.every((d) => d.value === 0) ? (
              <EmptyState title="No evidence registered" description="Upload evidence artifacts to analyze file distributions." />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={typeData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={50}
                    outerRadius={78}
                    paddingAngle={2}
                    stroke="#1F1F1F"
                    strokeWidth={2}
                  >
                    {typeData.map((_, i) => (
                      <Cell key={i} fill={pieColors[i % pieColors.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={tip} itemStyle={{ color: '#F5F5F5' }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
          {!isInitialLoading && typeData.length > 0 && (
            <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 mt-3 text-xs">
              {typeData.map((d, i) => (
                <li key={d.name} className="flex items-center gap-2 min-w-0 text-mute" title={d.name}>
                  <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: pieColors[i % pieColors.length] }} />
                  <span className="truncate">{d.name}</span>
                  <span className="ml-auto shrink-0 font-mono text-ink">{d.value}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-4">
        <SectionTitle
          action={
            <div className="flex items-center gap-2">
              <Select
                aria-label="Filter recent evidence timeframe"
                value={daysWindow}
                onChange={(e) => setDaysWindow(e.target.value as '7' | '30')}
                className="h-8 w-36 text-xs"
              >
                <option value="7">Last 7 days</option>
                <option value="30">Last 30 days</option>
              </Select>
              <Link to="/evidence"><Button size="sm">View All</Button></Link>
            </div>
          }
        >
          Recent Evidence
        </SectionTitle>
        <DataTable
          pageSize={10}
          loading={isInitialLoading}
          skeletonRows={5}
          rows={filteredRecentEvidence}
          rowKey={(e) => e.id}
          onRowClick={(e) => nav(`/evidence/${e.id}`)}
          columns={[
            { key: 'id', header: 'Evidence ID', cell: (e) => <LinkCell to={`/evidence/${e.id}`}>{e.evidence_number || e.id}</LinkCell> },
            { key: 'f', header: 'Filename', cell: (e) => <span className="block max-w-[280px] truncate">{e.original_filename}</span> },
            { key: 'c', header: 'Case ID', hide: 'sm', cell: (e) => <Mono>{e.case_id.slice(0, 8)}…</Mono> },
            { key: 't', header: 'Type', cell: (e) => <Badge tone="neutral">{e.file_type || 'File'}</Badge> },
            { key: 'd', header: 'Registered', hide: 'md', cell: (e) => <Mono>{fmtD(e.created_at)}</Mono> },
          ]}
          empty={<EmptyState title={`No evidence in the last ${daysWindow} days`} description="Try switching to Last 30 days or register new evidence." />}
        />
      </div>
    </>
  )
}
