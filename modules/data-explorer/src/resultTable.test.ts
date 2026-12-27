import { describe, expect, it } from 'vitest';
import { tableQuery } from './resultTable';

describe('tableQuery', () => {
  it('quotes names that need it, for SQL only', () => {
    expect(tableQuery('sql', 'users')).toBe('SELECT * FROM users LIMIT 100;');
    expect(tableQuery('sql', 'order items')).toBe('SELECT * FROM "order items" LIMIT 100;');
    expect(tableQuery('json', 'users')).toBeNull();
  });
});

describe('tableQuery by dialect', () => {
  it('quotes and limits as the dialect needs', () => {
    expect(tableQuery('sql', 'Users', 'postgresql')).toBe('SELECT * FROM "Users" LIMIT 100;');
    expect(tableQuery('sql', 'Users', 'mssql')).toBe('SELECT TOP 100 * FROM [Users];');
    expect(tableQuery('sql', 'order items', 'mysql')).toBe('SELECT * FROM `order items` LIMIT 100;');
    expect(tableQuery('sql', 'users')).toBe('SELECT * FROM users LIMIT 100;');
  });
});
