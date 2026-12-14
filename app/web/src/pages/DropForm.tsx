import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  DROP_STATUS_LABELS,
  FLOORS,
  FLOOR_LABELS,
  isTerminal,
  type DropDetail,
} from '@drop-planner/shared';
import { DropItemsEditor } from '../components/DropItemsEditor';
import { PageActions } from '../components/PageActions';
import { QueryBoundary } from '../components/PageStates';
import { ApiError } from '../lib/api';
import {
  emptyForm,
  formFromDetail,
  fromApiFieldErrors,
  timeOptions,
  toDraft,
  validate,
  type DropFormState,
  type FieldErrors,
} from '../lib/dropForm';
import { notify } from '../lib/notify';
import { useCreateDrop, useDrop, useUpdateDrop } from '../lib/queries';

const valueOf = (event: { currentTarget: EventTarget | null }) =>
  (event.currentTarget as unknown as { value?: string } | null)?.value ?? '';

const timeLabel = new Intl.DateTimeFormat(navigator.language || 'en-US', {
  hour: 'numeric',
  minute: '2-digit',
});
const labelForTime = (time: string) => {
  const [h, m] = time.split(':').map(Number) as [number, number];
  return timeLabel.format(new Date(2000, 0, 1, h, m));
};

const NO_SERVER_ERROR = { message: null, fields: {} };

/** /drops/new */
export function NewDrop() {
  const initial = useMemo(() => emptyForm(new Date()), []);
  return <DropFormPage initial={initial} drop={null} />;
}

/** /drops/:id/edit */
export function EditDrop() {
  const id = Number(useParams().id);
  const query = useDrop(id);
  return (
    <QueryBoundary
      query={query}
      loadingLabel="Loading drop"
      page="Drop"
      back={{ href: '/drops', label: 'Back to drops' }}
    >
      {(drop) =>
        isTerminal(drop.status) ? (
          <s-page heading={`Edit ${drop.name}`}>
            <s-banner
              tone="info"
              heading={`This drop is ${DROP_STATUS_LABELS[drop.status].toLowerCase()}`}
            >
              <s-paragraph>
                Ended and cancelled drops are kept as a record and can’t be edited.
              </s-paragraph>
              <s-button slot="secondary-actions" href={`/drops/${drop.id}`}>
                Back to the drop
              </s-button>
            </s-banner>
          </s-page>
        ) : (
          // Keyed by version so a refetch after saving starts the form from the saved state.
          <DropFormPage key={drop.updatedAt} initial={formFromDetail(drop)} drop={drop} />
        )
      }
    </QueryBoundary>
  );
}

/**
 * Create and edit share one form. Validation runs client-side with the server's own zod
 * schema (instant, inline), and the server's answer is mapped onto the same fields, so
 * "already in an overlapping drop" lands on the exact item row it is about.
 */
function DropFormPage({ initial, drop }: { initial: DropFormState; drop: DropDetail | null }) {
  const navigate = useNavigate();
  const create = useCreateDrop();
  const update = useUpdateDrop(drop?.id ?? 0);
  const saving = create.isPending || update.isPending;

  const [form, setForm] = useState(initial);
  const [submitted, setSubmitted] = useState(false);
  const [server, setServer] = useState<{ message: string | null; fields: FieldErrors }>(
    NO_SERVER_ERROR,
  );

  // Client errors are derived from the current form once the merchant has tried to
  // save, so fixed fields clear as they type. Server errors (an overlapping drop) stay
  // until the next edit, then the next save re-checks them.
  const clientErrors = useMemo(() => (submitted ? validate(form) : {}), [form, submitted]);
  const errors = { ...server.fields, ...clientErrors };

  const set = (patch: Partial<DropFormState>) => {
    setForm((current) => ({ ...current, ...patch }));
    setServer(NO_SERVER_ERROR);
  };
  const setItems = (update: (items: DropFormState['items']) => DropFormState['items']) => {
    setForm((current) => ({ ...current, items: update(current.items) }));
    setServer(NO_SERVER_ERROR);
  };

  const save = () => {
    setSubmitted(true);
    setServer(NO_SERVER_ERROR);
    if (Object.keys(validate(form)).length > 0) return;

    const mutation = drop ? update : create;
    mutation.mutate(toDraft(form), {
      onSuccess: (saved) => {
        notify(drop ? 'Drop saved' : 'Drop created');
        void navigate(`/drops/${saved.id}`);
      },
      onError: (error) =>
        setServer({
          message: error instanceof ApiError ? error.message : 'Couldn’t save the drop.',
          fields: error instanceof ApiError ? fromApiFieldErrors(error.fields) : {},
        }),
    });
  };

  const errorCount = Object.keys(errors).length;
  const heading = drop ? `Edit ${drop.name}` : 'New drop';

  return (
    <s-page heading={heading}>
      {/*
        No breadcrumb link: with one present, Polaris's page leaves the primary action
        unslotted (verified in the preview), and Save must always be visible. Discard
        goes back to where the merchant came from.
      */}
      <PageActions>
        <s-button
          slot="primary-action"
          variant="primary"
          onClick={save}
          loading={saving || undefined}
        >
          {drop ? 'Save' : 'Create drop'}
        </s-button>
        <s-button
          slot="secondary-actions"
          onClick={() => void navigate(drop ? `/drops/${drop.id}` : '/drops')}
        >
          Discard
        </s-button>
      </PageActions>

      <s-stack gap="base">
        {server.message || errorCount > 0 ? (
          <s-banner tone="critical" heading={server.message ?? 'This drop can’t be saved yet'}>
            {errorCount > 0
              ? `Fix the ${errorCount === 1 ? 'highlighted field' : `${errorCount} highlighted fields`} and save again.`
              : null}
          </s-banner>
        ) : null}

        <s-section accessibilityLabel="Details">
          <s-stack gap="base">
            <s-heading>Details</s-heading>
            <div className="dp-form-grid">
              <s-text-field
                label="Name"
                required
                value={form.name}
                error={errors.name}
                placeholder="e.g. Winter Solstice Drop"
                onInput={(event) => set({ name: valueOf(event) })}
              />
              <s-text-field
                label="In-game event"
                required
                value={form.eventName}
                error={errors.eventName}
                details="Required: the patch or event this drop ties into."
                onInput={(event) => set({ eventName: valueOf(event) })}
              />
              <s-select
                label="Floor"
                value={form.floor ?? ''}
                details="Guild-wide drops are not tied to one floor."
                onChange={(event) => {
                  const value = valueOf(event);
                  set({ floor: FLOORS.find((f) => f === value) ?? null });
                }}
              >
                <s-option value="">Guild-wide</s-option>
                {FLOORS.map((floor) => (
                  <s-option key={floor} value={floor}>
                    {FLOOR_LABELS[floor]}
                  </s-option>
                ))}
              </s-select>
              <span aria-hidden="true" />
              <DateTime
                label="Launch"
                date={form.launchDate}
                time={form.launchTime}
                error={errors.launchAt}
                onDate={(launchDate) => set({ launchDate })}
                onTime={(launchTime) => set({ launchTime })}
              />
              <DateTime
                label="End"
                date={form.endDate}
                time={form.endTime}
                error={errors.endAt}
                onDate={(endDate) => set({ endDate })}
                onTime={(endTime) => set({ endTime })}
              />
              <div className="dp-form-grid__full">
                <s-text-area
                  label="Notes"
                  value={form.notes}
                  rows={3}
                  error={errors.notes}
                  placeholder="Optional: supplier, restock plans, anything the team should know"
                  onInput={(event) => set({ notes: valueOf(event) })}
                />
              </div>
            </div>
          </s-stack>
        </s-section>

        <DropItemsEditor items={form.items} errors={errors} onChange={setItems} />
      </s-stack>
    </s-page>
  );
}

function DateTime({
  label,
  date,
  time,
  error,
  onDate,
  onTime,
}: {
  label: string;
  date: string;
  time: string;
  error: string | undefined;
  onDate: (value: string) => void;
  onTime: (value: string) => void;
}) {
  return (
    <div className="dp-datetime">
      <s-date-field
        label={`${label} date`}
        required
        value={date}
        error={error}
        onChange={(event) => onDate(valueOf(event))}
      />
      <s-select label={`${label} time`} value={time} onChange={(event) => onTime(valueOf(event))}>
        {timeOptions(time).map((option) => (
          <s-option key={option} value={option}>
            {labelForTime(option)}
          </s-option>
        ))}
      </s-select>
    </div>
  );
}
