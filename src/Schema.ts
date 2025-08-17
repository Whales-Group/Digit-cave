import { Blueprint } from "./Blueprint";

type ColumnDef = {
  Field: string;
  Type: string;
  Null: string;
  Key: string;
  Default: any;
  Extra: string;
};

type DB = {
  query: (sql: string, params?: any[]) => Promise<any>;
};

type SchemaConfig = {
  dbConnections: Record<string, DB>;
  dialects: Record<string, string>;
  schemas?: Array<() => Promise<void>>;
  schemasWithFlags?: Array<{ fn: () => Promise<void>; shouldSync?: boolean }>;
  verbose?: boolean;
  shouldLog?: boolean;
  useBatch?: boolean;
  shouldSyncAll?: boolean; // global flag to override all
};

type SyncOptions = {
  shouldLog?: boolean;
  useBatch?: boolean;
  connectionName?: string;
};

export class Schema {
  private static dbConnections: Record<string, DB> = {};
  private static dialects: Record<string, string> = {};
  private static verbose = false;
  private static shouldLog = true;
  private static useBatch = true;

  private static schemaSyncers: Array<{
    fn: () => Promise<void>;
    shouldSync: boolean;
  }> = [];
  private static shouldSyncAll = false;

  static init(config: SchemaConfig) {
    this.dbConnections = config.dbConnections;
    this.dialects = config.dialects;
    this.verbose = config.verbose ?? false;
    this.shouldLog = config.shouldLog ?? true;
    this.useBatch = config.useBatch ?? true;
    this.shouldSyncAll = config.shouldSyncAll ?? false;

    if (config.schemasWithFlags && config.schemasWithFlags.length > 0) {
      this.schemaSyncers = config.schemasWithFlags.map(
        ({ fn, shouldSync }) => ({
          fn,
          shouldSync: shouldSync ?? true,
        })
      );
    } else if (config.schemas?.length) {
      this.schemaSyncers = config.schemas.map((fn) => ({
        fn,
        shouldSync: true,
      }));
    }

    // auto-sync only if shouldSyncAll = true
    if (this.shouldSyncAll) {
      this.syncMarkedSchemas().catch((e) => {
        console.error("🔥 Batch schema sync failed:", e);
      });
    }
  }

  private static getDialect(connectionName?: string): string {
    if (!connectionName) {
      return this.dialects["default"] || "";
    }
    return this.dialects[connectionName] || "";
  }

  public static getDB(connectionName?: string): DB {
    if (!connectionName) {
      if (!this.dbConnections["default"]) {
        throw new Error("🛑 Default DB connection not found");
      }
      return this.dbConnections["default"];
    }
    const db = this.dbConnections[connectionName];
    if (!db) throw new Error(`🛑 DB connection '${connectionName}' not found`);
    return db;
  }

  /** Sync schemas based on shouldSync or global shouldSyncAll */
  static async syncMarkedSchemas() {
    if (this.shouldSyncAll) {
      if (this.shouldLog)
        console.log("🌍 Global shouldSyncAll = true, syncing all schemas...");
      for (const { fn } of this.schemaSyncers) {
        try {
          await fn();
        } catch (e) {
          console.error("🔥 Failed syncing schema:", e);
        }
      }
    } else {
      if (this.shouldLog)
        console.log("🔖 Syncing only schemas marked with shouldSync = true");
      for (const { fn, shouldSync } of this.schemaSyncers) {
        if (shouldSync) {
          try {
            await fn();
          } catch (e) {
            console.error("🔥 Failed syncing schema:", e);
          }
        } else if (this.shouldLog) {
          console.log("⏭️ Skipping schema sync because shouldSync=false");
        }
      }
    }
    if (this.shouldLog) console.log("✅ Schema syncing done.");
  }

  private static logInfo(message: string) {
    if (this.shouldLog && this.verbose) console.info(`🛈 ℹ️ ${message}`);
  }

  private static logAdd(table: string, colDef: string) {
    if (this.shouldLog)
      console.log(`✨ ➕ Added column on table '${table}': ${colDef}`);
  }

  private static logDrop(table: string, col: string) {
    if (this.shouldLog)
      console.log(`🔥 ➖ Dropped column '${col}' from table '${table}'`);
  }

  private static logModify(table: string, col: string, type: string) {
    if (this.shouldLog)
      console.log(
        `🛠️ ✏️ Modified column '${col}' on table '${table}': ${type.toUpperCase()}`
      );
  }

  private static normalizeDefault(def: string | null): string | null {
    if (def === null || def === undefined) return null;
    def = def.trim().toLowerCase();

    if (
      def === "current_timestamp" ||
      def === "current_timestamp()" ||
      def.startsWith("current_timestamp")
    ) {
      return "current_timestamp";
    }
    if (def === "true") return "1";
    if (def === "false") return "0";

    def = def.replace(/^'(.*)'$/, "$1");
    if (def === "null") return null;

    return def;
  }

  private static normalizeTypeString(
    type: string,
    connectionName?: string
  ): string {
    if (!type) return "";
    type = type.toLowerCase().trim();
    type = type.replace(/\s+/g, "");

    const dialect = this.getDialect(connectionName);

    if (dialect === "mysql" || dialect === "mariadb") {
      type = type.replace(/int\(\d+\)/, "int");
      type = type.replace(/varchar\(\d+\)/, "varchar");
    } else if (dialect === "postgres") {
      type = type.replace(/character varying\(\d+\)/, "varchar");
      type = type.replace(/timestamp without time zone/, "timestamp");
      type = type.replace(/timestamp with time zone/, "timestamptz");
    } else if (dialect === "oracle") {
      type = type.replace(/number\(\d+(,\d+)?\)/, "number");
    }

    return type;
  }

  private static isAutoIncrement(
    col: ColumnDef,
    connectionName?: string
  ): boolean {
    const dialect = this.getDialect(connectionName);

    if (dialect === "mysql" || dialect === "mariadb") {
      return col.Extra?.toLowerCase().includes("auto_increment");
    }
    if (dialect === "postgres") {
      return /serial/.test(col.Type.toLowerCase());
    }
    return false;
  }

  static async sync(
    tableName: string,
    callback: (table: Blueprint) => void,
    options?: SyncOptions
  ) {
    const shouldLog = options?.shouldLog ?? this.shouldLog;
    const useBatch = options?.useBatch ?? this.useBatch;
    const connectionName = options?.connectionName;

    if (!this.dbConnections || !this.dialects) {
      throw new Error("🛑 Schema not initialized. Call Schema.init() first.");
    }

    const db = this.getDB(connectionName);

    const blueprint = new Blueprint(tableName);
    callback(blueprint);

    const desiredSQL = blueprint.toSQL();
    const desiredLines = desiredSQL.split("\n");

    const desiredCols = new Map<
      string,
      {
        raw: string;
        baseType: string;
        length: string | null;
        nullable: boolean;
        defaultVal: string | null;
        isPrimaryKey: boolean;
        isUnique: boolean;
        isAutoIncrement: boolean;
      }
    >();

    for (const line of desiredLines) {
      const trimmed = line.trim();
      if (
        !trimmed ||
        trimmed.startsWith("CREATE TABLE") ||
        trimmed.startsWith(");")
      )
        continue;

      const colNameMatch = trimmed.match(/^`?(\w+)`?/);
      if (!colNameMatch) continue;
      const colName = colNameMatch[1];

      const typeMatch = trimmed.match(/`?\w+`?\s+([a-zA-Z]+)(\((.*?)\))?/);
      if (!typeMatch) continue;
      const baseType = typeMatch[1].toLowerCase();
      const length = typeMatch[3] || null;

      const nullable =
        trimmed.toLowerCase().includes("null") &&
        !trimmed.toLowerCase().includes("not null");

      let defaultVal: string | null = null;
      const defMatch = trimmed.match(/default\s+('?[^ ]+'?)/i);
      if (defMatch) defaultVal = defMatch[1].replace(/'/g, "");

      const isPrimaryKey = trimmed.toLowerCase().includes("primary key");
      const isUnique = trimmed.toLowerCase().includes("unique");
      const isAutoIncrement =
        trimmed.toLowerCase().includes("auto_increment") ||
        baseType.includes("serial");

      desiredCols.set(colName, {
        raw: trimmed.replace(/,$/, ""),
        baseType,
        length,
        nullable,
        defaultVal,
        isPrimaryKey,
        isUnique,
        isAutoIncrement,
      });
    }

    let rows: ColumnDef[] = [];
    try {
      const [result]: any = await db.query(
        `SHOW COLUMNS FROM \`${tableName}\``
      );
      rows = result as ColumnDef[];
    } catch {
      // table does not exist yet
    }

    if (!rows.length) {
      if (desiredCols.size === 0) {
        throw new Error(
          `🚫 Cannot create table '${tableName}': no columns defined.`
        );
      }
      await db.query(desiredSQL);
      if (shouldLog) console.log(`🎉 ✅ Created new table: ${tableName}`);
      return;
    }

    const existingCols = new Map<string, ColumnDef>();
    for (const r of rows) existingCols.set(r.Field, r);

    const adds: string[] = [];
    const drops: string[] = [];
    const modifies: string[] = [];

    const canDrop =
      [...desiredCols.keys()].filter((c) => c !== "id").length >= 1;

    for (const [col, desired] of desiredCols) {
      if (!existingCols.has(col)) {
        adds.push(desired.raw);
      }
    }

    for (const col of existingCols.keys()) {
      if (!desiredCols.has(col) && col !== "id") {
        if (!canDrop) {
          if (shouldLog)
            console.warn(
              `⚠️ Skipping DROP COLUMN \`${col}\` — would leave table empty.`
            );
          continue;
        }
        drops.push(col);
      }
    }

    for (const [col, desired] of desiredCols) {
      if (!existingCols.has(col)) continue;
      const actual = existingCols.get(col)!;

      const desiredTypeNorm = this.normalizeTypeString(
        desired.length
          ? `${desired.baseType}(${desired.length})`
          : desired.baseType,
        connectionName
      );
      const actualTypeNorm = this.normalizeTypeString(
        actual.Type,
        connectionName
      );

      const desiredDefaultNorm = this.normalizeDefault(desired.defaultVal);
      const actualDefaultNorm = this.normalizeDefault(actual.Default);

      const desiredNullable = desired.nullable;
      const actualNullable = actual.Null === "YES";

      const desiredAI = desired.isAutoIncrement;
      const actualAI = this.isAutoIncrement(actual, connectionName);

      const desiredPK = desired.isPrimaryKey;
      const actualPK = actual.Key.toLowerCase() === "pri";

      const desiredUnique = desired.isUnique;
      const actualUnique = actual.Key.toLowerCase() === "uni";

      const needsModify =
        desiredTypeNorm !== actualTypeNorm ||
        desiredNullable !== actualNullable ||
        desiredDefaultNorm !== actualDefaultNorm ||
        desiredAI !== actualAI ||
        desiredPK !== actualPK ||
        desiredUnique !== actualUnique;

      if (needsModify) {
        modifies.push(desired.raw);
      } else {
        this.logInfo(
          `Column '${col}' on table '${tableName}' is up-to-date, skipping modify.`
        );
      }
    }

    if (adds.length) {
      if (useBatch) {
        const addSQL = adds.map((a) => `ADD ${a}`).join(", ");
        await db.query(`ALTER TABLE \`${tableName}\` ${addSQL}`);
        adds.forEach((add) => {
          if (shouldLog) this.logAdd(tableName, add);
        });
      } else {
        for (const add of adds) {
          await db.query(`ALTER TABLE \`${tableName}\` ADD ${add}`);
          if (shouldLog) this.logAdd(tableName, add);
        }
      }
    }

    if (drops.length) {
      if (useBatch) {
        const dropSQL = drops.map((d) => `DROP COLUMN \`${d}\``).join(", ");
        await db.query(`ALTER TABLE \`${tableName}\` ${dropSQL}`);
        drops.forEach((drop) => {
          if (shouldLog) this.logDrop(tableName, drop);
        });
      } else {
        for (const drop of drops) {
          await db.query(
            `ALTER TABLE \`${tableName}\` DROP COLUMN \`${drop}\``
          );
          if (shouldLog) this.logDrop(tableName, drop);
        }
      }
    }

    if (modifies.length) {
      if (useBatch) {
        const modSQL = modifies.map((m) => `MODIFY ${m}`).join(", ");
        await db.query(`ALTER TABLE \`${tableName}\` ${modSQL}`);
        modifies.forEach((mod) => {
          const nameMatch = mod.match(/^`?(\w+)`?\s+([^\s,]+)/);
          if (nameMatch) {
            if (shouldLog)
              this.logModify(tableName, nameMatch[1], nameMatch[2]);
          } else if (shouldLog) {
            console.log(`🛠️ ✏️ Modified a column on table '${tableName}'`);
          }
        });
      } else {
        for (const mod of modifies) {
          await db.query(`ALTER TABLE \`${tableName}\` MODIFY ${mod}`);
          const nameMatch = mod.match(/^`?(\w+)`?\s+([^\s,]+)/);
          if (nameMatch) {
            if (shouldLog)
              this.logModify(tableName, nameMatch[1], nameMatch[2]);
          } else if (shouldLog) {
            console.log(`🛠️ ✏️ Modified a column on table '${tableName}'`);
          }
        }
      }
    }

    if (adds.length || drops.length || modifies.length) {
      if (shouldLog)
        console.log(
          `🛠️ ⚙️ Altered table '${tableName}': +${adds.length} added, -${drops.length} dropped, ~${modifies.length} modified.`
        );
    } else if (shouldLog) {
      console.log(`✅ Table '${tableName}' is up-to-date, no changes applied.`);
    }
  }

  static async dropIfExists(tableName: string, connectionName?: string) {
    const db = this.getDB(connectionName);
    await db.query(`DROP TABLE IF EXISTS \`${tableName}\``);
    if (this.shouldLog)
      console.log(`💥 Dropped table if existed: ${tableName}`);
  }
}
