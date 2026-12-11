import {filePattern,refs} from './model.mjs'
import {mediaPaths} from './publication.mjs'

const format = 'hope-exhibition-draft'
const object = value => value && typeof value==='object' && !Array.isArray(value)
const strings = value => Array.isArray(value) && value.every(item=>typeof item==='string')

async function checksum(payload) {
  const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(payload)))
  return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('')
}

function checkDatabase(db) {
  if (!object(db) || db.version!==2 || !Array.isArray(db.categories)) throw Error('备份的档案数据格式不受支持。')
  for (const key of ['categories',...refs]) {
    const records = db[key]
    if (!Array.isArray(records) || records.some(record=>!object(record) ||
        typeof record.id!=='string' || !record.id || typeof record.title!=='string')) {
      throw Error('备份缺少有效的 '+key+' 记录。')
    }
    if (new Set(records.map(record=>record.id)).size!==records.length) throw Error('备份包含重复的记录 ID。')
    for (const record of records) {
      for (const ref of refs) {
        if (record[ref]!==undefined && !strings(record[ref])) throw Error('备份的关联记录格式有误。')
      }
      if (record.groups!==undefined && (!Array.isArray(record.groups) ||
          record.groups.some(group=>!object(group) || !strings(group.images) || typeof group.layout!=='string'))) {
        throw Error('备份的照片组格式有误。')
      }
    }
  }
}

function encode(bytes) {
  const parts = []
  for (let offset=0;offset<bytes.length;offset+=16384) {
    parts.push(String.fromCharCode(...bytes.subarray(offset,offset+16384)))
  }
  return btoa(parts.join(''))
}

function requiredPaths(db,baseline) {
  return new Set([...mediaPaths(db),...mediaPaths(baseline)])
}

export async function exportDraftBackup(state, loadPublishedFile) {
  checkDatabase(state.db)
  checkDatabase(state.baseline)
  const paths = new Set([...Object.keys(state.files),...requiredPaths(state.db,state.baseline)])
  const published = mediaPaths(state.baseline)
  const files = {}
  for (const path of paths) {
    if (!filePattern.test(path)) throw Error('备份包含不支持的文件路径。')
    try {
      const file = state.files[path] || (published.has(path) && await loadPublishedFile(path))
      if (!(file instanceof Blob) || !file.size) throw Error('文件不存在')
      files[path] = {type:file.type,data:encode(new Uint8Array(await file.arrayBuffer()))}
    } catch {
      throw Error('无法完成备份，缺少文件 '+path+'。')
    }
  }
  const payload = {format,version:1,db:state.db,baseline:state.baseline,files}
  return new Blob([JSON.stringify({payload,sha256:await checksum(payload)})],{type:'application/json'})
}

export async function readDraftBackup(file) {
  let envelope
  try {envelope = JSON.parse(await file.text())}
  catch {throw Error('备份无法读取，请选择完整的 JSON 备份。')}
  const payload = envelope?.payload
  if (payload?.format!==format || payload.version!==1) throw Error('此草稿备份版本不受支持。')
  if (await checksum(payload)!==envelope.sha256) throw Error('备份完整性校验失败，现有草稿已保留。')
  const {db,baseline} = payload
  checkDatabase(db)
  checkDatabase(baseline)
  if (!object(payload.files)) throw Error('备份缺少文件清单。')
  const files = Object.create(null)
  for (const [path,file] of Object.entries(payload.files)) {
    if (!filePattern.test(path) || typeof file?.type!=='string' || typeof file?.data!=='string' || !file.data) {
      throw Error('备份文件记录无效：'+path)
    }
    try {
      files[path] = new Blob([Uint8Array.from(atob(file.data),char=>char.charCodeAt(0))],{type:file.type})
    } catch {throw Error('备份文件内容无效：'+path)}
  }
  for (const path of requiredPaths(db,baseline)) {
    if (!files[path]?.size) throw Error('备份缺少文件 '+path+'。')
  }
  return {db,baseline,files}
}
