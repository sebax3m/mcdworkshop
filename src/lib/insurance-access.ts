// UI affordance only; claim and event access is also enforced by database RLS.
export const INSURANCE_USER_ID = "adbc59b6-db6c-4986-af93-3c0ce21ab353";

export function canAccessInsurance(userId: string | null | undefined): boolean {
  return userId === INSURANCE_USER_ID;
}