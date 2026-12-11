import { MARK_FIELDS } from '../stages';

const SCORE_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export const NOTE_CHIPS = [
  'Strong fundamentals',
  'Clear communicator',
  'Confident presence',
  'Positive attitude',
  'Good problem solving',
  'Needs deeper concepts',
  'Improve clarity',
  'More practice needed',
];

function scoreTone(value) {
  if (value >= 8) return 'high';
  if (value >= 5) return 'mid';
  if (value >= 1) return 'low';
  return '';
}

function averageOf(marks) {
  const values = MARK_FIELDS
    .map((field) => Number(marks?.[field.key]))
    .filter((value) => Number.isInteger(value) && value >= 1 && value <= 10);
  if (values.length !== MARK_FIELDS.length) return null;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

export function MarksReadout({ marks, score }) {
  if (!marks) return null;
  const avg = score ?? averageOf(marks);
  return (
    <div className="marks-board marks-board-read">
      <div className="marks-board-head">
        <div>
          <p className="marks-kicker">Interview marks</p>
          <h3>Scorecard</h3>
        </div>
        {avg != null && (
          <div className={`marks-avg-orb tone-${scoreTone(avg)}`}>
            <strong>{avg}</strong>
            <span>/10</span>
          </div>
        )}
      </div>
      <div className="marks-cards">
        {MARK_FIELDS.map((field) => {
          const value = Number(marks[field.key]) || 0;
          return (
            <article key={field.key} className={`mark-card is-set tone-${scoreTone(value)}`}>
              <div className="mark-card-top">
                <span>{field.label}</span>
                <strong>{value}/10</strong>
              </div>
              <div className="mark-meter" aria-hidden="true">
                <i style={{ width: `${value * 10}%` }} />
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

export default function MarksPicker({
  marks,
  onChange,
  notes = '',
  onNotesChange,
  showNotes = true,
  disabled = false,
}) {
  const average = averageOf(marks);
  const complete = average != null;
  const selectedNotes = new Set(
    String(notes || '')
      .split(' · ')
      .map((item) => item.trim())
      .filter(Boolean),
  );

  function setScore(key, value) {
    if (disabled) return;
    onChange({ ...marks, [key]: String(value) });
  }

  function toggleNote(chip) {
    if (disabled || !onNotesChange) return;
    const next = new Set(selectedNotes);
    if (next.has(chip)) next.delete(chip);
    else next.add(chip);
    onNotesChange([...next].join(' · '));
  }

  return (
    <div className={`marks-board${complete ? ' is-complete' : ''}`}>
      <div className="marks-board-head">
        <div>
          <p className="marks-kicker">Tap to score</p>
          <h3>Interview scorecard</h3>
          <p className="marks-hint">All four marks are required. Everything is clickable — no typing needed.</p>
        </div>
        <div className={`marks-avg-orb${average ? ` tone-${scoreTone(average)} is-live` : ''}`}>
          <strong>{average ?? '—'}</strong>
          <span>{average ? '/10 avg' : 'avg'}</span>
        </div>
      </div>

      <div className="marks-cards">
        {MARK_FIELDS.map((field) => {
          const selected = Number(marks?.[field.key]);
          const hasValue = Number.isInteger(selected) && selected >= 1 && selected <= 10;
          return (
            <article
              key={field.key}
              className={`mark-card${hasValue ? ` is-set tone-${scoreTone(selected)}` : ''}`}
            >
              <div className="mark-card-top">
                <span>{field.label}</span>
                <strong>{hasValue ? `${selected}/10` : 'Pick'}</strong>
              </div>
              <div className="mark-meter" aria-hidden="true">
                <i style={{ width: hasValue ? `${selected * 10}%` : '0%' }} />
              </div>
              <div className="score-rail" role="group" aria-label={`${field.label} score out of 10`}>
                {SCORE_OPTIONS.map((value) => {
                  const active = selected === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      className={`score-pip${active ? ' on' : ''}${value <= selected ? ' filled' : ''}`}
                      aria-pressed={active}
                      disabled={disabled}
                      onClick={() => setScore(field.key, value)}
                    >
                      {value}
                    </button>
                  );
                })}
              </div>
            </article>
          );
        })}
      </div>

      {showNotes && onNotesChange && (
        <div className="note-chip-wrap">
          <div className="mark-card-top">
            <span>Quick feedback</span>
            <strong>{selectedNotes.size ? `${selectedNotes.size} selected` : 'Optional'}</strong>
          </div>
          <div className="note-chips">
            {NOTE_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                className={`note-chip${selectedNotes.has(chip) ? ' on' : ''}`}
                aria-pressed={selectedNotes.has(chip)}
                disabled={disabled}
                onClick={() => toggleNote(chip)}
              >
                {chip}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
