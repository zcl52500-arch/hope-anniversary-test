import {collections, filePattern, isPublic, publicData, refs, safeUrl, validThemeIds} from './model.mjs'

const jsonPath = 'data/exhibition.json'
const groupSizes = {single:1, double:2, text:1}

export function mediaPaths(db) {
  return new Set([...db.media,...db.documents].flatMap(item=>[item.url,item.display])
    .filter(path=>filePattern.test(path || '')))
}

export async function preparePublication(state, loadExistingFile, day = new Date().toISOString().slice(0,10)) {
  const {db,baseline} = state
  const issues = []
  const index = Object.fromEntries(refs.map(key=>[key,new Map(db[key].map(record=>[record.id,record]))]))
  const checkReference = (key,id,label,picture=false) => {
    const target = index[key].get(id)
    if (!target) issues.push(label+'：找不到 '+id+'。')
    else if (!isPublic(target)) {
      const reason = target.rights==='restricted'?'不适合公开':target.rights==='confirmed'?'尚未标记为已发布':'授权待确认'
      issues.push(label+'：「'+target.title+'」'+reason+'。')
    } else if (picture && target.type!=='图片') issues.push(label+'：「'+target.title+'」需要是图片。')
  }

  for (const key of refs) {
    for (const record of db[key].filter(item=>item.status==='published')) {
      const label = collections[key]+'「'+record.title+'」'
      if (!isPublic(record)) issues.push(label+'：公开授权尚未确认。')
      if (key==='content' && Object.hasOwn(record,'themeIds') && !validThemeIds(record.themeIds)) {
        issues.push(label+'：主题展区归属包含无效或重复的 ID。')
      }
      if (!record.source?.trim()) issues.push(label+'：请填写可公开的来源。')
      if (key==='media' || key==='documents') {
        if (!safeUrl(record.url,'https://preview.invalid/')) issues.push(label+'：缺少有效的文件或 HTTPS 地址。')
        if (record.display && !safeUrl(record.display,'https://preview.invalid/')) issues.push(label+'：展示文件地址无效。')
      }

      for (const ref of refs) {
        for (const id of record[ref] || []) checkReference(ref,id,label+'的关联'+collections[ref])
      }
      if (record.cover) checkReference('media',record.cover,label+'的封面',true)
      for (const [number,group] of (record.groups || []).entries()) {
        const groupLabel = label+'的照片组 '+(number+1)
        const count = group.images.length
        if (group.layout==='grid' ? count===0 : count!==groupSizes[group.layout]) {
          issues.push(groupLabel+'：图片数量与版式不符。')
        }
        for (const id of group.images) checkReference('media',id,groupLabel,true)
      }
    }
  }

  const candidates = publicData(db)
  const paths = mediaPaths(candidates)
  for (const record of [...db.media,...db.documents].filter(item=>!isPublic(item))) {
    for (const path of new Set([record.url,record.display])) {
      if (paths.has(path)) issues.push('文件 '+path+' 也被非公开资料「'+record.title+'」使用，请核验并分开资料引用。')
    }
  }
  if (issues.length) return {issues}

  const newDates = []
  for (const key of refs) {
    const previous = new Map(baseline[key].map(record=>[record.id,record]))
    for (const record of candidates[key]) {
      const prior = previous.get(record.id)
      const firstDate = prior?.firstPublishedAt || record.firstPublishedAt
      if (firstDate) record.firstPublishedAt = firstDate
      else if (!prior) {
        record.firstPublishedAt = day
        newDates.push([key,record.id])
      }
    }
  }

  const existing = mediaPaths(baseline)
  const files = {}
  for (const path of paths) {
    try {
      const blob = state.files[path] || (existing.has(path) && await loadExistingFile(path))
      if (!(blob instanceof Blob) || !blob.size) throw Error('文件为空或丢失')
      files[path] = blob
    } catch {
      issues.push('找不到公开快照需要的文件 '+path+'。')
    }
  }
  if (issues.length) return {issues}

  const json = JSON.stringify(candidates,null,2)+'\n'
  files[jsonPath] = new Blob([json],{type:'application/json'})
  return {issues, snapshot:{
    id:crypto.randomUUID(), revision:state.revision ?? null, baseline:structuredClone(baseline),
    json, files, date:day, newDates
  }}
}

export function assertCurrent(snapshot,state,day = new Date().toISOString().slice(0,10)) {
  if (!snapshot || snapshot.revision!==(state?.revision ?? null) ||
      (snapshot.newDates.length && snapshot.date!==day)) {
    throw Error('公开版预览已失效，请重新生成。')
  }
}

export function publishedDraft(state,snapshot) {
  const baseline = JSON.parse(snapshot.json)
  const db = {...state.db}
  for (const key of refs) {
    const dates = new Map(baseline[key].map(record=>[record.id,record.firstPublishedAt]))
    db[key] = db[key].map(record=>dates.get(record.id) ? {...record,firstPublishedAt:dates.get(record.id)} : record)
  }
  return {...state,db,baseline}
}
