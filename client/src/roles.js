export const ROLE_CATALOG = [
  {
    id: 'ADMIN',
    label: 'Admin',
    short: 'Admin',
    summary: 'Full access to every drive, setup, queue, and result.',
    round: null,
  },
  {
    id: 'GD_MODERATOR',
    label: 'GD moderator',
    short: 'GD',
    summary: 'Only the candidates assigned to their GD group.',
    round: 'GD',
  },
  {
    id: 'L1_INTERVIEWER',
    label: 'L1 interviewer',
    short: 'L1',
    summary: 'Interview assigned students and see their GD score, result, and review.',
    round: 'L1',
  },
  {
    id: 'L2_INTERVIEWER',
    label: 'L2 interviewer',
    short: 'L2',
    summary: 'Interview assigned students and see GD plus L1 results, scores, and reviews.',
    round: 'L2',
  },
  {
    id: 'MANAGERIAL_INTERVIEWER',
    label: 'Managerial interviewer',
    short: 'Managerial',
    summary: 'Interview assigned students and see prior-round results, scores, and reviews.',
    round: 'MANAGERIAL',
  },
  {
    id: 'HR',
    label: 'HR',
    short: 'HR',
    summary: 'See GD, L1, L2, and managerial results and comments, then close the hire.',
    round: 'HR',
  },
  {
    id: 'VOLUNTEER',
    label: 'Volunteer',
    short: 'Volunteer',
    summary: 'Assigned to one GD/L1 team. View results only and tell students. No marking.',
    round: null,
  },
];

export const ROLE_BY_ID = Object.fromEntries(ROLE_CATALOG.map((role) => [role.id, role]));

export const ROUND_TO_ROLE = {
  GD: 'GD_MODERATOR',
  L1: 'L1_INTERVIEWER',
  L2: 'L2_INTERVIEWER',
  MANAGERIAL: 'MANAGERIAL_INTERVIEWER',
  HR: 'HR',
};
