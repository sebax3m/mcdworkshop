import { Bike as BikeIcon } from "lucide-react";

/** Library photo for a model; falls back to a neutral bike glyph. */
export function ModelPhoto({
  url,
  title,
  className = "",
}: {
  url: string | null | undefined;
  title: string;
  className?: string;
}) {
  if (!url) {
    return (
      <div
        className={`grid shrink-0 place-items-center rounded border border-border bg-muted ${className}`}
      >
        <BikeIcon className="h-1/2 w-1/2 max-h-5 max-w-5 opacity-40" />
      </div>
    );
  }
  return (
    <img
      src={url}
      alt={title}
      loading="lazy"
      className={`shrink-0 rounded border border-border object-cover ${className}`}
    />
  );
}
