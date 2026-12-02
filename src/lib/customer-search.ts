export type CustomerSearchField = "name" | "first_name" | "last_name" | "phone";

export interface SearchableCustomer {
  id: string;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
}

function normalizeName(value: string) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");
}

function normalizePhone(value: string) {
  const digits = value.replace(/\D/g, "");
  return digits.startsWith("0064") ? `0${digits.slice(4)}` : digits.startsWith("64") ? `0${digits.slice(2)}` : digits;
}

export function matchingCustomers<T extends SearchableCustomer>(customers: T[], query: string, field: CustomerSearchField = "name", limit = 6): T[] {
  const term = normalizeName(query);
  if (!term) return [];
  const phoneTerm = normalizePhone(query);
  return customers.filter((customer) => {
    const phoneMatches = phoneTerm.length >= 3 && normalizePhone(customer.phone ?? "").includes(phoneTerm);
    if (field === "phone") return phoneMatches;
    const name = field === "name" ? `${customer.first_name ?? ""} ${customer.last_name ?? ""}` : customer[field] ?? "";
    const nameMatches = term.split(" ").every((word) => normalizeName(name).includes(word));
    return nameMatches || (field === "name" && phoneMatches);
  }).slice(0, limit);
}