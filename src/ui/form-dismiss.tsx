import { createContext, useContext, useLayoutEffect, useState, type RefObject } from 'react'
import { BottomSheet, CardAction, GroupCard } from './controls'
import { hasFormChanges } from './form-changes'

export type FormExit = (leave: () => void) => void
export const FormDismissContext = createContext<RefObject<Set<FormExit>> | null>(null)

export function useFormExit(): FormExit {
  const scope = useContext(FormDismissContext)
  return leave => {
    const guard = scope && Array.from(scope.current).at(-1)
    if (guard) guard(leave)
    else leave()
  }
}

export function useFormDismiss(values: unknown, defaultValues?: unknown) {
  const [opened] = useState(() => values)
  const [exit, setExit] = useState<() => void>()
  const scope = useContext(FormDismissContext)
  const changed = hasFormChanges(defaultValues ?? opened, values)
  const request: FormExit = leave => {
    if (changed) setExit(() => leave)
    else leave()
  }

  // Workspace controls outside forms can also close a modified inline editor.
  useLayoutEffect(() => {
    if (!scope || !changed) return
    const guard: FormExit = leave => setExit(() => leave)
    const guards = scope.current
    guards.add(guard)
    return () => { guards.delete(guard) }
  }, [scope, changed])

  const keepEditing = () => setExit(undefined)
  return {
    request,
    confirmation: exit && <BottomSheet className="discard-sheet" title="要放棄未儲存的內容嗎？" close={keepEditing} hideClose>
      <GroupCard rows>
        <CardAction destructive onClick={() => { keepEditing(); exit() }}>放棄</CardAction>
        <CardAction onClick={keepEditing}>繼續編輯</CardAction>
      </GroupCard>
    </BottomSheet>,
  }
}
