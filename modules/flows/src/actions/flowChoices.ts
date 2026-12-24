import { registerSchemaChoices, type SchemaChoiceLoader } from '@qodalis/console-kit';
import { listFlows } from '../api';
import { FLOW_NAME_FORMAT } from './actionForm';

/** The flows by name for the flow kind's `flow` setting (`GET /flows?q=`; the flow's name is the value). */
export const loadFlowChoices: SchemaChoiceLoader = async ({ q, api }) => {
  const page = await listFlows(api, { q, page: 1, size: 50 });
  return (page?.items ?? []).map(f => ({ value: f.name, label: f.title || f.name, description: f.name }));
};

export const registerFlowChoices = () => registerSchemaChoices(FLOW_NAME_FORMAT, loadFlowChoices);
