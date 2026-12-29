// 셋리스트 저장 테스트(projectStore.test.ts)용 localStorage·sessionStorage — 브라우저처럼 저장한 키가 Object.keys에 보인다.
// 이름이 *.test.ts가 아니라 npm test가 따로 돌리지 않는다.

/** 빈 저장소. refuses가 true인 키는 저장하지 못한다 (가득 찬 저장소) */
export function newStorage(refuses: (key: string) => boolean = () => false): Storage {
  return Object.create({
    getItem(key: string) { return Object.hasOwn(this, key) ? this[key] : null },
    setItem(key: string, value: string) {
      if (refuses(key)) throw new DOMException('저장 공간이 없다', 'QuotaExceededError')
      this[key] = String(value)
    },
    removeItem(key: string) { delete this[key] },
  })
}

/** 전역 저장소를 바꾼다. 'blocked'면 브라우저가 막은 것 — 읽기만 해도 오류가 난다 */
export function setStorage(name: 'localStorage' | 'sessionStorage', storage: Storage | 'blocked'): void {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    get() {
      if (storage === 'blocked') throw new DOMException('막혀 있다', 'SecurityError')
      return storage
    },
  })
}
