/** Application contracts for the future Supabase adapter. Authorization stays on the server. */
export type UUID = string
export type InstitutionStatus = 'pending' | 'active' | 'suspended'
export type MembershipStatus = 'pending' | 'active' | 'suspended' | 'revoked'
export type InstitutionRoleCode = 'student' | 'officer' | 'institution-admin'
export type PermissionCode =
  | 'students.read-own'
  | 'students.manage'
  | 'memberships.read'
  | 'units.manage'
  | 'settings.manage'
  | 'onboarding.manage'
  | 'complaints.submit'
  | 'complaints.work'
  | 'complaints.manage'

export interface AuthenticatedUser {
  id: UUID
  email: string
  emailConfirmedAt: string
}

export interface UserProfile {
  userId: UUID
  displayName: string
}

export interface Institution {
  id: UUID
  code: string
  name: string
  status: InstitutionStatus
}

export interface Role {
  id: UUID
  code: InstitutionRoleCode
  requiresMfa: boolean
  permissions: readonly PermissionCode[]
}

export interface InstitutionMembership {
  id: UUID
  institutionId: UUID
  userId: UUID
  status: MembershipStatus
  roles: readonly Role[]
}

export interface StudentRecord {
  id: UUID
  institutionId: UUID
  membershipId: UUID | null
  organizationUnitId: UUID | null
  admissionNumber: string
  displayName: string
}

export type AuthSessionState =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | {
      status: 'signed-in'
      user: AuthenticatedUser
      assuranceLevel: 'aal1' | 'aal2'
      expiresAt: string
      activeMembership: InstitutionMembership | null
    }
