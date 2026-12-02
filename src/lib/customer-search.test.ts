import { describe, it } from "node:test";
import { deepStrictEqual } from "node:assert";
import { matchingCustomers } from "./customer-search";

const customers = [
  { id: "peter", first_name: "Peter", last_name: "Ramírez", phone: "+64 21 024-81724" },
  { id: "paul", first_name: "Paul", last_name: "Smith", phone: "09 555 1234" },
];

describe("booking customer suggestions", () => {
  it("suggests saved customers while typing first name", () => {
    deepStrictEqual(matchingCustomers(customers, "pet", "first_name").map((c) => c.id), ["peter"]);
  });
  it("suggests saved customers while typing last name", () => {
    deepStrictEqual(matchingCustomers(customers, "rami", "last_name").map((c) => c.id), ["peter"]);
  });
  it("matches phone numbers despite spacing, punctuation and NZ country code", () => {
    deepStrictEqual(matchingCustomers(customers, "02102481724", "phone").map((c) => c.id), ["peter"]);
    deepStrictEqual(matchingCustomers(customers, "+64 21 024", "phone").map((c) => c.id), ["peter"]);
  });
  it("searches both names and phones in the main search", () => {
    deepStrictEqual(matchingCustomers(customers, "Ramirez Peter").map((c) => c.id), ["peter"]);
    deepStrictEqual(matchingCustomers(customers, "09-555").map((c) => c.id), ["paul"]);
  });
  it("does not offer unrelated customers or empty searches", () => {
    deepStrictEqual(matchingCustomers(customers, "no match"), []);
    deepStrictEqual(matchingCustomers(customers, ""), []);
    deepStrictEqual(matchingCustomers(customers, "02", "phone"), []);
  });
});