import { offlineHint, useOnline } from './online'
import { useMemo, useState } from 'react'
import type { Details } from './data'
import { ServerWait, useAction } from './ui'
import { countryLimit, countryName, searchCountries } from './countries'
import { ActionButton, BottomSheet, CardAction, DateFields, FormTopBar, GroupCard, Icon, WarningLine } from '../ui/controls'
import { useFormDismiss } from '../ui/form-dismiss'
import { allTimezones, countryTimezones, deviceTimezone, distinctTimezones, timezoneDifference, timezoneName } from '../ui/timezone'
import { dateIsSelectable } from '../ui/calendar-dates'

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

function TimezonePicker({ countries, zone, start, end, select, close }: {
  countries: string[]; zone: string; start: string; end: string; select: (zone: string) => void; close: () => void;
}) {
  const [search, setSearch] = useState('')
  const term = search.trim().toLocaleLowerCase('zh-TW')
  const { groups, other, matches } = useMemo(() => {
    const names = new Set<string>()
    const groups = countries.map(code => ({
      label: countryName(code),
      zones: distinctTimezones(countryTimezones(code), names),
    })).filter(group => group.zones.length)
    const covered = new Set(groups.flatMap(group => group.zones))
    const other = allTimezones()?.filter(value => !covered.has(value) && value !== zone)
    const matches = (value: string) => !term || timezoneName(value).toLocaleLowerCase('zh-TW').includes(term) ||
      value.replaceAll('_', ' ').toLocaleLowerCase('en').includes(term)
    return { groups, other, matches }
  }, [countries, zone, term])
  const inGroups = groups.some(group => group.zones.includes(zone))
  const parts = [
    ...(zone && !inGroups ? [{ label: '目前的當地時區', zones: [zone] }] : []),
    ...groups,
    ...(other ? [{ label: '其他時區', zones: term ? other : [] }] : []),
  ]
  return <BottomSheet title="當地時區" backLabel="返回行程表單" close={close}>
    <div className="sheet-form country-picker timezone-picker">
      <label>搜尋時區或城市<input type="search" placeholder="搜尋時區或城市" value={search}
        onChange={event => setSearch(event.target.value)} /></label>
      {parts.map(({ label, zones }) => {
        const shown = zones.filter(matches)
        return (shown.length > 0 || label === '其他時區') && <GroupCard key={label} title={label} rows>
          {shown.length ? <ul className="plain-list">{shown.map(value => <li key={value}>
            <ActionButton className="settings-row timezone-row" aria-pressed={value === zone} onClick={() => select(value)}>
              <span>{timezoneName(value)}<small>{timezoneDifference(value, start, end)}</small></span>
              {value === zone && <Icon name="check" />}
            </ActionButton>
          </li>)}</ul> : <p className="ui-fine-print">{term ? '找不到符合的時區。' : '輸入時區或城市搜尋。'}</p>}
        </GroupCard>
      })}
    </div>
  </BottomSheet>
}

export function TripForm({ initial, save, cancel, restoreError }: {
  initial?: Details, save: (details: Details) => Promise<void>, cancel: () => void, restoreError?: string,
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [start, setStart] = useState(initial?.startDate ?? '')
  const [end, setEnd] = useState(initial?.endDate ?? '')
  const [timezone, setTimezone] = useState(initial?.timezone ?? deviceTimezone)
  const [timezonePicker, setTimezonePicker] = useState(false)
  const [manualTimezone, setManualTimezone] = useState(false)
  const [multipleCountry, setMultipleCountry] = useState('')
  const [countries, setCountries] = useState(initial?.countries ?? [])
  const [countryPicker, setCountryPicker] = useState(false)
  const online = useOnline()
  const action = useAction()
  const dismiss = useFormDismiss({ name, start, end, timezone, countries })
  const toggleCountry = (code: string) => {
    const next = countries.includes(code) ? countries.filter(item => item !== code) :
      countries.length < countryLimit ? [...countries, code] : countries
    setCountries(next)
    if (manualTimezone || next[0] === countries[0]) return
    const zones = next[0] ? distinctTimezones(countryTimezones(next[0])) : [deviceTimezone()]
    setMultipleCountry(zones.length > 1 ? next[0] : '')
    if (zones.length) setTimezone(zones.length === 1 ? zones[0] : '')
    else if (!timezone) setTimezone(initial?.timezone ?? deviceTimezone())
  }
  return <><form className="sheet-form" onSubmit={event => {
    event.preventDefault()
    if (!navigator.onLine) { action.setError(offlineHint); return }
    if (!dateIsSelectable(end || null, { min: start })) {
      action.setError('回程日期不可早於出發日期。')
      return
    }
    const zone = timezone.trim()
    if (!zone) return
    try { new Intl.DateTimeFormat('zh-TW', { timeZone: zone }) }
    catch { action.setError('請選擇有效的當地時區。'); return }
    void action.run(() => save({ name: name.trim(), startDate: start || null, endDate: end || null, timezone: zone, countries }),
      '儲存失敗，請確認網路與行程權限後重試。', 'submit')
  }}>
    <FormTopBar title={initial ? '編輯行程' : '新增行程'} cancel={() => { if (!action.busy) dismiss.request(cancel) }}
      submit={initial ? '儲存' : '建立'} disabled={action.busy || !online || !name.trim() || !timezone} />
    <ServerWait action={action} />
    {restoreError && <WarningLine>{restoreError}</WarningLine>}
    {!online && <p className="ui-fine-print">需要網路</p>}
    <GroupCard rows>
      <label className="ui-field-row"><input placeholder="行程名稱" aria-label="行程名稱" required maxLength={100}
        value={name} onChange={e => setName(e.target.value)} /></label>
      <DateFields fields={[
        { label: '出發日期', value: start, max: end || undefined, onChange: setStart },
        { label: '回程日期', value: end, min: start || undefined, onChange: setEnd },
      ]} />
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
    <GroupCard rows title="當地時區">
      <ActionButton className="settings-row timezone-row" aria-label="選擇當地時區" onClick={() => setTimezonePicker(true)}>
        <span>{timezone ? timezoneName(timezone) : <span className="ui-fine-print">請選擇</span>}</span><span aria-hidden="true">›</span>
      </ActionButton>
      <small className="ui-field-note ui-fine-print">{multipleCountry ? `${countryName(multipleCountry)}有不只一個時區，請選擇` :
        '用來估算當地時間。連線查詢會依地點自動判斷時區。'}</small>
    </GroupCard>
    {action.error && <WarningLine>{action.error}</WarningLine>}
  </form>{countryPicker && <CountryPicker selected={countries} toggle={toggleCountry} close={() => setCountryPicker(false)} />}
    {timezonePicker && <TimezonePicker countries={countries} zone={timezone} start={start} end={end} close={() => setTimezonePicker(false)}
      select={zone => { setTimezone(zone); setManualTimezone(true); setMultipleCountry(''); setTimezonePicker(false) }} />}
    {dismiss.confirmation}</>
}
