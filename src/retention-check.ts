// Build gate for the data register's retention promises (bipe-chat/bipe#1670). Prints every item with what enforces
// its retention, and exits 1 when an api:<name> is not a job in this repo or is never run.
import { retentionProblems, retentionRows } from "./retention.js";

const rows = retentionRows();
for (const row of rows) console.log(`${row.id.padEnd(28)} ${row.enforcedBy.join(", ")}`);
const problems = retentionProblems(rows);
if (problems.length) {
  for (const p of problems) console.error(`retention: ${p}`);
  process.exit(1);
}
console.log(`retention: ${rows.length} register items, each with an enforcement`);
