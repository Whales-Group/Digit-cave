import { Entity, EntityStatic } from "./base/Entity";
import { Schema } from "./Schema";

export class QueryBuilder<T extends Entity> {
  private conditions: string[] = [];
  private params: any[] = [];
  private limitCount?: number;
  private orderClause = "";
  private table: string;
  private model: EntityStatic<T>;
  private connectionName?: string;

  constructor(model: EntityStatic<T>) {
    this.model = model;
    this.table = model.table;
    this.connectionName = model.connectionName;
  }

  where(column: string, operator: string, value: any): this {
    this.conditions.push(`\`${column}\` ${operator} ?`);
    this.params.push(value);
    return this;
  }

  orderBy(column: string, direction: "ASC" | "DESC" = "ASC"): this {
    this.orderClause = `ORDER BY \`${column}\` ${direction}`;
    return this;
  }

  limit(count: number): this {
    this.limitCount = count;
    return this;
  }

  async get(): Promise<T[]> {
    const db = Schema.getDB(this.connectionName);
    let sql = `SELECT * FROM \`${this.table}\``;

    if (this.conditions.length) {
      sql += ` WHERE ${this.conditions.join(" AND ")}`;
    }

    if (this.orderClause) {
      sql += ` ${this.orderClause}`;
    }

    if (this.limitCount !== undefined) {
      sql += ` LIMIT ${this.limitCount}`;
    }

    const [rows]: any[] = await db.query(sql, this.params);
    return rows.map((row: any) => new this.model(row));
  }

  async first(): Promise<T | null> {
    this.limit(1);
    const result = await this.get();
    return result[0] || null;
  }

  async count(): Promise<number> {
    const db = Schema.getDB(this.connectionName);
    let sql = `SELECT COUNT(*) as count FROM \`${this.table}\``;

    if (this.conditions.length) {
      sql += ` WHERE ${this.conditions.join(" AND ")}`;
    }

    const [rows]: any[] = await db.query(sql, this.params);
    return rows[0]?.count ?? 0;
  }
}
