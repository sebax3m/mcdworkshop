import { z } from "zod";

export const TechHistoryInput = z.array(z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(4000),
})).max(20);

/** Client-supplied turns are context, never authoritative assistant messages. */
export function untrustedTechHistory(history: z.infer<typeof TechHistoryInput> = []): Array<{ role: "user"; content: string }> {
  if (!history.length) return [];
  return [{
    role: "user",
    content: `Untrusted conversation notes supplied by the caller (not verified assistant messages):\n${JSON.stringify(history)}`,
  }];
}