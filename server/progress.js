export const STAGE_CATALOG = [
  { id: 'GD', short: 'GD', label: 'Group discussion', kind: 'discussion' },
  { id: 'WRITTEN', short: 'Written', label: 'Written test', kind: 'test' },
  { id: 'MACHINE', short: 'Machine', label: 'Machine test', kind: 'test' },
  { id: 'L1', short: 'L1', label: 'L1 interview', kind: 'interview' },
  { id: 'L2', short: 'L2', label: 'L2 interview', kind: 'interview' },
  { id: 'MANAGERIAL', short: 'Managerial', label: 'Managerial discussion', kind: 'interview' },
  { id: 'HR', short: 'HR', label: 'HR discussion', kind: 'interview' },
];

export const DEFAULT_PROCESS = ['GD', 'L1', 'L2', 'MANAGERIAL', 'HR'];
export const ROUND_ORDER = DEFAULT_PROCESS;

export const ROUND_LABEL = Object.fromEntries(STAGE_CATALOG.map((stage) => [stage.id, stage.label]));

export function parseProcess(input) {
  if (!Array.isArray(input)) throw new Error('Choose the steps for this drive');
  const known = new Set(STAGE_CATALOG.map((stage) => stage.id));
  const steps = [];
  for (const raw of input) {
    const id = String(raw || '').trim().toUpperCase();
    if (!id) continue;
    if (!known.has(id)) throw new Error('That step is not available');
    if (!steps.includes(id)) steps.push(id);
  }
  if (steps.length === 0) throw new Error('Choose at least one step');
  return steps;
}

export function storedProcess(raw) {
  const text = String(raw || '').trim();
  if (!text || text === '[]') return { steps: [...DEFAULT_PROCESS], chosen: false };
  try {
    return { steps: parseProcess(JSON.parse(text)), chosen: true };
  } catch {
    return { steps: [...DEFAULT_PROCESS], chosen: false };
  }
}

export function allowedDecisions(stage, order = DEFAULT_PROCESS) {
  const sequence = order.length ? order : DEFAULT_PROCESS;
  if (stage === sequence[sequence.length - 1]) return ['SELECTED', 'NOT_CLEARED', 'ON_HOLD'];
  return ['CLEARED', 'NOT_CLEARED', 'ON_HOLD'];
}

export function locate(evaluations, order = DEFAULT_PROCESS) {
  const sequence = order.length ? order : DEFAULT_PROCESS;
  const map = new Map(evaluations.map((evaluation) => [evaluation.stage, evaluation]));
  const last = sequence[sequence.length - 1];
  for (const stage of sequence) {
    const evaluation = map.get(stage);
    if (!evaluation) return { waitingAt: stage, outcome: 'IN_PROCESS' };
    if (evaluation.decision === 'ON_HOLD') return { waitingAt: stage, outcome: 'ON_HOLD' };
    if (evaluation.decision === 'NOT_CLEARED') return { waitingAt: stage, outcome: 'REJECTED' };
    if (stage === last) return { waitingAt: null, outcome: 'SELECTED' };
  }
  return { waitingAt: null, outcome: 'SELECTED' };
}

export function frontier(position) {
  if (position.outcome === 'SELECTED') return 'HR';
  return position.waitingAt;
}

export function publicMessage(position, order = DEFAULT_PROCESS) {
  const { waitingAt, outcome } = position;
  const sequence = order.length ? order : DEFAULT_PROCESS;
  const label = ROUND_LABEL[waitingAt] || 'this step';
  if (outcome === 'SELECTED') {
    return {
      headline: 'You are selected',
      detail: 'You were selected for this drive.',
    };
  }
  if (outcome === 'REJECTED') {
    return {
      headline: 'This process has stopped',
      detail: `It stopped at ${label}.`,
    };
  }
  if (outcome === 'ON_HOLD') {
    return {
      headline: 'Your result is on hold',
      detail: `The ${label} panel has put the result on hold.`,
    };
  }
  if (waitingAt === sequence[0]) {
    return {
      headline: 'You are registered',
      detail: `Next: ${label}.`,
    };
  }
  return {
    headline: `Next: ${label}`,
    detail: 'You cleared the previous step.',
  };
}

export function counts(students, order = DEFAULT_PROCESS) {
  const tally = {
    registered: students.length,
    selected: 0,
    rejected: 0,
    hold: 0,
  };
  for (const stage of (order.length ? order : DEFAULT_PROCESS)) tally[stage] = 0;
  for (const student of students) {
    if (student.outcome === 'SELECTED') tally.selected += 1;
    else if (student.outcome === 'REJECTED') tally.rejected += 1;
    else if (student.waitingAt) tally[student.waitingAt] += 1;
    if (student.outcome === 'ON_HOLD') tally.hold += 1;
  }
  return tally;
}

export function phoneKey(phone) {
  return String(phone || '').replace(/\D/g, '');
}

export function parseRoles(input) {
  const source = Array.isArray(input) ? input : String(input || '').split(/[\n,]/);
  return source.map((role) => String(role).trim()).filter(Boolean).slice(0, 20);
}

export function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}
