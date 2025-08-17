export class Blueprint {
  private columns: string[] = [];
  private tableName: string;

  constructor(tableName: string) {
    this.tableName = tableName;
  }

  id() {
    this.columns.push("id INT AUTO_INCREMENT PRIMARY KEY");
    return this;
  }

  string(name: string, length = 255) {
    this.columns.push(`\`${name}\` VARCHAR(${length})`);
    return this;
  }

  text(name: string) {
    this.columns.push(`\`${name}\` TEXT`);
    return this;
  }

  enum(name: string, values: string[]) {
    const vals = values.map((v) => `'${v}'`).join(", ");
    this.columns.push(`\`${name}\` ENUM(${vals})`);
    return this;
  }

  integer(name: string) {
    this.columns.push(`\`${name}\` INT`);
    return this;
  }

  bigInteger(name: string) {
    this.columns.push(`\`${name}\` BIGINT`);
    return this;
  }

  boolean(name: string) {
    this.columns.push(`\`${name}\` BOOLEAN`);
    return this;
  }

  date(name: string) {
    this.columns.push(`\`${name}\` DATE`);
    return this;
  }

  dateTime(name: string) {
    this.columns.push(`\`${name}\` DATETIME`);
    return this;
  }

  timestamp(name: string) {
    this.columns.push(`\`${name}\` TIMESTAMP`);
    return this;
  }

  time(name: string) {
    this.columns.push(`\`${name}\` TIME`);
    return this;
  }

  decimal(name: string, precision = 8, scale = 2) {
    this.columns.push(`\`${name}\` DECIMAL(${precision}, ${scale})`);
    return this;
  }

  float(name: string, precision = 8, scale = 2) {
    this.columns.push(`\`${name}\` FLOAT(${precision}, ${scale})`);
    return this;
  }

  double(name: string, precision = 8, scale = 2) {
    this.columns.push(`\`${name}\` DOUBLE(${precision}, ${scale})`);
    return this;
  }

  binary(name: string) {
    this.columns.push(`\`${name}\` BLOB`);
    return this;
  }

  json(name: string) {
    this.columns.push(`\`${name}\` JSON`);
    return this;
  }

  uuid(name: string) {
    this.columns.push(`\`${name}\` CHAR(36)`);
    return this;
  }

  ipAddress(name: string) {
    this.columns.push(`\`${name}\` VARCHAR(45)`);
    return this;
  }

  macAddress(name: string) {
    this.columns.push(`\`${name}\` VARCHAR(17)`);
    return this;
  }

  rememberToken() {
    this.columns.push("remember_token VARCHAR(100)");
    return this;
  }

  softDeletes() {
    this.columns.push("deleted_at TIMESTAMP NULL DEFAULT NULL");
    return this;
  }

  timestamps() {
    this.columns.push("created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
    this.columns.push(
      "updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP"
    );
    return this;
  }

  nullable() {
    const last = this.columns.pop();
    if (last) this.columns.push(last + " NULL");
    return this;
  }

  notNullable() {
    const last = this.columns.pop();
    if (last) this.columns.push(last + " NOT NULL");
    return this;
  }

  default(value: string | number | boolean) {
    const last = this.columns.pop();
    if (last) this.columns.push(last + ` DEFAULT '${value}'`);
    return this;
  }

  unique() {
    const last = this.columns.pop();
    if (last) this.columns.push(last + " UNIQUE");
    return this;
  }

  index(name: string) {
    this.columns.push(`INDEX (${name})`);
    return this;
  }

  primary(name: string) {
    this.columns.push(`PRIMARY KEY (${name})`);
    return this;
  }

  toSQL(): string {
    const lines = this.columns.map((line) => `  ${line}`).join(",\n");
    return `CREATE TABLE IF NOT EXISTS \`${this.tableName}\` (\n${lines}\n);`;
  }
}
