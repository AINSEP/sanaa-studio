import { openDatabase } from '../../apps/server/src/adapters/sql/database.js';
import type { Migration } from '@sanaa/contracts';
export function testDatabase(migrations: readonly Migration[]): ReturnType<typeof openDatabase> {
  return openDatabase({ path: ':memory:', migrations });
}
