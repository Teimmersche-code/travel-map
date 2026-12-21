import { useId, useState } from 'react'
import { ActionButton, BottomSheet, GroupCard, Icon, WarningLine } from '../ui/controls'
import { useFormDismiss } from '../ui/form-dismiss'
import { avatarCode, avatarColors, avatarNames, type myProfile, type Portrait } from './member-profile'
import { saveMemberProfile } from './data'
import { offlineHint, useNetworkMessage, useOnline } from './online'
import { ServerWait, useAction } from './ui'

const hair = [
  'M7.5 9c1-1 3-1.5 4.5-3 1 1.5 3 2 4.5 2.5',
  'M7.5 9c2-1 3.5-2 4.5-3.5 1.2 1.8 3 2.8 4.5 3.5 M7.5 8.5 6.5 17l2-1 M16.5 8.5l1 8.5-2-1',
  'M9.5 5a2.5 2.5 0 1 1 5 0 M7.8 9c2-.5 3.7-1.6 4.2-3 1 1.7 2.4 2.5 4.2 3',
  'M7.5 8.5c1.8-.5 3.3-1.4 4.5-2.5 1 1.2 2.4 2 4.5 2.5 M8 10.5h3v2H8z M13 10.5h3v2h-3z M11 11h2',
  'M7 9c0-3 2-5 5-5s5 2 5 5H7z M17 9h3',
  'M7.5 9c2-.3 3.5-1.2 4.5-2.5 1.1 1.3 2.8 2 4.5 2.5 M8.1 13c1 2 2 1 3.9 1 1.8 0 3.2 1 3.9-1 M11 15.2h2',
  'M7 9V7a5 5 0 0 1 10 0v2z M7 7h10 M11 4v2 M13 4v2',
  'M9.5 11h.1 M14.4 11h.1',
  'M7.2 9a1.5 1.5 0 0 1 .6-2.5 1.5 1.5 0 0 1 2.7-1 1.6 1.6 0 0 1 3 0 1.5 1.5 0 0 1 2.7 1 1.5 1.5 0 0 1 .6 2.5',
  'M6 11V9a6 6 0 0 1 12 0v2 M5.5 10.5h2V14h-2z M16.5 10.5h2V14h-2z',
  'M7.5 9c2-1 3.5-2 4.5-3.5 1.2 1.8 3 2.8 4.5 3.5 M16.8 8c4 0 3 4 4 6-2.3-.3-3.5-2-3.7-3.2',
  'M7.5 8.5c2 0 3.5-1 4.5-2 1 1 2.8 2 4.5 2 M8 10.2h3.4v2H8z M12.6 10.2H16v2h-3.4z M11.4 10.8h1.2',
]

export function Avatar({ avatar }: { avatar: Portrait }) {
  return <span className="account-avatar" aria-hidden="true" data-avatar={avatarCode(avatar)}
    style={{ backgroundColor: avatarColors[avatar.color] }}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4.7 21c.3-2.3 2.2-3.8 5.2-4.3m4.2 0c3 .5 4.9 2 5.2 4.3" />
      <path fill="white" d="M7.5 9.5a4.5 4.7 0 1 1 9 0v2.8c0 2.5-2 4.4-4.5 4.4s-4.5-1.9-4.5-4.4z" />
      <path d={hair[avatar.person]} fill={avatar.person === 11 ? 'currentColor' : 'none'} />
      {avatar.person !== 5 && <path d="M10.8 14c.7.6 1.7.6 2.4 0" />}
    </svg>
  </span>
}

function ProfileEditor({ uid, profile, close }: {
  uid: string; profile: ReturnType<typeof myProfile>; close: () => void;
}) {
  const [name, setName] = useState(profile.name)
  const [avatar, setAvatar] = useState(profile.avatar)
  const code = avatarCode(avatar)
  const initial = avatarCode(profile.avatar)
  const action = useAction()
  const online = useOnline()
  const formId = useId()
  const dismiss = useFormDismiss({ name, code })
  return <>
    <BottomSheet title="編輯個人資料" close={() => { if (!action.busy) dismiss.request(close) }}
      formAction={{ formId, label: '儲存', disabled: !online || !name.trim() || action.busy, feedback: <ServerWait action={action} /> }}>
      <form className="sheet-form profile-editor" id={formId} onSubmit={event => {
        event.preventDefault()
        if (name.trim()) void action.run(async () => {
          await saveMemberProfile(uid, name.trim(), code === initial ? profile.chosen : code)
          close()
        }, error => error instanceof Error && !('code' in error) ? error.message : '無法儲存個人資料，請確認網路與行程權限後重試。', 'submit')
      }}>
        <div className="profile-avatar-preview"><Avatar avatar={avatar} /></div>
        <div role="group" aria-label="人像" className="portrait-options">
          {avatarNames.map((label, person) => <ActionButton key={label} variant="icon" aria-label={label} aria-pressed={person === avatar.person}
            onClick={() => setAvatar({ ...avatar, person })}><Avatar avatar={{ ...avatar, person }} /></ActionButton>)}
        </div>
        <div role="group" aria-label="底色" className="portrait-options">
          {avatarColors.map((fill, color) => <ActionButton key={fill} variant="icon" aria-label={`底色 ${color + 1}`} aria-pressed={color === avatar.color}
            onClick={() => setAvatar({ ...avatar, color })}><span className="portrait-swatch" style={{ background: fill }} /></ActionButton>)}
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

export function useProfileEdit(uid: string, profile: ReturnType<typeof myProfile>) {
  const online = useOnline()
  const [open, setOpen] = useState(false)
  const [notice, setNotice] = useNetworkMessage()
  return {
    button: <ActionButton variant="icon" aria-label="編輯個人資料" aria-disabled={!online}
      onClick={() => online ? setOpen(true) : setNotice(offlineHint)}><Icon name="pencil" /></ActionButton>,
    feedback: <>{notice && <WarningLine>{notice}</WarningLine>}
      {open && <ProfileEditor uid={uid} profile={profile} close={() => setOpen(false)} />}</>,
  }
}
