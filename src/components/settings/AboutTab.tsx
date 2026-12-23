import { useState } from 'react'

import { createSettings } from '../../utils/defaults'
import { ConfirmDialog } from '../Dialog'
import { SettingRow } from '../FormControls'

export function AboutTab({ onReset }: { onReset: () => void }) {
  const [isConfirming, setIsConfirming] = useState(false)
  const { grid_columns: columns, grid_gap: gap } = createSettings()

  return (
    <>
      <SettingRow label="Browser Launchpad" hint="Your own dashboard on every new tab.">
        <span className="meta">Version {chrome.runtime.getManifest().version}</span>
      </SettingRow>
      <SettingRow label="Reset to defaults" hint="Theme and layout. Pages and widgets stay.">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setIsConfirming(true)}>
          Reset
        </button>
      </SettingRow>

      {isConfirming && (
        <ConfirmDialog
          title="Reset to defaults?"
          confirmLabel="Reset"
          danger
          onCancel={() => setIsConfirming(false)}
          onConfirm={() => {
            setIsConfirming(false)
            onReset()
          }}
        >
          The theme goes back to Modern Light with {columns} columns and {gap} px between widgets. Your pages,
          widgets and Google connection stay as they are.
        </ConfirmDialog>
      )}
    </>
  )
}
