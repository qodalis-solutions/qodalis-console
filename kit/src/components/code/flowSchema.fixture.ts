import type { SchemaNode } from './yamlCompletion';

/** A schema shaped like a flow document: top-level keys, a trigger, and steps that are a oneOf by the `type` constant. */
export const FLOW_SCHEMA: SchemaNode = {
  type: 'object',
  properties: {
    name: { type: 'string', title: 'Name', description: 'The flow’s name' },
    enabled: { type: 'boolean' },
    trigger: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['manual', 'event', 'schedule'], title: 'Trigger type' },
        event: { type: 'string', description: 'The event type to listen to' },
        cron: { type: 'string' },
      },
    },
    steps: { type: 'array', items: { $ref: '#/definitions/step' } },
  },
  definitions: {
    step: {
      type: 'object',
      properties: { id: { type: 'string' } },
      oneOf: [
        {
          title: 'If',
          description: 'Branch on a condition',
          properties: { type: { const: 'if' }, condition: { type: 'string' }, then: { type: 'string' } },
        },
        {
          title: 'HTTP request',
          description: 'Call a web address',
          properties: { type: { const: 'action.http' }, url: { type: 'string' }, method: { type: 'string', enum: ['GET', 'POST'] } },
        },
      ],
    },
  },
};
