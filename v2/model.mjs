export const collections = {
  content: '内容', people: '人物', projects: '项目', events: '历史事件',
  media: '媒体', documents: '文献与档案'
}
export const refs = Object.keys(collections)
export const types = {story:'人物故事', practice:'实践记录', event:'历史事件', opinion:'观点文章', archive:'档案资料'}
export const themes = [
  {id:'why', title:'我们为什么出发', categories:['why']},
  {id:'action', title:'我们如何一起行动', categories:['explorations']},
  {id:'people-future', title:'一起走过的人与未来', categories:['stories','teachers','partners','after-ten-years']}
]
const knownThemes = new Set(themes.map(theme=>theme.id))

export function validThemeIds(ids) {
  return Array.isArray(ids) && [...ids].every(id=>knownThemes.has(id)) && new Set(ids).size===ids.length
}

export function themeIdsFor(record) {
  if (!Object.hasOwn(record,'themeIds')) {
    return themes.filter(theme=>theme.categories.includes(record.category)).map(theme=>theme.id)
  }
  if (!Array.isArray(record.themeIds)) return []
  return [...new Set(record.themeIds.filter(id=>knownThemes.has(id)))]
}

export const archiveTypes = ['图片','视频','音频','文献','作品','媒体报道','历史文件']
export const isPublic = record => record.rights === 'confirmed' && record.status === 'published'
export const filePattern = /^v2\/media\/[a-z0-9-]+\.(?:jpg|jpeg|png|webp|gif|pdf)$/i

export function safeUrl(value, base) {
  if (!value) return null
  if (/^https:\/\//i.test(value)) {
    try { return new URL(value).href } catch { return null }
  }
  return filePattern.test(value) ? new URL(value, base).href : null
}

export function publicData(db) {
  const data = {version:2, categories:db.categories}
  const ids = Object.fromEntries(refs.map(key => [key, new Set(db[key].filter(isPublic).map(item => item.id))]))
  for (const key of refs) {
    data[key] = db[key].filter(isPublic).map(({privateNotes, ...record}) => {
      for (const ref of refs) {
        if (record[ref]) record[ref] = record[ref].filter(id => ids[ref].has(id))
      }
      if (!ids.media.has(record.cover)) delete record.cover
      if (record.groups) record.groups = record.groups.map(group => ({
        ...group, images:group.images.filter(id => ids.media.has(id))
      })).filter(group => group.images.length)
      return record
    })
  }
  return data
}

export function linked(db, key, item, ref) {
  const selected = new Set(item[ref] || [])
  if (ref === 'media') {
    if (item.cover) selected.add(item.cover)
    for (const group of item.groups || []) group.images.forEach(id => selected.add(id))
  }
  return db[ref].filter(other =>
    (ref !== key || other.id !== item.id) &&
    (selected.has(other.id) || other[key]?.includes(item.id) ||
      (key === 'media' && (other.cover === item.id || other.groups?.some(group => group.images.includes(item.id)))))
  )
}
