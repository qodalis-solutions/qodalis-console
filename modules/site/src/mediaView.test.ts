import { describe, expect, it } from 'vitest';
import { altProblem, dimensions, filesLink, isUsed, readImageSize, refusalOf, searchMedia, typeNames, uploadFailure } from './mediaView';
import { media } from './test/server';

const info = { maxUploadBytes: 1000, mediaTypes: ['image/png', 'image/jpeg', 'application/pdf'] };
const file = (name: string, type: string, size = 10) => ({ name, type, size });

describe('refusalOf', () => {
  it('accepts a listed type within the limit', () => {
    expect(refusalOf(file('a.png', 'image/png'), info)).toBeNull();
    expect(refusalOf(file('a.pdf', 'application/pdf', 1000), info)).toBeNull();
  });

  it('refuses SVG whatever the type says', () => {
    expect(refusalOf(file('a.svg', 'image/svg+xml'), info)).toEqual({ code: 'svg' });
    expect(refusalOf(file('a.SVG', ''), info)).toEqual({ code: 'svg' });
  });

  it('refuses other types and big files', () => {
    expect(refusalOf(file('a.exe', 'application/x-msdownload'), info)).toEqual({ code: 'type', type: 'application/x-msdownload' });
    expect(refusalOf(file('notes', ''), info)).toEqual({ code: 'type', type: 'notes' });
    expect(refusalOf(file('a.png', 'image/png', 1001), info)).toEqual({ code: 'size', size: 1001, max: 1000 });
  });
});

describe('altProblem', () => {
  it('needs 1 to 500 characters for images only', () => {
    expect(altProblem('', 'image/png')).toBe('required');
    expect(altProblem('   ', 'image/png')).toBe('required');
    expect(altProblem('x'.repeat(501), 'image/png')).toBe('long');
    expect(altProblem('x'.repeat(500), 'image/png')).toBeNull();
    expect(altProblem('', 'application/pdf')).toBeNull();
  });
});

describe('helpers', () => {
  it('reads a server refusal', () => {
    expect(uploadFailure({ status: 413, body: {} })).toBe('size');
    expect(uploadFailure({ status: 415, body: {} })).toBe('type');
    expect(uploadFailure({ status: 400, body: { code: 'unsupported_type' } })).toBe('type');
    expect(uploadFailure({ status: 500, body: {} })).toBeNull();
    expect(uploadFailure(new Error('x'))).toBeNull();
  });

  it('formats dimensions and type names', () => {
    expect(dimensions({ width: 640, height: 480 })).toBe('640 × 480');
    expect(dimensions({ width: null, height: null })).toBe('');
    expect(typeNames(['image/png', 'application/pdf', 'x/y'])).toBe('PNG, PDF, x/y');
  });

  it('knows when a usage lists something', () => {
    expect(isUsed({ pages: [], siteFields: [] })).toBe(false);
    expect(isUsed({ pages: [], siteFields: ['logoMediaId'] })).toBe(true);
    expect(isUsed({ pages: [{ id: 'p', title: 'P', path: '/p' }], siteFields: [] })).toBe(true);
  });

  it('searches the name and the alt text, in the browser', () => {
    const files = [media('a', { name: 'Logo.png', alt: 'Blue' }), media('b', { name: 'team.png', alt: 'The LOGO crew' }), media('c', { name: 'x.png', alt: '' })];
    expect(searchMedia(files, 'logo').map(m => m.id)).toEqual(['a', 'b']);
    expect(searchMedia(files, '  ')).toHaveLength(3);
  });

  it('tolerates a browser that cannot read the size', async () => {
    expect(await readImageSize(new File(['x'], 'a.png', { type: 'image/png' }))).toBeNull();
    expect(await readImageSize(new File(['x'], 'a.pdf', { type: 'application/pdf' }))).toBeNull();
  });
});

describe('filesLink', () => {
  it('points the Files page at the folder with the file open, below the Console prefix', () => {
    expect(filesLink('/qd/admin/x/site/s1', '/data/a b/c.png')).toBe('/qd/admin/x/filesystem?path=%2Fdata%2Fa%20b&open=%2Fdata%2Fa%20b%2Fc.png');
    expect(filesLink('/x/site', '/c.png')).toBe('/x/filesystem?path=%2F&open=%2Fc.png');
    expect(filesLink('/', '/data/c.png')).toBe('/x/filesystem?path=%2Fdata&open=%2Fdata%2Fc.png');
  });
});
