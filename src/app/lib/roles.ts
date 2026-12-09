// Account roles, lowest to highest. The backend enforces every permission; these helpers only
// decide which buttons to show.
export const ROLES = ["PLANNER", "MANAGER", "DEVELOPER"] as const;
export type RoleName = (typeof ROLES)[number];

export const ROLE_LABELS: Record<RoleName, string> = {
  PLANNER: "Planner",
  MANAGER: "Manager",
  DEVELOPER: "Developer",
};

// Names used before the three-role system (a token issued before the change can still carry them)
const LEGACY_ROLES: Record<string, RoleName> = { AGENT: "PLANNER", ADMIN: "DEVELOPER" };

export const normalizeRole = (role?: string | null): RoleName | "" => {
  if (!role) return "";
  const upper = role.trim().toUpperCase();
  const mapped = LEGACY_ROLES[upper] ?? upper;
  return (ROLES as readonly string[]).includes(mapped) ? (mapped as RoleName) : "";
};

export const roleRank = (role?: string | null) => {
  const normalized = normalizeRole(role);
  return normalized ? ROLES.indexOf(normalized) : -1;
};

/** Managers and Developers: see every itinerary, delete, reassign, manage planner accounts. */
export const isManager = (role?: string | null) => roleRank(role) >= roleRank("MANAGER");

/** Roles this user may give out: lower than their own, or any role for Developers. */
export const assignableRoles = (role?: string | null): RoleName[] => {
  const rank = roleRank(role);
  if (normalizeRole(role) === "DEVELOPER") return [...ROLES];
  return ROLES.filter((r) => roleRank(r) < rank);
};

/** Whether this user may change an account that has targetRole. */
export const canManageAccount = (role?: string | null, targetRole?: string | null) =>
  normalizeRole(role) === "DEVELOPER" || (isManager(role) && roleRank(targetRole) < roleRank(role));

export interface CurrentUser {
  id: number;
  username: string;
  fullName?: string | null;
  email?: string | null;
  phoneNumber?: string | null;
  role: string;
  active: boolean;
  countries?: string[]; // Countries a planner covers: they see items, suppliers and templates there
}

export const authHeaders = (): Record<string, string> => ({
  "Authorization": `Bearer ${localStorage.getItem("token")}`,
  "Content-Type": "application/json",
});

/** The signed-in account with its current role, or null if it can't be loaded. */
export const fetchCurrentUser = async (): Promise<CurrentUser | null> => {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/users/me`, { headers: authHeaders() });
    if (!res.ok) return null;
    return (await res.json()) as CurrentUser;
  } catch {
    return null;
  }
};
