import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Music } from 'lucide-react'
import { requestChurchDrive, type ChurchDrive } from '../../api/sheets'
import { errorText } from '../../lib/errorText'

/** 악보 드라이브를 아직 쓰지 않는 교회 — 폴더 링크 신청, 신청했으면 승인 대기 (링크는 고칠 수 있다) */
export function DriveRequest({ drive }: { drive: ChurchDrive }) {
  const qc = useQueryClient()
  const [url, setUrl] = useState(drive.folder_url)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const pending = drive.status === 'pending'

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      await requestChurchDrive(url.trim())
      await qc.invalidateQueries({ queryKey: ['church-drive'] })
    } catch (err) {
      setError(errorText(err, '신청하지 못했습니다.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="h-full overflow-y-auto px-4 py-8">
      <div className="mx-auto max-w-md bg-white border border-neutral-200 rounded-2xl p-6 flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <Music className="w-5 h-5 text-primary-500" />
          <h2 className="text-base font-bold text-neutral-800">우리 교회 악보 드라이브</h2>
        </div>
        {pending
          ? <p role="status" className="text-xs font-medium text-primary-700 bg-primary-50 rounded-lg p-2.5">신청했어요. 관리자가 승인하면 쓸 수 있어요.</p>
          : <p className="text-xs text-neutral-500">교회의 Google Drive 폴더를 연결하면 우리 교회 악보를 따로 관리할 수 있어요.</p>}
        <ol className="list-decimal pl-4 text-xs text-neutral-500 space-y-1">
          <li>Google Drive에서 교회 악보 폴더의 공유를 '링크가 있는 모든 사용자 · 뷰어'로 바꿔요.</li>
          <li>앱에서 올린 악보도 폴더에 넣으려면 {drive.server_account
            ? <b className="text-neutral-700 break-all">{drive.server_account}</b>
            : '관리자가 알려 주는 Google 계정'}을 편집자로 추가해요.</li>
          <li>폴더 링크를 붙여 넣고 신청해요.</li>
        </ol>
        <form onSubmit={handleSubmit} className="flex flex-col gap-2">
          <input
            type="url"
            aria-label="교회 폴더 링크"
            value={url}
            onChange={e => setUrl(e.target.value)}
            placeholder="https://drive.google.com/drive/folders/…"
            className="border border-neutral-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-primary-400"
          />
          {error && <p role="alert" className="text-xs text-danger-500">{error}</p>}
          <button
            type="submit"
            disabled={saving || !url.trim() || url.trim() === drive.folder_url}
            className="bg-primary-600 text-white rounded-lg py-2 text-sm font-semibold hover:bg-primary-700 disabled:bg-neutral-100 disabled:text-neutral-400 cursor-pointer disabled:cursor-not-allowed"
          >
            {saving ? '신청 중...' : pending ? '링크 바꾸기' : '신청'}
          </button>
        </form>
      </div>
    </div>
  )
}
