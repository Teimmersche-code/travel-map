import { useLayoutEffect, useState } from 'react'
import { beginOperation } from '../app-update'
import { confirmExit, guardNavigation } from '../navigation'
import { BottomSheet, CardAction, GroupCard } from './controls'
import { hasFormChanges } from './form-changes'

export type FormExit = (leave: () => void) => void
export const useFormExit = () => confirmExit

export function useFormDismiss(values: unknown, defaultValues?: unknown) {
  const [opened] = useState(() => values)
  const [exit, setExit] = useState<() => void>()
  const changed = hasFormChanges(defaultValues ?? opened, values)
  const request: FormExit = leave => {
    if (changed) setExit(() => leave)
    else leave()
  }

  useLayoutEffect(() => {
    if (!changed) return
    const release = guardNavigation(leave => setExit(() => leave))
    const finish = beginOperation()
    return () => { release(); finish() }
  }, [changed])

  const keepEditing = () => setExit(undefined)
  return {
    request,
    confirmation: exit && <BottomSheet title="要放棄未儲存的內容嗎？" close={keepEditing} hideClose>
      <GroupCard rows>
        <CardAction destructive onClick={() => { keepEditing(); exit() }}>放棄</CardAction>
        <CardAction onClick={keepEditing}>繼續編輯</CardAction>
      </GroupCard>
    </BottomSheet>,
  }
}
