import { describe, expect, it } from 'vitest';
import { prefillFromQuery } from './embedPrefill';

const q = (s: string) => new URLSearchParams(s);

describe('prefillFromQuery', () => {
  it('starts a flow from an event of a site action, scoped to the site', () => {
    const p = prefillFromQuery(q('trigger=event&event=site:action-pressed&site=s1&action=a1&title=Call%20me'))!;
    expect(p.title).toBe('Call me');
    expect(p.definition.nodes[0]).toEqual({ id: 'trigger', type: 'trigger.event', config: { event: 'site:action-pressed', filter: "data.siteId == 's1' && data.actionId == 'a1'" } });
    expect(p.definition.scope).toEqual({ plugin: 'site', id: 's1' });
    expect(p.definition.edges).toEqual([{ id: 'e1', from: 'trigger', to: 'done', port: 'out' }]);
  });
  it('starts a flow from a form of a site', () => {
    const p = prefillFromQuery(q('trigger=event&event=site:form-submitted&site=s1&form=f1'))!;
    expect(p.definition.nodes[0].config).toEqual({ event: 'site:form-submitted', filter: "data.siteId == 's1' && data.formId == 'f1'" });
    expect(p.title).toBeUndefined();
  });
  it('takes no filter without ids', () => {
    expect(prefillFromQuery(q('trigger=event&event=site:published'))!.definition.nodes[0].config).toEqual({ event: 'site:published' });
  });
  it('refuses what the editor would not accept by hand', () => {
    expect(prefillFromQuery(q('event=site:published'))).toBeNull();
    expect(prefillFromQuery(q('trigger=schedule&event=site:published'))).toBeNull();
    expect(prefillFromQuery(q('trigger=event&event=Site:Published'))).toBeNull();
    expect(prefillFromQuery(q('trigger=event&event=nothing'))).toBeNull();
    expect(prefillFromQuery(q('trigger=event&event=site:x&site=s1%27%20||%20true'))).toBeNull();
    expect(prefillFromQuery(q('trigger=event&event=site:x&action=a%27'))).toBeNull();
  });
  it('drops a title that is too long, not the flow', () => {
    expect(prefillFromQuery(q(`trigger=event&event=site:x&title=${'a'.repeat(200)}`))!.title).toBeUndefined();
  });
});
