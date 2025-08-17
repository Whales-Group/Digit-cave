import { Blueprint } from "../Blueprint";
import { QueryBuilder } from "../QueryBuilder";
import { Schema } from "../Schema";

export type FieldRule = {
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  type?: "string" | "number" | "date";
  custom?: (val: any) => boolean;
  message?: string;
};

export type ValidationRules = {
  [field: string]: FieldRule;
};

export class Entity {
  static table: string;
  static connectionName?: string;

  constructor(data: Partial<any> = {}) {
    Object.assign(this, data);
  }

  /** 👇 Schema method to override in each model */
  static define(_table: Blueprint): void {}

  /** 👇 Call this in app boot to auto-sync */
  static async sync(): Promise<void> {
    const tableName = (this as any).table;

    if (typeof (this as any).define !== "function") {
      throw new Error(`Missing define for ${tableName}`);
    }

    await Schema.sync(
      tableName,
      (blueprint) => {
        (this as any).define(blueprint);
      },
      { connectionName: (this as any).connectionName || "default" }
    );
  }

  private static getDB() {
    return Schema.getDB(this.connectionName);
  }

  static query<T extends Entity>(this: EntityStatic<T>): QueryBuilder<T> {
    return new QueryBuilder<T>(this);
  }

  static async create<T extends Entity>(
    this: EntityStatic<T>,
    data: Partial<T>
  ): Promise<T> {
    const instance = new this(data);
    await instance.save();
    return instance;
  }

  static async firstOrCreate<T extends Entity>(
    this: EntityStatic<T>,
    conditions: Partial<T>,
    defaults: Partial<T> = {}
  ): Promise<T> {
    const keys = Object.keys(conditions);
    if (keys.length === 0) throw new Error("Conditions required");

    const whereClause = keys.map((key) => `\`${key}\` = ?`).join(" AND ");
    const values = Object.values(conditions);

    const db = this.getDB();
    const [rows]: any[] = await db.query(
      `SELECT * FROM \`${this.table}\` WHERE ${whereClause} LIMIT 1`,
      values
    );

    if (rows.length > 0) {
      return new this(rows[0]);
    }

    const merged = { ...conditions, ...defaults };
    return this.create(merged);
  }

  static async updateOrCreate<T extends Entity>(
    this: EntityStatic<T>,
    conditions: Partial<T>,
    updates: Partial<T>
  ): Promise<T> {
    const keys = Object.keys(conditions);
    if (keys.length === 0) throw new Error("Conditions required");

    const whereClause = keys.map((key) => `\`${key}\` = ?`).join(" AND ");
    const values = Object.values(conditions);

    const db = this.getDB();
    const [rows]: any[] = await db.query(
      `SELECT * FROM \`${this.table}\` WHERE ${whereClause} LIMIT 1`,
      values
    );

    if (rows.length > 0) {
      const instance = new this(rows[0]);
      await instance.update(updates);
      return instance;
    }

    const merged = { ...conditions, ...updates };
    return this.create(merged);
  }

  static async findAll<T extends Entity>(this: EntityStatic<T>): Promise<T[]> {
    const db = this.getDB();
    const [rows]: any[] = await db.query(`SELECT * FROM \`${this.table}\``);
    return rows.map((row: any) => new this(row));
  }

  static async find<T extends Entity>(
    this: EntityStatic<T>,
    id: number
  ): Promise<T | null> {
    const db = this.getDB();
    const [rows]: any[] = await db.query(
      `SELECT * FROM \`${this.table}\` WHERE id = ? LIMIT 1`,
      [id]
    );
    return rows[0] ? new this(rows[0]) : null;
  }

  static async where<T extends Entity>(
    this: EntityStatic<T>,
    column: string,
    operator: string,
    value: any
  ): Promise<T[]> {
    const db = this.getDB();
    const [rows]: any[] = await db.query(
      `SELECT * FROM \`${this.table}\` WHERE \`${column}\` ${operator} ?`,
      [value]
    );
    return rows.map((row: any) => new this(row));
  }

  static async first<T extends Entity>(
    this: EntityStatic<T>,
    column: string,
    operator: string,
    value: any
  ): Promise<T | null> {
    const results = await this.where(column, operator, value);
    return results[0] || null;
  }

  static async count<T extends Entity>(this: EntityStatic<T>): Promise<number> {
    const db = this.getDB();
    const [rows]: any[] = await db.query(
      `SELECT COUNT(*) as count FROM \`${this.table}\``
    );
    return rows[0]?.count ?? 0;
  }

  static async delete<T extends Entity>(
    this: EntityStatic<T>,
    column: string,
    operator: string,
    value: any
  ): Promise<void> {
    const db = this.getDB();
    await db.query(
      `DELETE FROM \`${this.table}\` WHERE \`${column}\` ${operator} ?`,
      [value]
    );
  }

  static async truncate<T extends Entity>(
    this: EntityStatic<T>
  ): Promise<void> {
    const db = this.getDB();
    await db.query(`TRUNCATE TABLE \`${this.table}\``);
  }

  async save(): Promise<void> {
    const table = (this.constructor as typeof Entity).table;
    const connectionName = (this.constructor as typeof Entity).connectionName;
    const db = Schema.getDB(connectionName);

    const fields = Object.keys(this);
    const values = fields.map((k) => (this as any)[k]);
    const placeholders = fields.map(() => "?").join(", ");

    await db.query(
      `INSERT INTO \`${table}\` (${fields
        .map((f) => `\`${f}\``)
        .join(", ")}) VALUES (${placeholders})`,
      values
    );
  }

  async update(data: Partial<this>): Promise<void> {
    Object.assign(this, data);
    const table = (this.constructor as typeof Entity).table;
    const connectionName = (this.constructor as typeof Entity).connectionName;
    const db = Schema.getDB(connectionName);

    const fields = Object.keys(data);
    const setClause = fields.map((f) => `\`${f}\` = ?`).join(", ");
    const values = fields.map((f) => (data as any)[f]);
    const id = (this as any).id;

    await db.query(`UPDATE \`${table}\` SET ${setClause} WHERE id = ?`, [
      ...values,
      id,
    ]);
  }

  async delete(): Promise<void> {
    const table = (this.constructor as typeof Entity).table;
    const connectionName = (this.constructor as typeof Entity).connectionName;
    const db = Schema.getDB(connectionName);
    const id = (this as any).id;
    await db.query(`DELETE FROM \`${table}\` WHERE id = ?`, [id]);
  }

  toJSON(): Record<string, any> {
    const clone: any = { ...this };
    for (const key in clone) {
      if (typeof clone[key] === "function") delete clone[key];
    }
    return clone;
  }

  toForm(): Record<string, any> {
    return this.toJSON();
  }

  static fromForm<T extends Entity>(
    this: new (...args: any[]) => T,
    data: Record<string, any>
  ): T {
    return new this(data);
  }

  static async exists<T extends Entity>(
    this: EntityStatic<T>,
    column: string,
    value: any
  ): Promise<boolean> {
    const db = this.getDB();
    const [rows]: any[] = await db.query(
      `SELECT 1 FROM \`${this.table}\` WHERE \`${column}\` = ? LIMIT 1`,
      [value]
    );
    return rows.length > 0;
  }

  static async max<T extends Entity>(
    this: EntityStatic<T>,
    column: string
  ): Promise<number> {
    const db = this.getDB();
    const [rows]: any[] = await db.query(
      `SELECT MAX(\`${column}\`) as max FROM \`${this.table}\``
    );
    return rows[0]?.max ?? 0;
  }

  static async min<T extends Entity>(
    this: EntityStatic<T>,
    column: string
  ): Promise<number> {
    const db = this.getDB();
    const [rows]: any[] = await db.query(
      `SELECT MIN(\`${column}\`) as min FROM \`${this.table}\``
    );
    return rows[0]?.min ?? 0;
  }

  static async sum<T extends Entity>(
    this: EntityStatic<T>,
    column: string
  ): Promise<number> {
    const db = this.getDB();
    const [rows]: any[] = await db.query(
      `SELECT SUM(\`${column}\`) as sum FROM \`${this.table}\``
    );
    return rows[0]?.sum ?? 0;
  }

  static async avg<T extends Entity>(
    this: EntityStatic<T>,
    column: string
  ): Promise<number> {
    const db = this.getDB();
    const [rows]: any[] = await db.query(
      `SELECT AVG(\`${column}\`) as avg FROM \`${this.table}\``
    );
    return rows[0]?.avg ?? 0;
  }

  static async orderBy<T extends Entity>(
    this: EntityStatic<T>,
    column: string,
    direction: "ASC" | "DESC" = "ASC"
  ): Promise<T[]> {
    const db = this.getDB();
    const [rows]: any[] = await db.query(
      `SELECT * FROM \`${this.table}\` ORDER BY \`${column}\` ${direction}`
    );
    return rows.map((row: any) => new this(row));
  }

  static async limit<T extends Entity>(
    this: EntityStatic<T>,
    number: number
  ): Promise<T[]> {
    const db = this.getDB();
    const [rows]: any[] = await db.query(
      `SELECT * FROM \`${this.table}\` LIMIT ${number}`
    );
    return rows.map((row: any) => new this(row));
  }
  static validateFields(
    data: Record<string, any>,
    rules: ValidationRules
  ): string[] {
    const errors: string[] = [];

    for (const field in rules) {
      const rule = rules[field];
      const value = data[field];

      if (
        rule.required &&
        (value === undefined || value === null || value === "")
      ) {
        errors.push(rule.message || `${field} is required.`);
        continue;
      }

      if (rule.type === "number" && typeof value !== "number") {
        errors.push(rule.message || `${field} must be a number.`);
      }

      if (rule.type === "string" && typeof value !== "string") {
        errors.push(rule.message || `${field} must be a string.`);
      }

      if (rule.type === "date") {
        const isDateValid = value instanceof Date || !isNaN(Date.parse(value));
        if (!isDateValid)
          errors.push(rule.message || `${field} must be a valid date.`);
      }

      if (
        rule.minLength &&
        typeof value === "string" &&
        value.length < rule.minLength
      ) {
        errors.push(
          rule.message ||
            `${field} must be at least ${rule.minLength} characters.`
        );
      }

      if (
        rule.maxLength &&
        typeof value === "string" &&
        value.length > rule.maxLength
      ) {
        errors.push(
          rule.message ||
            `${field} must be at most ${rule.maxLength} characters.`
        );
      }

      if (rule.custom && !rule.custom(value)) {
        errors.push(rule.message || `${field} failed custom validation.`);
      }
    }

    return errors;
  }
}

export type EntityStatic<T extends Entity> = typeof Entity & {
  new (...args: any[]): T;
  table: string;
  connectionName?: string;
};
