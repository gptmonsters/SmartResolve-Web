import {
  Bell,
  Building2,
  ChartNoAxesCombined,
  ClipboardList,
  FilePlus2,
  FolderKanban,
  Gauge,
  HeartHandshake,
  History,
  LayoutDashboard,
  ListChecks,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react'
import type { Role } from '../demo/data'
const overview = { id: '', title: 'Overview', icon: LayoutDashboard }
const notices = { id: 'notifications', title: 'Notifications', icon: Bell }
const profile = { id: 'profile', title: 'Profile', icon: Users }
const security = { id: 'security', title: 'Security settings', icon: ShieldCheck }
export const navigation = {
  student: [
    overview,
    { id: 'submit', title: 'Submit complaint', icon: FilePlus2 },
    { id: 'complaints', title: 'My complaints', icon: ClipboardList },
    notices,
    { id: 'feedback', title: 'Feedback', icon: HeartHandshake },
    profile,
    { id: 'settings', title: 'Account settings', icon: Settings },
    security,
    { id: 'support', title: 'Help and support', icon: HeartHandshake },
  ],
  officer: [
    overview,
    { id: 'complaints', title: 'Assigned complaints', icon: ClipboardList },
    { id: 'history', title: 'Work history', icon: History },
    notices,
    profile,
    security,
  ],
  'institution-admin': [
    overview,
    { id: 'complaints', title: 'Complaint management', icon: ClipboardList },
    { id: 'students', title: 'Students', icon: Users },
    { id: 'staff', title: 'Staff and permissions', icon: Users },
    { id: 'structure', title: 'Institution structure', icon: Building2 },
    { id: 'categories', title: 'Complaint categories', icon: FolderKanban },
    { id: 'sla', title: 'SLA and escalation', icon: Gauge },
    { id: 'reports', title: 'Reports and analytics', icon: ChartNoAxesCombined },
    { id: 'settings', title: 'Institution settings', icon: Settings },
    { id: 'audit', title: 'Audit logs', icon: History },
    notices,
    profile,
  ],
  'platform-admin': [
    overview,
    { id: 'applications', title: 'Institution applications', icon: ListChecks },
    { id: 'institutions', title: 'Institutions', icon: Building2 },
    { id: 'appeals', title: 'Suspension appeals', icon: HeartHandshake },
    { id: 'security', title: 'Platform security', icon: ShieldCheck },
    { id: 'incidents', title: 'Health and incidents', icon: Gauge },
    { id: 'announcements', title: 'Announcements', icon: Bell },
    { id: 'feature-flags', title: 'Feature flags', icon: FolderKanban },
    { id: 'reports', title: 'Aggregate analytics', icon: ChartNoAxesCombined },
    { id: 'settings', title: 'Platform settings', icon: Settings },
  ],
}
export const portalPath = (role: Role, page = '') => '/portal/' + role + (page ? '/' + page : '')
