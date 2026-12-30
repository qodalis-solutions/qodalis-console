import { describe, expect, it } from 'vitest';
import { ERROR_PAGE_MAX_BYTES, byteLength, fillTokens, pageProblem, previewDocument, refusalMessage } from './errorPagesView';

describe('the error pages helpers', () => {
  it('fills the four tokens in one pass, escaped, and leaves others', () => {
    expect(fillTokens('<p>{{path}} {{status}} {{serverName}} {{homeUrl}} {{other}}</p>', { path: '/<a>&"', status: '404', serverName: 'S', homeUrl: '/' }))
      .toBe('<p>/&lt;a&gt;&amp;&quot; 404 S / {{other}}</p>');
    expect(fillTokens('{{path}}', { path: '{{status}}', status: '1' })).toBe('{{status}}');
  });

  it('previews with the status of the page', () => {
    expect(previewDocument('{{status}} {{path}}', 503)).toBe('503 /old/address');
  });

  it('counts UTF-8 bytes', () => {
    expect(byteLength('é')).toBe(2);
    expect(pageProblem('a'.repeat(ERROR_PAGE_MAX_BYTES))).toBeNull();
    expect(pageProblem('a'.repeat(ERROR_PAGE_MAX_BYTES + 1))).toBe('tooLarge');
  });

  it('finds what the server refuses', () => {
    expect(pageProblem('<h1>ok</h1><a href="{{homeUrl}}">home</a>')).toBeNull();
    expect(pageProblem('<SCRIPT>x</script>')).toBe('script');
    expect(pageProblem('<p></iframe>')).toBe('iframe');
    expect(pageProblem('<meta http-equiv="refresh">')).toBe('httpEquiv');
    expect(pageProblem('<a onclick="x()">')).toBe('handler');
    expect(pageProblem('<p>onclick=x in text</p>')).toBeNull();
    expect(pageProblem('<a href="x" title=\'on a=b\'>')).toBeNull();
  });

  it('turns the server refusals into plain words', () => {
    expect(refusalMessage('must be at most 256 KB').key).toBe('errorPages.problemTooLarge');
    expect(refusalMessage('must not contain <embed>')).toEqual({ key: 'errorPages.problemTag', params: { tag: '<embed>' } });
    expect(refusalMessage('must not use http-equiv').key).toBe('errorPages.problemHttpEquiv');
    expect(refusalMessage('must not contain event handler attributes (on...)').key).toBe('errorPages.problemHandler');
    expect(refusalMessage('must be text').key).toBe('errorPages.problemNotText');
    expect(refusalMessage('something new')).toEqual({ key: 'errorPages.problemOther', params: { reason: 'something new' } });
  });
});
