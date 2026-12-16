import { ExternalLink } from "lucide-react";
import { Input } from "@/components/ui/input";
import { googleMapsSearchUrl } from "@/lib/maps-link";
import { cn } from "@/lib/utils";

/** External "Open in Google Maps" link; renders nothing without an address. */
export function OpenInMapsLink({
  address,
  className,
}: {
  address: string | null | undefined;
  className?: string;
}) {
  const href = googleMapsSearchUrl(address);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className={cn(
        "inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-2 hover:underline",
        className,
      )}
    >
      <ExternalLink className="h-3 w-3 shrink-0" />
      Open in Google Maps
    </a>
  );
}

/** Manually typed transport address with an optional external maps link. */
export function AddressField({
  value,
  onChange,
  placeholder = "Pick-up / drop-off address",
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="space-y-1">
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label="Transport address"
        autoComplete="off"
      />
      <OpenInMapsLink address={value} />
    </div>
  );
}
