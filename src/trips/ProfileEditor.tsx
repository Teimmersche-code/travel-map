import { useEffect, useId, useState } from 'react'
import { ActionButton, BottomSheet, GroupCard, Icon, WarningLine } from '../ui/controls'
import { useFormDismiss } from '../ui/form-dismiss'
import type { myProfile } from './member-profile'
import { portraits, type Portrait } from './portraits'
import { saveMemberProfile } from './data'
import { offlineHint, useNetworkMessage, useOnline } from './online'
import { ServerWait, useAction } from './ui'

export function Avatar({ avatar }: { avatar: Portrait }) {
  return <span className="account-avatar" aria-hidden="true" data-avatar={avatar.code}
    style={{ backgroundColor: avatar.bg }}>
    <img src={'/avatars/' + avatar.code + '.webp'} alt="" />
  </span>
}

function ProfileEditor({ uid, profile, close }: {
  uid: string; profile: ReturnType<typeof myProfile>; close: () => void;
}) {
  const [name, setName] = useState(profile.name)
  const [avatar, setAvatar] = useState(profile.avatar)
  const [chosen, setChosen] = useState(profile.chosen)
  const action = useAction()
  const online = useOnline()
  const formId = useId()
  const dismiss = useFormDismiss({ name, chosen })
  return <>
    <BottomSheet title="編輯個人資料" close={() => { if (!action.busy) dismiss.request(close) }}
      formAction={{ formId, label: '儲存', disabled: !online || !name.trim() || action.busy, feedback: <ServerWait action={action} /> }}>
      <form className="sheet-form profile-editor" id={formId} onSubmit={event => {
        event.preventDefault()
        if (name.trim()) void action.run(async () => {
          await saveMemberProfile(uid, name.trim(), chosen)
          close()
        }, error => error instanceof Error && !('code' in error) ? error.message : '無法儲存個人資料，請確認網路與行程權限後重試。', 'submit')
      }}>
        <div className="profile-avatar-preview"><Avatar avatar={avatar} /></div>
        <div role="group" aria-label="角色" className="portrait-options">
          {portraits.map(portrait => <ActionButton key={portrait.code} variant="icon" aria-label={portrait.name}
            aria-pressed={portrait.code === avatar.code} onClick={() => { setAvatar(portrait); setChosen(portrait.code) }}>
            <Avatar avatar={portrait} />
          </ActionButton>)}
        </div>
        <GroupCard rows><label className="ui-field-row"><input required maxLength={60} aria-label="顯示名稱" placeholder="顯示名稱"
          value={name} onChange={event => setName(event.target.value)} /></label></GroupCard>
        <small className="ui-fine-print">會套用到你所有的行程（已封存的行程除外）</small>
        {action.error && <WarningLine>{action.error}</WarningLine>}
      </form>
    </BottomSheet>
    {dismiss.confirmation}
  </>
}

export function useProfileEdit(uid: string, profile: ReturnType<typeof myProfile>, ready: boolean) {
  const online = useOnline()
  const [state, setState] = useState<'closed' | 'waiting' | 'editing'>('closed')
  const [notice, setNotice] = useNetworkMessage()
  useEffect(() => {
    if (state === 'waiting' && ready) setState('editing')
  }, [state, ready])
  return {
    button: <ActionButton variant="icon" aria-label="編輯個人資料" aria-disabled={!online}
      onClick={() => online ? setState(ready ? 'editing' : 'waiting') : setNotice(offlineHint)}><Icon name="pencil" /></ActionButton>,
    feedback: <>{notice && <WarningLine>{notice}</WarningLine>}
      {state === 'waiting' && <p role="status">正在讀取個人資料…</p>}
      {state === 'editing' && <ProfileEditor uid={uid} profile={profile} close={() => setState('closed')} />}</>,
  }
}
