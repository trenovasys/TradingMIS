import { createConnection } from 'mysql2/promise';

export interface Database { host: string; port: number; database: string; user: string; password: string }

/**
 * Table syncing would rewrite a database made by the Java version and lose data (the walk-in customer flag, for one),
 * so it is refused there. The sign of such a database is a yes/no column stored as BIT.
 */
export async function refuseToSyncJavaTables(db: Database) {
  const connection = await createConnection(db);
  try {
    const [rows] = await connection.query(
      `select 1 from information_schema.columns
       where table_schema = ? and table_name = 'app_user' and column_name = 'active' and data_type = 'bit'`, [db.database]);
    if ((rows as unknown[]).length) {
      throw new Error('This database was made by the Java version. Set DB_SYNC=false: syncing its tables would lose data.');
    }
  } finally {
    await connection.end();
  }
}
