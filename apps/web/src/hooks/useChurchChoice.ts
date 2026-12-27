import { useEffect, useState } from 'react'
import { fetchChurches } from '../api/auth'

/** 가입 화면의 교회 고르기 — 가입된 교회 목록에서 고르거나 직접 입력한다. value = 고른(입력한) 교회명.
 *  처음에는 아무 교회도 고르지 않는다: 첫 교회를 미리 골라 두면 그대로 가입해 남의 교회 이력을 보게 된다 (2026-12-27까지). */
export function useChurchChoice() {
  const [churches, setChurches] = useState<string[]>([])
  const [mode, setMode] = useState<'select' | 'new'>('select')
  const [church, setChurch] = useState('')
  const [newChurch, setNewChurch] = useState('')

  useEffect(() => {
    fetchChurches().then(list => {
      setChurches(list)
    }).catch(() => {
      // 목록 로딩 실패 시 직접 입력 모드로 전환
      setMode('new')
    })
  }, [])

  return {
    churches,
    mode,
    church,
    newChurch,
    setChurch,
    setNewChurch,
    typeNew: () => { setMode('new'); setNewChurch('') },
    pickFromList: () => { setMode('select'); setNewChurch('') },
    value: mode === 'new' ? newChurch.trim() : church,
  }
}

export type ChurchChoice = ReturnType<typeof useChurchChoice>
