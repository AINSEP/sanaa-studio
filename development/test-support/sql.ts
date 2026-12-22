import { openDatabase } from '@sanaa/server/testing';
import type { Migration } from '@sanaa/contracts';
export function testDatabase(migrations: readonly Migration[]): ReturnType<typeof openDatabase> {
  return openDatabase({ path: ':memory:', migrations });
}
