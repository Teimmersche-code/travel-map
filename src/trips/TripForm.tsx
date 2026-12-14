import { offlineHint, useOnline } from './online'
import { useState } from 'react'
import type { Details } from './data'
import { useAction } from './ui'
import { countryLimit, countryName, searchCountries } from './countries'
import { ActionButton, BottomSheet, CardAction, DateTimeField, FormTopBar, GroupCard, Icon, WarningLine } from '../ui/controls'
import { useFormDismiss } from '../ui/form-dismiss'

function CountryTags({ selected, remove }: { selected: string[]; remove: (code: string) => void }) {
  return <div className="country-tags">{selected.map(code => <span key={code}>{countryName(code)}
    <ActionButton variant="icon" aria-label={`移除${countryName(code)}`} onClick={() => remove(code)}><Icon name="close" /></ActionButton></span>)}</div>
}

function CountryPicker({ selected, toggle, close }: { selected: string[]; toggle: (code: string) => void; close: () => void }) {
  const [search, setSearch] = useState('')
  const rows = searchCountries(search)
  return <BottomSheet title="選擇國家" backLabel="返回行程表單" close={close}>
    <div className="sheet-form country-picker">
      <label>搜尋國家<input type="search" placeholder="中文、英文或國家代碼" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <GroupCard title="已選"><CountryTags selected={selected} remove={toggle} />{!selected.length && <p className="ui-fine-print">尚未選擇</p>}</GroupCard>
      {selected.length >= countryLimit && <p role="status">已選滿 10 個國家。</p>}
      <GroupCard title="全部">{rows.length ? <ul className="plain-list">{rows.map(code => <li key={code}>
        <ActionButton className="settings-row" aria-pressed={selected.includes(code)}
          disabled={selected.length >= countryLimit && !selected.includes(code)} onClick={() => toggle(code)}>
          <span>{countryName(code)}</span><small>{code}{selected.includes(code) && ' · 已選'}</small>
        </ActionButton></li>)}</ul> : <p>找不到符合的國家。</p>}</GroupCard>
    </div>
  </BottomSheet>
}

export function TripForm({ initial, save, cancel, restoreError }: {
  initial?: Details, save: (details: Details) => Promise<void>, cancel: () => void, restoreError?: string,
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [start, setStart] = useState(initial?.startDate ?? '')
  const [end, setEnd] = useState(initial?.endDate ?? '')
  const [timezone, setTimezone] = useState(initial?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone)
  const [countries, setCountries] = useState(initial?.countries ?? [])
  const [countryPicker, setCountryPicker] = useState(false)
  const online = useOnline()
  const action = useAction()
  const dismiss = useFormDismiss({ name, start, end, timezone, countries })
  const toggleCountry = (code: string) => setCountries(list => list.includes(code) ? list.filter(item => item !== code) :
    list.length < countryLimit ? [...list, code] : list)
  return <><form className="sheet-form" onSubmit={event => {
    event.preventDefault()
    if (!navigator.onLine) { action.setError(offlineHint); return }
    const zone = timezone.trim()
    try { new Intl.DateTimeFormat('zh-TW', { timeZone: zone }) }
    catch { action.setError('請輸入有效的時區，例如 Asia/Taipei。'); return }
    void action.run(() => save({ name: name.trim(), startDate: start || null, endDate: end || null, timezone: zone, countries }),
      '儲存失敗，請確認網路與行程權限後重試。')
  }}>
    <FormTopBar title={initial ? '編輯行程' : '新增行程'} cancel={() => { if (!action.busy) dismiss.request(cancel) }}
      submit={initial ? '儲存' : '建立'} disabled={action.busy || !online || !name.trim()} />
    {restoreError && <WarningLine>{restoreError}</WarningLine>}
    {!online && <p className="ui-fine-print">需要網路</p>}
    <GroupCard rows>
      <label className="ui-field-row"><input placeholder="行程名稱" aria-label="行程名稱" required maxLength={100}
        value={name} onChange={e => setName(e.target.value)} /></label>
      <DateTimeField label="出發日期" value={start} max={end || undefined} onChange={setStart} />
      <DateTimeField label="回程日期" value={end} min={start || undefined} onChange={setEnd} />
    </GroupCard>
    <GroupCard rows title="國家">
      {countries.map(code => <div key={code} className="ui-field-row"><span>{countryName(code)}</span>
        <ActionButton variant="icon" aria-label={`移除${countryName(code)}`} onClick={() => toggleCountry(code)}>
          <Icon name="close" />
        </ActionButton>
      </div>)}
      {countries.length >= countryLimit && <small className="ui-field-note ui-fine-print">已選滿 10 個國家。</small>}
      <CardAction add disabled={countries.length >= countryLimit} onClick={() => setCountryPicker(true)}>＋ 新增國家</CardAction>
    </GroupCard>
    {initial && <GroupCard rows>
      <label className="ui-field-row"><span>備用時區</span>
        <input required maxLength={100} autoCapitalize="none" spellCheck={false} value={timezone} onChange={e => setTimezone(e.target.value)} />
      </label>
      <small className="ui-field-note ui-fine-print">連線查詢依出發地點自動判斷時區，判斷不出時才使用</small>
    </GroupCard>}
    {action.error && <WarningLine>{action.error}</WarningLine>}
  </form>{countryPicker && <CountryPicker selected={countries} toggle={toggleCountry} close={() => setCountryPicker(false)} />}
    {dismiss.confirmation}</>
}
