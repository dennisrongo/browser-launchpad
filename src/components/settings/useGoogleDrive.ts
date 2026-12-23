import { useCallback, useEffect, useState } from 'react'

import type { GoogleDriveSyncState } from '../../services/googleDriveSync'
import {
  disconnectGoogleDrive,
  initiateGoogleDriveAuth,
  isGoogleDriveAuthorized,
  pullAndMergeFromGoogleDrive,
  resetGoogleDriveSyncState,
  restoreLocalDataFromGoogleDrive,
  syncLocalDataToGoogleDrive,
} from '../../services/googleDriveSync'
import { useStorageValue } from '../../hooks/useStorageValue'

async function syncBothWays(): Promise<void> {
  await pullAndMergeFromGoogleDrive()
  await syncLocalDataToGoogleDrive()
}

const ACTIONS = {
  connect: async () => {
    await initiateGoogleDriveAuth()
    await syncBothWays()
  },
  sync: syncBothWays,
  restore: restoreLocalDataFromGoogleDrive,
  disconnect: async () => {
    await disconnectGoogleDrive()
    await resetGoogleDriveSyncState()
  },
}

export type DriveAction = keyof typeof ACTIONS

export interface GoogleDrive {
  isConnected: boolean | null
  lastSyncedAt: string | null
  error: string | null
  busyAction: DriveAction | null
  run: (action: DriveAction) => Promise<void>
}

export function useGoogleDrive(): GoogleDrive {
  const [syncState] = useStorageValue<GoogleDriveSyncState>('google_drive_sync_state')
  const [isConnected, setIsConnected] = useState<boolean | null>(null)
  const [busyAction, setBusyAction] = useState<DriveAction | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const checkConnection = useCallback(async () => setIsConnected(await isGoogleDriveAuthorized()), [])

  useEffect(() => {
    void checkConnection()
  }, [checkConnection, syncState])

  const run = async (action: DriveAction) => {
    setBusyAction(action)
    setActionError(null)
    try {
      await ACTIONS[action]()
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error))
    }
    await checkConnection()
    setBusyAction(null)
  }

  // Automatic sync also records an error for people who never connected Drive.
  const lastSyncedAt = syncState?.lastSyncedAt ?? null
  const syncError = isConnected || lastSyncedAt ? syncState?.lastError ?? null : null

  return { isConnected, lastSyncedAt, error: actionError ?? syncError, busyAction, run }
}
