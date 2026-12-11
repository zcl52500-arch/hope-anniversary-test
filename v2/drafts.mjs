import {draftDatabase} from './deployment.mjs'

const connection = new Promise((resolve,reject) => {
  const request = indexedDB.open(draftDatabase,1)
  request.onupgradeneeded = () => request.result.createObjectStore('drafts')
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

async function read(key) {
  const db = await connection
  return new Promise((resolve,reject) => {
    const request = db.transaction('drafts').objectStore('drafts').get(key)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export const readDraft = () => read('workspace')
export const readSnapshot = () => read('publication-preview')

async function update(expectedRevision,write) {
  const db = await connection
  return new Promise((resolve,reject) => {
    const transaction = db.transaction('drafts','readwrite')
    const store = transaction.objectStore('drafts')
    const current = store.get('workspace')
    let conflict
    current.onsuccess = () => {
      if ((current.result?.revision ?? null)!==expectedRevision) {
        conflict = Error('另一页面已保存资料。请保留当前未保存内容，核对后重新载入。')
        transaction.abort()
      } else write(store)
    }
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(conflict || transaction.error || Error('无法保存本机资料。'))
  })
}

export async function saveDraft(state) {
  const next = {...state,revision:crypto.randomUUID()}
  await update(state.revision ?? null,store=>{
    store.put(next,'workspace')
    store.delete('publication-preview')
  })
  return next
}

export const saveSnapshot = snapshot => update(snapshot.revision,store=>store.put(snapshot,'publication-preview'))

export const clearSnapshot = revision => update(revision ?? null,store=>store.delete('publication-preview'))

// Legacy storage is only opened at the editor's request and is never changed.
export async function readLegacyDraft() {
  return new Promise((resolve,reject)=>{
    const request = indexedDB.open('hope-exhibition-v2')
    request.onupgradeneeded = () => request.transaction.abort()
    request.onerror = () => {
      if (request.error?.name==='AbortError') resolve(undefined)
      else reject(request.error)
    }
    request.onsuccess = () => {
      const db = request.result
      if (!db.objectStoreNames.contains('drafts')) {
        db.close()
        resolve(undefined)
        return
      }
      const tx = db.transaction('drafts')
      const entry = tx.objectStore('drafts').get('workspace')
      entry.onsuccess = () => resolve(entry.result)
      entry.onerror = () => reject(entry.error)
      tx.oncomplete = tx.onabort = () => db.close()
    }
  })
}
