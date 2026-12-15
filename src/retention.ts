// Retention enforcement of the data register (bipe-shared registries/retention.json, bipe-chat/bipe#1670).
// The check is static, so it runs in the build gate with no database: every api:<name> in the registry must be
// defined in src/ (an exported function, or a method of the named class) and must be called from src/server.ts
// (a schedule) or from src/cli.ts (an operator command). The other kinds (infra, external, account, conversation,
// device, memory) are enforced outside this process.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export interface RetentionRow {
  id: string;
  enforcedBy: string[];
  problems: string[];
}

/** One row per item of the data register, with what enforces its retention and what is wrong, if anything. */
export function retentionRows(srcDir = fileURLToPath(new URL("../src/", import.meta.url))): RetentionRow[] {
  const registry = JSON.parse(readFileSync(join(srcDir, "generated/registries/retention.json"), "utf8")) as { items: Record<string, string | string[]> };
  const sources = new Map<string, string>();
  for (const file of readdirSync(srcDir)) if (file.endsWith(".ts")) sources.set(file, readFileSync(join(srcDir, file), "utf8"));
  const callers = `${sources.get("server.ts") ?? ""}\n${sources.get("cli.ts") ?? ""}`;
  const rows: RetentionRow[] = [];
  for (const [id, value] of Object.entries(registry.items)) {
    const enforcedBy = Array.isArray(value) ? value : [value];
    const problems: string[] = [];
    for (const entry of enforcedBy) {
      if (!entry.startsWith("api:")) continue;
      const name = entry.slice(4);
      const [cls, method] = name.includes(".") ? name.split(".") : [null, name];
      const defined = [...sources.values()].some((text) =>
        cls ? new RegExp(`class ${cls}\\b`).test(text) && new RegExp(`\\basync ${method}\\(`).test(text) : new RegExp(`export (async )?function ${name}\\b|export const ${name} =`).test(text),
      );
      if (!defined) problems.push(`${name} is not defined in src/`);
      else if (!new RegExp(`\\b${method}\\(`).test(callers)) problems.push(`${name} is never called from server.ts or cli.ts`);
    }
    rows.push({ id, enforcedBy, problems });
  }
  return rows;
}

/** The lines a person reads: one line per item, then one line per problem. Empty when nothing is wrong. */
export function retentionProblems(rows = retentionRows()): string[] {
  return rows.flatMap((r) => r.problems.map((p) => `${r.id}: ${p}`));
}
