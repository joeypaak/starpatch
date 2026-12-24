import { toast } from "sonner";
import type { ImportResult } from "@/api/client";

/** Says what an import did. Conflicts are not here: a dialog asks about those. */
export function showImportToast({ imported, replaced, errors }: ImportResult) {
  const parts: string[] = [];
  if (imported.length > 0) parts.push(`Imported ${imported.length}`);
  if (replaced.length > 0) parts.push(`Updated ${replaced.length}`);
  if (parts.length > 0) toast.success(parts.join(", "));
  for (const message of errors) toast.error(message);
}
