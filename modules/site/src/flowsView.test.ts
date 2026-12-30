import { describe, expect, it } from 'vitest';
import { ALL_FLOW_STEPS } from './test/server';
import { STARTERS, blankDefinition, eventFilter, flowEditorLink, flowName, missingSteps, reactsToForm, runState, starterAvailable, triggerWords, type SiteFlow } from './flowsView';

const target = { siteId: 's1', siteName: 'Shop' };
const flow = (trigger: SiteFlow['trigger']): SiteFlow => ({ id: 'a', name: 'a', enabled: false, trigger });

describe('the flows helpers', () => {
  it('says the trigger in words', () => {
    expect(triggerWords({ type: 'event', event: 'site:form-submitted' }).key).toBe('site.flows.trigger.formSubmitted');
    expect(triggerWords({ type: 'event', event: 'shop:order' })).toEqual({ key: 'site.flows.trigger.event', params: { event: 'shop:order' } });
    expect(triggerWords({ type: 'schedule', cron: '0 2 * * *' })).toEqual({ key: 'site.flows.trigger.schedule', params: { cron: '0 2 * * *' } });
    expect(triggerWords(undefined).key).toBe('site.flows.trigger.unknown');
  });

  it('maps run states to tones', () => {
    expect(runState('completed').tone).toBe('success');
    expect(runState('timed_out').tone).toBe('error');
    expect(runState('weird').key).toBe('site.flows.run.unknown');
  });

  it('keeps the Console prefix in the editor link', () => {
    expect(flowEditorLink('/qd/admin/x/site', 'a b')).toBe('/qd/admin/x/flows/a%20b/edit');
    expect(flowEditorLink('/s1', 'a')).toBe('/x/flows/a/edit');
  });

  it('filters events by site, and by form when given', () => {
    expect(eventFilter(target, true)).toBe("data.siteId == 's1'");
    expect(eventFilter({ ...target, form: { id: 'f1', name: 'Contact' } }, true)).toBe("data.siteId == 's1' && data.formId == 'f1'");
    expect(eventFilter({ ...target, form: { id: 'f1', name: 'Contact' } }, false)).toBe("data.siteId == 's1'");
    expect(eventFilter({ siteId: "a'b\\c", siteName: '' }, false)).toBe("data.siteId == 'abc'");
  });

  it('finds the flows that react to a form', () => {
    expect(reactsToForm(flow({ type: 'event', event: 'site:form-submitted', filter: "data.siteId == 's1'" }), 'f1')).toBe(true);
    expect(reactsToForm(flow({ type: 'event', event: 'site:form-submitted' }), 'f1')).toBe(true);
    expect(reactsToForm(flow({ type: 'event', event: 'site:form-submitted', filter: "data.formId == 'f1'" }), 'f1')).toBe(true);
    expect(reactsToForm(flow({ type: 'event', event: 'site:form-submitted', filter: "data.formId == 'f2'" }), 'f1')).toBe(false);
    expect(reactsToForm(flow({ type: 'event', event: 'site:published' }), 'f1')).toBe(false);
    expect(reactsToForm(flow({ type: 'manual' }), 'f1')).toBe(false);
  });

  it('names flows by the pattern the flows plugin takes', () => {
    for (const starter of STARTERS) expect(flowName(starter.slug)).toMatch(/^[a-z][a-z0-9-]{0,59}$/);
    expect(flowName('x', () => 0)).toBe('site-x-aaaa');
  });
});

describe('the starters for the events of 3.3', () => {
  const by = (id: string) => STARTERS.find(x => x.id === id)!;
  it('listen to the right event of this site, and an approved entry of the form when added from one', () => {
    expect(by('approvedEmail').build(target).nodes[0].config).toEqual({ event: 'site:submission-status-changed', filter: "data.siteId == 's1' && data.status == 'approved'" });
    expect(by('approvedEmail').build({ ...target, form: { id: 'f1', name: 'Contact' } }).nodes[0].config.filter).toBe("data.siteId == 's1' && data.formId == 'f1' && data.status == 'approved'");
    expect(by('notFoundEmail').build(target).nodes[0].config).toEqual({ event: 'site:page-not-found', filter: "data.siteId == 's1'" });
    expect(by('publishFailedEmail').build(target).nodes[0].config).toEqual({ event: 'site:publish-failed', filter: "data.siteId == 's1'" });
  });
  it('are told in plain words in the list', () => {
    expect(triggerWords({ type: 'event', event: 'site:submission-status-changed' }).key).toBe('site.flows.trigger.submissionStatus');
    expect(triggerWords({ type: 'event', event: 'site:page-not-found' }).key).toBe('site.flows.trigger.pageNotFound');
    expect(triggerWords({ type: 'event', event: 'site:publish-failed' }).key).toBe('site.flows.trigger.publishFailed');
  });
});

describe('the starters', () => {
  it('build a scoped definition each, with every edge between nodes that exist and a node id the plugin takes', () => {
    for (const starter of STARTERS) {
      const def = starter.build({ ...target, form: { id: 'f1', name: 'Contact' } });
      const ids = def.nodes.map(n => n.id);
      expect(def.scope).toEqual({ plugin: 'site', id: 's1' });
      expect(def.nodes[0].id).toBe('trigger');
      expect(def.nodes[0].type.startsWith('trigger.')).toBe(true);
      for (const id of ids) expect(id).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
      for (const e of def.edges) {
        expect(ids).toContain(e.from);
        expect(ids).toContain(e.to);
      }
      // every type it uses is one the starter says it requires (so a catalogue without it drops the starter)
      for (const n of def.nodes.filter(n => n.type !== 'control.end')) expect(starter.requires).toContain(n.type);
    }
  });

  it('are available only when the catalogue has all their steps and offers them', () => {
    const email = STARTERS[0];
    expect(starterAvailable(email, ALL_FLOW_STEPS)).toBe(true);
    const without = ALL_FLOW_STEPS.filter(s => s.type !== 'messaging.send');
    expect(starterAvailable(email, without)).toBe(false);
    expect(missingSteps(email, without)).toEqual(['messaging.send']);
    expect(starterAvailable(email, ALL_FLOW_STEPS.map(s => (s.type === 'trigger.event' ? { ...s, available: false } : s)))).toBe(false);
    expect(starterAvailable(email, [])).toBe(false);
  });

  it('has a blank flow of one manual trigger', () => {
    expect(blankDefinition('s1')).toEqual({ schema: 1, nodes: [{ id: 'trigger', type: 'trigger.manual', config: {} }], edges: [], permissions: [], scope: { plugin: 'site', id: 's1' } });
  });
});
