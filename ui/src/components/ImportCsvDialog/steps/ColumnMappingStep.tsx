import type { ColumnMapping, LaneColumnMapping, TrackingColumnMapping } from '../../../types/annotation'

type ColumnRole = 'unmapped' | 'categorical' | 'numerical'

function roleOf(lane: LaneColumnMapping, header: string): ColumnRole {
  if (lane.categoricalColumns.includes(header)) return 'categorical'
  if (lane.numericalColumns.includes(header)) return 'numerical'
  return 'unmapped'
}

function withRole(categoricalColumns: string[], numericalColumns: string[], header: string, role: ColumnRole) {
  return {
    categoricalColumns:
      role === 'categorical' ? [...categoricalColumns.filter((c) => c !== header), header] : categoricalColumns.filter((c) => c !== header),
    numericalColumns:
      role === 'numerical' ? [...numericalColumns.filter((c) => c !== header), header] : numericalColumns.filter((c) => c !== header),
  }
}

interface ColumnMappingStepProps {
  headers: string[]
  mapping: ColumnMapping
  onChange: (mapping: ColumnMapping) => void
  onNext: () => void
  onCancel: () => void
}

export function ColumnMappingStep({ headers, mapping, onChange, onNext, onCancel }: ColumnMappingStepProps) {
  const tracking = mapping.tracking

  const setTimeColumn = (value: string) => onChange({ ...mapping, timeColumn: value })
  const setBehaviourKey = (value: string) => onChange({ ...mapping, behaviour: { ...mapping.behaviour, keyColumn: value } })
  const setBehaviourRole = (header: string, role: ColumnRole) =>
    onChange({ ...mapping, behaviour: { ...mapping.behaviour, ...withRole(mapping.behaviour.categoricalColumns, mapping.behaviour.numericalColumns, header, role) } })

  const setTrackingEnabled = (enabled: boolean) =>
    onChange({
      ...mapping,
      tracking: enabled
        ? (tracking ?? ({ keyColumn: '', bboxColumns: ['', '', '', ''], categoricalColumns: [], numericalColumns: [] } as TrackingColumnMapping))
        : null,
    })
  const setTrackingKey = (value: string) => {
    if (!tracking) return
    onChange({ ...mapping, tracking: { ...tracking, keyColumn: value } })
  }
  const setTrackingCoord = (index: 0 | 1 | 2 | 3, value: string) => {
    if (!tracking) return
    const bboxColumns = [...tracking.bboxColumns] as [string, string, string, string]
    bboxColumns[index] = value
    onChange({ ...mapping, tracking: { ...tracking, bboxColumns } })
  }
  const setTrackingRole = (header: string, role: ColumnRole) => {
    if (!tracking) return
    onChange({ ...mapping, tracking: { ...tracking, ...withRole(tracking.categoricalColumns, tracking.numericalColumns, header, role) } })
  }

  const canProceed =
    mapping.timeColumn !== '' &&
    mapping.behaviour.keyColumn !== '' &&
    (!tracking || (tracking.keyColumn !== '' && tracking.bboxColumns.every((c) => c !== '')))

  // A header already doing structural duty for a lane (its key, or one of tracking's
  // coordinate columns) is excluded from that same lane's role list — it can't also be
  // metadata for the lane it's already identifying — but stays selectable for the other
  // lane (e.g. the legacy schema's unusable/unclear/is_test/test_id/test_stratum columns
  // are each metadata for BOTH lanes at once).
  const isBehaviourStructural = (header: string) => header === mapping.timeColumn || header === mapping.behaviour.keyColumn
  const isTrackingStructural = (header: string) => !!tracking && (header === tracking.keyColumn || tracking.bboxColumns.includes(header))

  return (
    <div className="import-dialog__step">
      <div className="import-dialog__field-row">
        <label>Time column</label>
        <select value={mapping.timeColumn} onChange={(e) => setTimeColumn(e.target.value)}>
          <option value="" disabled>
            Choose…
          </option>
          {headers.map((header) => (
            <option key={header} value={header}>
              {header}
            </option>
          ))}
        </select>
      </div>

      <div className="import-dialog__field-row">
        <label>Behaviour key column</label>
        <select value={mapping.behaviour.keyColumn} onChange={(e) => setBehaviourKey(e.target.value)}>
          <option value="" disabled>
            Choose…
          </option>
          {headers.map((header) => (
            <option key={header} value={header}>
              {header}
            </option>
          ))}
        </select>
      </div>

      <label className="import-dialog__checkbox-row">
        <input type="checkbox" checked={tracking !== null} onChange={(e) => setTrackingEnabled(e.target.checked)} />
        This file has tracking data
      </label>

      {tracking && (
        <>
          <div className="import-dialog__field-row">
            <label>Tracking key column</label>
            <select value={tracking.keyColumn} onChange={(e) => setTrackingKey(e.target.value)}>
              <option value="" disabled>
                Choose…
              </option>
              {headers.map((header) => (
                <option key={header} value={header}>
                  {header}
                </option>
              ))}
            </select>
          </div>

          <div className="import-dialog__field-row">
            <label>Coordinates (x0, y0, x1, y1)</label>
            <div className="import-dialog__coords">
              {([0, 1, 2, 3] as const).map((index) => (
                <select key={index} value={tracking.bboxColumns[index]} onChange={(e) => setTrackingCoord(index, e.target.value)}>
                  <option value="" disabled>
                    …
                  </option>
                  {headers.map((header) => (
                    <option key={header} value={header}>
                      {header}
                    </option>
                  ))}
                </select>
              ))}
            </div>
          </div>
        </>
      )}

      <div className="import-dialog__columns-table">
        <div className="import-dialog__columns-header">
          <span>Column</span>
          <span>Behaviour role</span>
          <span>Tracking role</span>
        </div>
        {headers.map((header) => (
          <div key={header} className="import-dialog__columns-row">
            <span className="import-dialog__columns-name">{header}</span>
            {isBehaviourStructural(header) ? (
              <span className="import-dialog__columns-structural">— structural —</span>
            ) : (
              <select value={roleOf(mapping.behaviour, header)} onChange={(e) => setBehaviourRole(header, e.target.value as ColumnRole)}>
                <option value="unmapped">Unmapped</option>
                <option value="categorical">Categorical</option>
                <option value="numerical">Numerical</option>
              </select>
            )}
            {!tracking ? (
              <span className="import-dialog__columns-structural">—</span>
            ) : isTrackingStructural(header) ? (
              <span className="import-dialog__columns-structural">— structural —</span>
            ) : (
              <select value={roleOf(tracking, header)} onChange={(e) => setTrackingRole(header, e.target.value as ColumnRole)}>
                <option value="unmapped">Unmapped</option>
                <option value="categorical">Categorical</option>
                <option value="numerical">Numerical</option>
              </select>
            )}
          </div>
        ))}
      </div>

      <div className="import-dialog__actions">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" disabled={!canProceed} onClick={onNext}>
          Next
        </button>
      </div>
    </div>
  )
}
