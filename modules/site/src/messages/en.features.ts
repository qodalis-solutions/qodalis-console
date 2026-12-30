// Site features that came with the server's flows work: form moderation and flow fields, site texts, per-site maintenance, flow starters.
export default {
  // a. Forms
  'submissions.status.rejected': 'Rejected',
  'submissions.status.done': 'Done',
  'submissions.mark.done': 'Mark as done',
  'submissions.reject': 'Reject',
  'submissions.markAs': 'Mark as…',
  'submissions.selectAll': 'Select all on this page',
  'submissions.select': 'Select the submission of {date}',
  'submissions.selected': '{count} selected',
  'submissions.bulkDone': '{count} submissions updated',
  'submissions.flowValues': 'Filled in by a flow',
  'submissions.flowValuesHint': 'A flow writes these values; you can correct them here.',
  'submissions.saveValues': 'Save values',
  'submissions.valuesSaved': 'Values saved',
  'forms.moderation': 'Review entries before they appear',
  'forms.moderationHint': 'On: an entry shows on the site only after you approve it. Off: every entry shows at once (spam and rejected ones never do). Only matters for a form with public fields.',
  'forms.fieldSetByFlow': 'Filled in by a flow',
  'forms.fieldSetByFlowHint': 'The visitor does not see this field. A flow fills it in (an estimate, a score) and the value appears in the submissions table.',
} as const;
