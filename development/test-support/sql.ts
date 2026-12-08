import { openDatabase } from '../../apps/server/src/adapters/sql/database.js';
import type { Migration } from '@sanaa/contracts';
export function testDatabase(migrations: readonly Migration[]) {
  return openDatabase({ path: ':memory:', migrations });
}
