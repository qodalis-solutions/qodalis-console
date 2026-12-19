import { describe, expect, it } from 'vitest';
import { detectSqlDialect, quoteIdentifier, toCompletionSchema, type SqlSourceInfo } from './sqlDialect';

const source = (over: Partial<SqlSourceInfo> & Record<string, unknown>): SqlSourceInfo =>
  ({ name: 'db', description: '', language: 'sql', ...over }) as SqlSourceInfo;

describe('detectSqlDialect', () => {
  it.each([
    [{ name: 'orders-pg' }, 'postgresql'],
    [{ description: 'PostgreSQL 16 replica' }, 'postgresql'],
    [{ name: 'shop_mysql' }, 'mysql'],
    [{ description: 'MariaDB' }, 'mysql'],
    [{ name: 'demo-sqlite' }, 'sqlite'],
    [{ name: 'erp', description: 'SQL Server warehouse' }, 'mssql'],
    [{ name: 'mssql-main' }, 'mssql'],
    [{ dialect: 'postgres', name: 'mysql-like-name' }, 'postgresql'],
    [{ templates: [{ name: 't', query: "SELECT name FROM sqlite_master WHERE type='table'" }] }, 'sqlite'],
    [{ templates: [{ name: 't', query: 'SELECT TOP 10 * FROM sys.tables' }] }, 'mssql'],
    [{ templates: [{ name: 't', query: 'SELECT * FROM pg_catalog.pg_tables' }] }, 'postgresql'],
    [{ templates: [{ name: 't', query: 'SHOW TABLES' }] }, 'mysql'],
    [{ name: 'warehouse' }, 'standard'],
  ] as const)('%o → %s', (over, expected) => {
    expect(detectSqlDialect(source(over))).toBe(expected);
  });
});

describe('quoteIdentifier', () => {
  it('quotes mixed-case names in the source’s style', () => {
    expect(quoteIdentifier('Users', 'postgresql')).toBe('"Users"');
    expect(quoteIdentifier('Users', 'standard')).toBe('"Users"');
    expect(quoteIdentifier('Users', 'sqlite')).toBe('"Users"');
    expect(quoteIdentifier('Users', 'mysql')).toBe('`Users`');
    expect(quoteIdentifier('Users', 'mssql')).toBe('[Users]');
    expect(quoteIdentifier('order_items', 'mssql')).toBe('order_items');
    expect(quoteIdentifier('users', 'postgresql')).toBe('users');
  });

  it('quotes names that are not plain identifiers, or reserved, in each dialect’s style', () => {
    expect(quoteIdentifier('order items', 'mysql')).toBe('`order items`');
    expect(quoteIdentifier('user', 'mssql')).toBe('[user]');
    expect(quoteIdentifier('a"b', 'sqlite')).toBe('"a""b"');
    expect(quoteIdentifier('user', 'postgresql')).toBe('"user"');
  });
});

describe('toCompletionSchema', () => {
  const schema = {
    source: 'db',
    tables: [
      { name: 'Users', type: 'table', columns: [{ name: 'Id', type: 'int', nullable: false, primaryKey: true }, { name: 'email', type: 'text', nullable: true, primaryKey: false }] },
      { name: 'sales.Orders', type: 'view', columns: [] },
    ],
  };

  it('completes tables and columns, inserting them quoted for the dialect', () => {
    const ns = toCompletionSchema(schema, 'postgresql') as Record<string, { self: { apply: string }; children: unknown }>;
    expect(ns.Users.self.apply).toBe('"Users"');
    expect(ns.Users.children).toEqual([
      expect.objectContaining({ label: 'Id', apply: '"Id"', type: 'property' }),
      expect.objectContaining({ label: 'email', apply: 'email', detail: 'text?' }),
    ]);
    const sales = ns.sales as unknown as { children: Record<string, { self: { apply: string } }> };
    expect(sales.children.Orders.self.apply).toBe('"Orders"');
  });

  it('is empty without a schema', () => {
    expect(toCompletionSchema(null, 'sqlite')).toEqual({});
  });
});
