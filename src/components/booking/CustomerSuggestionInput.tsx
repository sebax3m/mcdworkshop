import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { matchingCustomers, type CustomerSearchField, type SearchableCustomer } from "@/lib/customer-search";

export function CustomerSuggestionInput<T extends SearchableCustomer>({ customers, field, value, onChange, onSelect, label, placeholder, className, disabledSuggestions = false }: {
  customers: T[];
  field: CustomerSearchField;
  value: string;
  onChange: (value: string) => void;
  onSelect: (customer: T) => void;
  label: string;
  placeholder?: string;
  className?: string;
  disabledSuggestions?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const matches = disabledSuggestions ? [] : matchingCustomers(customers, value, field);
  const expanded = open && matches.length > 0;
  function select(customer: T) {
    onSelect(customer);
    setOpen(false);
    setActive(-1);
  }
  return (
    <div className="relative min-w-0" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <Input
        aria-label={label}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={expanded ? id : undefined}
        aria-activedescendant={expanded && active >= 0 ? `${id}-${active}` : undefined}
        autoComplete="off"
        type={field === "phone" ? "tel" : "text"}
        value={value}
        placeholder={placeholder}
        className={className}
        onFocus={() => setOpen(true)}
        onChange={(event) => { onChange(event.target.value); setOpen(true); setActive(-1); }}
        onKeyDown={(event) => {
          if (event.key === "Escape") { setOpen(false); return; }
          if (!expanded) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setActive((previous) => event.key === "ArrowDown" ? (previous + 1) % matches.length : (previous <= 0 ? matches.length - 1 : previous - 1));
          }
          const customer = matches[active];
          if (event.key === "Enter" && customer) { event.preventDefault(); select(customer); }
        }}
      />
      {expanded && (
        <div id={id} role="listbox" aria-label="Matching customers" className="absolute left-0 top-full z-30 mt-1 max-h-56 w-full min-w-0 overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-xl">
          {matches.map((customer, index) => (
            <Button key={customer.id} id={`${id}-${index}`} type="button" variant="ghost" role="option" aria-selected={index === active}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(customer)}
              className={`h-auto w-full flex-col items-start gap-0.5 whitespace-normal px-2 py-2 text-left ${index === active ? "bg-accent" : ""}`}>
              <span className="w-full break-words font-semibold">{`${customer.first_name ?? ""} ${customer.last_name ?? ""}`.trim()}</span>
              {customer.phone && <span className="w-full break-words text-xs text-muted-foreground">{customer.phone}</span>}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}