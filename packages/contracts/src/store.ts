export type Entity = { id: string };
export type FileRef = { path: string; mime: string; bytes: number };
export type Clock = () => number;

export interface Records<T extends Entity> {
  get(id: string): Promise<T | undefined>;
  list(options?: { after?: string; limit?: number }): Promise<T[]>;
  insert(value: T): Promise<boolean>;
  replace(value: T): Promise<boolean>;
}

export interface SqlPort {
  query(required: { text: string; args?: readonly (string | number | null)[] }): Promise<{ rows: unknown[]; affected: number }>;
}
export type Migration = { id: string; sql: string; checksum: string };

export interface TransactionalSql extends SqlPort {
  transaction<T>(work: () => Promise<T>): Promise<T>;
}
