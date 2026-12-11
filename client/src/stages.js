export const STAGE_CATALOG = [
  { id: 'GD', short: 'GD', label: 'Group discussion', kind: 'discussion', detail: 'One moderator for each group.' },
  { id: 'WRITTEN', short: 'Written', label: 'Written test', kind: 'test', detail: 'A written paper before or between interviews.' },
  { id: 'MACHINE', short: 'Machine', label: 'Machine test', kind: 'test', detail: 'A hands-on test on a machine.' },
  { id: 'L1', short: 'L1', label: 'L1 interview', kind: 'interview', detail: 'The first interview.' },
  { id: 'L2', short: 'L2', label: 'L2 interview', kind: 'interview', detail: 'The second interview.' },
  { id: 'MANAGERIAL', short: 'Managerial', label: 'Managerial discussion', kind: 'interview', detail: 'A discussion with a manager.' },
  { id: 'HR', short: 'HR', label: 'HR discussion', kind: 'interview', detail: 'Often the closing conversation.' },
];

export const STAGE_BY_ID = Object.fromEntries(STAGE_CATALOG.map((stage) => [stage.id, stage]));

export const INTERVIEW_MARK_STAGES = new Set(['L1', 'L2', 'MANAGERIAL']);

export const MARK_FIELDS = [
  { key: 'technical', label: 'Technical' },
  { key: 'communication', label: 'Communication' },
  { key: 'confidence', label: 'Confidence' },
  { key: 'attitude', label: 'Attitude' },
];

export function emptyMarks() {
  return {
    technical: '',
    communication: '',
    confidence: '',
    attitude: '',
  };
}

export function marksFromEvaluation(evaluation) {
  const next = emptyMarks();
  if (!evaluation?.marks) return next;
  for (const field of MARK_FIELDS) {
    const value = evaluation.marks[field.key];
    next[field.key] = value == null ? '' : String(value);
  }
  return next;
}

export function usesInterviewMarks(stage) {
  return INTERVIEW_MARK_STAGES.has(stage);
}

export function formatMarksLine(marks, score) {
  if (marks && MARK_FIELDS.every((field) => marks[field.key] != null)) {
    return MARK_FIELDS.map((field) => `${field.label} ${marks[field.key]}/10`).join(' · ');
  }
  if (score) return `Score · ${score}/10`;
  return '';
}

export function validateInterviewMarks(marks) {
  for (const field of MARK_FIELDS) {
    const raw = marks?.[field.key];
    if (raw === '' || raw == null) return `${field.label} is required (1 to 10)`;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 1 || value > 10) {
      return `${field.label} must be a whole number from 1 to 10`;
    }
  }
  return '';
}

export function decisionsFor(stage, process = []) {
  const last = process[process.length - 1];
  const interview = STAGE_BY_ID[stage]?.kind === 'interview';
  if (stage === last) {
    return [
      { id: 'SELECTED', label: 'Selected', tone: 'good' },
      { id: 'NOT_CLEARED', label: interview ? 'Not recommended' : 'Not selected', tone: 'bad' },
      { id: 'ON_HOLD', label: interview ? 'Cannot say' : 'On hold', tone: 'hold' },
    ];
  }
  if (interview) {
    return [
      { id: 'CLEARED', label: 'Recommended', tone: 'good' },
      { id: 'NOT_CLEARED', label: 'Not recommended', tone: 'bad' },
      { id: 'ON_HOLD', label: 'Cannot say', tone: 'hold' },
    ];
  }
  return [
    { id: 'CLEARED', label: 'Cleared', tone: 'good' },
    { id: 'NOT_CLEARED', label: 'Not cleared', tone: 'bad' },
    { id: 'ON_HOLD', label: 'On hold', tone: 'hold' },
  ];
}

export const DECISION_LABEL = {
  CLEARED: 'Cleared',
  NOT_CLEARED: 'Not cleared',
  ON_HOLD: 'On hold',
  SELECTED: 'Selected',
};

export function decisionLabel(decision, stage) {
  if (STAGE_BY_ID[stage]?.kind === 'interview') {
    if (decision === 'CLEARED') return 'Recommended';
    if (decision === 'NOT_CLEARED') return 'Not recommended';
    if (decision === 'ON_HOLD') return 'Cannot say';
  }
  return DECISION_LABEL[decision] || decision;
}

export const YEARS = ['1st year', '2nd year', '3rd year', '4th year', 'Passout'];

export function peopleNoun(stage) {
  if (!stage) return 'People';
  if (stage.id === 'GD') return 'Moderators';
  if (stage.kind === 'test') return 'Examiners';
  return 'Interviewers';
}

export function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] || '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (first + last).toUpperCase();
}
