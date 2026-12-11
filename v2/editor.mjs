import {archiveTypes, collections, filePattern, publicData, refs, safeUrl, themeIdsFor, themes, types, validThemeIds} from './model.mjs'
import {clearSnapshot, readDraft, readLegacyDraft, readSnapshot, saveDraft, saveSnapshot} from './drafts.mjs'
import {assertCurrent, preparePublication, publishedDraft} from './publication.mjs'
import {publish} from './github.mjs'
import {deployment,previewChannel,requirePublicationTarget,versionText} from './deployment.mjs'
import {exportDraftBackup,readDraftBackup} from './draft-backup.mjs'

const root = new URL('../',import.meta.url)
const editor = document.querySelector('#editor')
const feedback = document.querySelector('#feedback')
const publishing = document.querySelector('#publishing')
const publishForm = document.querySelector('#publish-form')
const submit = publishForm.querySelector('button')
const previewPanel = document.querySelector('#publication-preview')
const prepare = document.querySelector('#prepare-preview')
const backups = document.querySelector('#draft-backups')
const exportDraft = document.querySelector('#export-draft')
const restoreDraft = document.querySelector('#restore-draft')
const previewEvents = new BroadcastChannel(previewChannel)
publishForm.elements.repo.value = deployment.repo
publishForm.elements.branch.value = deployment.branch
document.querySelector('#admin-version').textContent = versionText()
let snapshot
const rights = {pending:'待确认',confirmed:'已确认',restricted:'不适合公开'}
const statuses = {draft:'待整理',verified:'已核验',published:'已发布'}
const layouts = {single:'单张图片',double:'双图并列',grid:'多图照片组',text:'图片与文字组合'}
let key = 'content'
let active = ''
let state
let fieldId = 0

function element(tag,text='') {
  const node = document.createElement(tag)
  node.textContent = text
  return node
}
function button(title,action,primary=false) {
  const node = element('button',title)
  node.type = 'button'
  node.className = 'button'+(primary?' primary':'')
  node.onclick = action
  return node
}
function field(form,label,name,value='',type='text',options=null,config={}) {
  const wrap = element('div')
  const caption = element('label',label)
  wrap.className = 'field'+(config.wide?' wide':'')
  const input = element(options?'select':type==='textarea'?'textarea':'input')
  input.name = name
  input.id = 'editor-field-'+(++fieldId)
  caption.htmlFor = input.id
  input.required = Boolean(config.required)
  if (options) {
    input.multiple = Boolean(config.multiple)
    if (!input.multiple) input.append(Object.assign(element('option','请选择'),{value:''}))
    for (const [id,title] of options) {
      const option = element('option',title)
      option.value = id
      option.selected = input.multiple ? (value || []).includes(id) : value===id
      input.append(option)
    }
  } else {
    if (input.tagName==='INPUT') input.type = type
    if (type!=='file') input.value = value ?? ''
  }
  wrap.append(caption,input)
  form.append(wrap)
  return input
}
function choose(key) {
  return state.db[key].map(r=>[r.id,r.title+' · '+statuses[r.status]])
}
function tell(message) {feedback.textContent = message}

function resetPreview(message) {
  snapshot = undefined
  submit.disabled = true
  previewPanel.replaceChildren(...(message?[element('p',message)]:[]))
  previewEvents.postMessage('changed')
}

function markDirty(form) {
  if (form.hasAttribute('data-dirty')) return
  form.dataset.dirty = ''
  if (snapshot) {
    resetPreview('公开版预览已失效。请保存后重新生成。')
    clearSnapshot(state.revision).then(()=>previewEvents.postMessage('changed')).catch(error=>tell(error.message))
  }
}
function selectRecord(nextKey,id='') {
  if (editor.querySelector('form[data-dirty]') && !confirm('切换将丢弃表单中未保存的修改。')) return
  key = nextKey
  active = id
  tell('')
  render()
}
function usedBy(record,id) {
  return record.cover===id || record.media?.includes(id) ||
    record.groups?.some(group=>group.images.includes(id))
}

function confirmReplacement(id,currentTitle) {
  const affected = refs.flatMap(key=>state.db[key].filter(record=>usedBy(record,id))
    .map(record=>collections[key]+' · '+record.title))
  if (currentTitle) affected.push('当前文章 · '+currentTitle)
  const dialog = element('dialog')
  dialog.className = 'replacement-dialog'
  dialog.setAttribute('aria-labelledby','replacement-title')
  const title = element('h2','确认全局替换')
  title.id = 'replacement-title'
  const list = element('ul')
  list.append(...[...new Set(affected)].map(name=>element('li',name)))
  const actions = element('div')
  actions.className = 'editor-actions'
  const cancel = button('取消',()=>dialog.close())
  cancel.autofocus = true
  actions.append(cancel,button('确认全局替换',()=>dialog.close('replace'),true))
  dialog.append(title,element('p','以下资料会改用新图片。新图片须重新核验授权。'),list,actions)
  document.body.append(dialog)
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>{
      dialog.remove()
      resolve(dialog.returnValue==='replace')
    },{once:true})
    dialog.showModal()
  })
}

function thumbnail(record,files) {
  const path = record.display || record.url
  const src = files[path] ? URL.createObjectURL(files[path]) : safeUrl(path,root)
  if (!src) return null
  const img = Object.assign(element('img'),{src,alt:record.title})
  if (files[path]) {
    const release = () => URL.revokeObjectURL(src)
    img.onload = release
    img.onerror = release
  }
  return img
}

function groupsEditor(form,record,mediaDraft) {
  const block = element('fieldset')
  block.append(element('legend','封面与正文图片'))
  const rows = element('div')
  const groups = structuredClone(record.groups || [])
  const cover = element('input')
  cover.type = 'hidden'
  cover.name = 'cover'
  cover.value = record.cover || ''
  const replacements = new Map()
  const changed = () => markDirty(form)
  const pictures = () => mediaDraft.media.filter(item=>item.type==='图片')

  function upload(container,label,multiple,process) {
    const input = field(container,label,'','','file')
    input.accept = Object.keys(imageExt).join(',')
    input.multiple = multiple
    input.onchange = async () => {
      const files = Array.from(input.files)
      if (!files.length) return
      changed()
      editor.inert = true
      try {
        const prepared = await Promise.all(files.map(imageRecord))
        await process(prepared)
        draw()
      } catch(error) {tell(error.message)}
      finally {editor.inert=false;input.value=''}
    }
  }

  function insert(prepared) {
    for (const {item,files} of prepared) {
      mediaDraft.media.push(item)
      Object.assign(mediaDraft.files,files)
    }
  }

  function photoRow(id,actions) {
    const row = element('div')
    row.className = 'photo-row'
    const picture = pictures().find(item=>item.id===id)
    row.append(element('strong',picture?.title || id))
    if (picture) {
      const image = thumbnail(picture,mediaDraft.files)
      if (image) row.append(image)
      const caption = field(row,'图片说明（共享）','',picture.caption)
      caption.oninput = () => {picture.caption=caption.value;changed()}
      const replacement = element('details')
      replacement.append(element('summary','替换图片'))
      upload(replacement,'仅替换当前文章',false,([prepared])=>{
        insert([prepared])
        const nextId = prepared.item.id
        if (cover.value===id) cover.value = nextId
        for (const group of groups) group.images = group.images.map(imageId=>imageId===id?nextId:imageId)
        for (const [old,current] of replacements) {
          if (current===id) replacements.set(old,nextId)
        }
        replacements.set(id,nextId)
        tell('当前文章已换用新媒体，保存后生效。')
      })
      upload(replacement,'全局替换共享媒体',false,async ([prepared])=>{
        if (!await confirmReplacement(id,form.elements.title.value)) return
        Object.assign(picture,{
          url:prepared.item.url,display:prepared.item.display,rights:'pending',status:'draft'
        })
        Object.assign(mediaDraft.files,prepared.files)
        tell('共享媒体已安排替换，保存后生效。请重新核验授权。')
      })
      row.append(replacement)
    }
    const controls = element('div')
    controls.className = 'group-actions'
    controls.append(...actions)
    row.append(controls)
    return row
  }

  function draw() {
    rows.replaceChildren()
    const coverSet = element('fieldset')
    coverSet.append(element('legend','文章封面'))
    if (cover.value) coverSet.append(photoRow(cover.value,[button('移除封面',()=>{
      cover.value='';changed();draw()
    })]))
    const selectCover = field(coverSet,'选择封面图片','','','',pictures().map(item=>[item.id,item.title]))
    selectCover.onchange = () => {if(selectCover.value) {cover.value=selectCover.value;changed();draw()}}
    upload(coverSet,'上传封面图片',false,prepared=>{
      insert(prepared)
      cover.value=prepared[0].item.id
    })
    rows.append(coverSet)

    groups.forEach((group,i)=>{
      const set = element('fieldset')
      set.append(element('legend','图片组 '+(i+1)))
      const layout = field(set,'展示方式','',group.layout,'',Object.entries(layouts),{required:true})
      layout.onchange = () => {group.layout=layout.value;changed()}
      const text = field(set,'配文','',group.text,'textarea')
      text.oninput = () => {group.text=text.value;changed()}
      group.images.forEach((id,j)=>{
        const controls = []
        for (const [label,delta] of [['上移',-1],['下移',1]]) {
          const move = button(label,()=>{
            const target=j+delta
            ;[group.images[j],group.images[target]]=[group.images[target],group.images[j]]
            changed();draw()
          })
          move.disabled = j+delta<0 || j+delta>=group.images.length
          controls.push(move)
        }
        controls.push(button('设为封面',()=>{cover.value=id;changed();draw()}))
        controls.push(button('移除引用',()=>{group.images.splice(j,1);changed();draw()}))
        set.append(photoRow(id,controls))
      })
      const available = pictures().filter(m=>!group.images.includes(m.id)).map(m=>[m.id,m.title])
      const add = field(set,'添加已录入的图片','','','',available)
      add.onchange = () => {if(add.value) {group.images.push(add.value);changed();draw()}}
      upload(set,'批量上传到此图片组',true,prepared=>{
        insert(prepared)
        group.images.push(...prepared.map(({item})=>item.id))
      })
      set.append(button('删除图片组',()=>{groups.splice(i,1);changed();draw()}))
      rows.append(set)
    })
  }

  block.append(cover,rows,button('新增图片组',()=>{
    groups.push({layout:'grid',images:[],text:''});changed();draw()
  }))
  form.append(block)
  draw()
  return {groups,replacements}
}

async function resize(file) {
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(1,1440/Math.max(bitmap.width,bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1,Math.round(bitmap.width*scale))
    canvas.height = Math.max(1,Math.round(bitmap.height*scale))
    canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height)
    return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('图片处理失败')),'image/webp',.83))
  } finally {bitmap.close()}
}
const maxFile = 8 * 1024 * 1024
const imageExt = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif'}
async function prepareFile(file, kind) {
  const extension = imageExt[file.type] || (file.type==='application/pdf' && kind==='documents'?'pdf':'')
  if (!extension || file.size>maxFile) throw Error('请选择 8 MB 以内的 JPG、PNG、WebP、GIF 或 PDF。大型文件请使用 HTTPS 链接。')
  const base = 'v2/media/'+crypto.randomUUID()
  const url = base+'.'+extension
  const files = {[url]:file}
  const display = extension==='pdf'?'':base+'-display.webp'
  if (display) files[display] = await resize(file)
  return {url,display,files}
}

async function imageRecord(file) {
  if (!imageExt[file.type]) throw Error('请选择 JPG、PNG、WebP 或 GIF 图片。')
  const {url,display,files} = await prepareFile(file,'media')
  return {item:{
    id:crypto.randomUUID(),title:file.name,type:'图片',rights:'pending',status:'draft',url,display
  },files}
}

const primaryFields = {
  story:['summary','body','people'],
  practice:['summary','body','projects','location'],
  event:['date','year','summary','body','events','source'],
  opinion:['topic','summary','body'],
  archive:['summary','documents','media','source']
}

function themeEditor(form,record) {
  const fieldset = element('fieldset')
  fieldset.append(element('legend','主题展区归属'))
  const explicit = Object.assign(element('input'),{type:'checkbox',checked:Object.hasOwn(record,'themeIds')})
  const mode = element('label')
  mode.append(explicit,document.createTextNode(' 手动选择展区'))
  const choices = element('div')
  const selected = themeIdsFor(record)
  const inputs = themes.map(({id,title})=>{
    const input = Object.assign(element('input'),{type:'checkbox',value:id,checked:selected.includes(id)})
    const label = element('label')
    label.append(input,document.createTextNode(' '+title))
    const row = element('div')
    row.append(label)
    choices.append(row)
    return input
  })
  const sync = () => {choices.hidden = !explicit.checked}
  explicit.addEventListener('change',sync)
  sync()
  fieldset.append(mode,element('p','关闭时按主栏目归属。开启后可多选，全部留空表示不进入任何主题展区。'),choices)
  form.append(fieldset)
  return () => explicit.checked ? inputs.filter(input=>input.checked).map(input=>input.value) : undefined
}

function renderForm() {
  const current = state.db[key].find(i=>i.id===active)
  const record = current || {rights:'pending',status:'draft'}
  const pane = element('section')
  pane.className = 'editor-pane'
  pane.append(element('h2',(current?'编辑':'新增')+collections[key]))
  const form = element('form')
  const fields = element('div')
  fields.className = 'editor-fields'
  field(fields,key==='people'?'姓名':'标题','title',record.title,'text',null,{required:true,wide:true})
  let typeInput
  if(key==='content') {
    typeInput = field(fields,'内容类型','type',record.type,'',Object.entries(types),{required:true})
    field(fields,'主栏目','category',record.category,'',state.db.categories.map(c=>[c.id,c.title]),{required:true})
  }
  if(key==='media'||key==='documents') {
    const kinds = key==='media'?archiveTypes.slice(0,3):archiveTypes.slice(3)
    field(fields,'资料类型','type',record.type,'',kinds.map(t=>[t,t]),{required:true})
    field(fields,'资料地址（HTTPS 或已上传文件）','url',record.url)
    if(record.display || (key==='media' && record.type==='图片' && record.url)) {
      const path = record.display || record.url
      const src = state.files[path] ? URL.createObjectURL(state.files[path]) : safeUrl(path,root)
      if (src) {
        const thumb = Object.assign(element('img'),{src,alt:record.title})
        if (state.files[path]) thumb.onload = () => URL.revokeObjectURL(src)
        fields.append(thumb)
      }
    }
  }
  field(fields,'日期','date',record.date,'date')
  const year = field(fields,'历史年份','year',record.year,'number',null,{required:key==='events'})
  year.step = '1'
  if (key==='events') {year.min='2016';year.max='2026'}
  else {year.min='1900';year.max='2100'}
  field(fields,'主题','topic',record.topic)
  field(fields,'地点','location',record.location)
  if(key==='media') {
    field(fields,'图片说明','caption',record.caption)
    field(fields,'摄影者或制作方','credit',record.credit)
  }
  field(fields,'摘要','summary',record.summary,'textarea',null,{wide:true})
  field(fields,'正文','body',record.body,'textarea',null,{wide:true})
  field(fields,'公开来源','source',record.source,'text',null,{wide:true})
  field(fields,'授权状态','rights',record.rights,'',Object.entries(rights),{required:true})
  field(fields,'发布状态','status',record.status,'',Object.entries(statuses),{required:true})
  field(fields,'内部核验备注','privateNotes',record.privateNotes,'textarea',null,{wide:true})
  for (const ref of refs) {
    const options = choose(ref).filter(([id])=>ref!==key || id!==active)
    const select = field(fields,'关联'+collections[ref],ref,record[ref] || [],'',options,{multiple:true})
    const search = element('input')
    search.type = 'search'
    search.placeholder = '搜索'+collections[ref]
    search.setAttribute('aria-label',search.placeholder)
    select.before(search)
    search.oninput = event => {
      event.stopPropagation()
      const query = search.value.trim().toLocaleLowerCase()
      for (const option of select.options) option.hidden = !option.selected && !option.label.toLocaleLowerCase().includes(query)
    }
  }
  form.append(fields)
  if (typeInput) {
    const more = element('details')
    more.className = 'field-section'
    const secondary = element('div')
    secondary.className = 'editor-fields'
    more.append(element('summary','其他字段与关联'),secondary)
    form.append(more)
    const controls = Array.from(fields.children)
    function arrangeFields() {
      const main = ['title','type','category',...(primaryFields[typeInput.value] || ['summary','body'])]
      for (const control of controls) {
        const name = control.querySelector('[name]').name
        ;(main.includes(name)?fields:secondary).append(control)
      }
    }
    typeInput.addEventListener('change',arrangeFields)
    arrangeFields()
  }
  const readThemes = key==='content'?themeEditor(form,record):null
  const mediaDraft = {media:structuredClone(state.db.media),files:{...state.files}}
  const photoEditor = key==='content'?groupsEditor(form,record,mediaDraft):null
  const groups = photoEditor?.groups
  let file
  if(key==='media'||key==='documents') {
    file = field(form,'上传文件','upload','','file')
    file.accept = key==='media'?'image/jpeg,image/png,image/webp,image/gif':'application/pdf,image/jpeg,image/png,image/webp,image/gif'
  }
  const actions = element('div')
  actions.className = 'editor-actions'
  const save = button('保存到本机',null,true)
  save.type = 'submit'
  actions.append(save)
  if(current) {
    const preview = element('a','预览已保存资料 ↗')
    preview.href = new URL('materials/detail.html?'+new URLSearchParams({kind:key,id:active,preview:'local'}),root)
    preview.target = '_blank'
    preview.rel = 'noopener'
    preview.className = 'button'
    actions.append(preview)
  }
  form.append(actions)
  form.oninput = () => markDirty(form)
  form.onchange = () => markDirty(form)
  form.onsubmit = async event => {
    event.preventDefault()
    save.disabled = true
    editor.inert = true
    try {
      const values = new FormData(form)
      const next = {id:record.id || crypto.randomUUID()}
      if (record.firstPublishedAt) next.firstPublishedAt = record.firstPublishedAt
      for (const name of values.keys()) {
        if (!name || name==='upload') continue
        const value = values.get(name).trim()
        if (refs.includes(name)) next[name] = values.getAll(name)
        else if (value) next[name] = name==='year'?Number(value):value
      }
      const membership = readThemes?.()
      if (membership!==undefined) {
        if (!validThemeIds(membership)) throw Error('主题展区归属包含无效或重复的 ID。')
        next.themeIds = membership
      }
      if (next.url && !safeUrl(next.url,root)) throw Error('资料地址须为 HTTPS，或由上传功能生成。')
      if (groups) {
        next.groups = groups.filter(g=>g.images.length)
        for (const group of next.groups) {
          if ((group.layout==='single'||group.layout==='text') && group.images.length!==1) throw Error('单张图片和图文组各需要一张图。')
          if (group.layout==='double' && group.images.length!==2) throw Error('双图并列需要两张图。')
        }
      }
      if (photoEditor && next.media) {
        next.media = [...new Set(next.media.map(id=>photoEditor.replacements.get(id) || id))]
      }
      const files = mediaDraft.files
      if (file?.files[0]) {
        if (key==='media' && next.type!=='图片') throw Error('视频和音频请使用外部 HTTPS 链接。')
        const uploaded = await prepareFile(file.files[0],key)
        next.url = uploaded.url
        if (uploaded.display) next.display = uploaded.display
        Object.assign(files,uploaded.files)
      } else if (record.url===next.url && record.display) next.display = record.display
      if (key==='media' && record.id && (record.type==='图片' || next.type==='图片') &&
          (record.url!==next.url || record.type!==next.type)) {
        const shared = refs.some(ref=>state.db[ref].some(item=>usedBy(item,record.id)))
        if (shared && !await confirmReplacement(record.id)) return
        next.rights = 'pending'
        next.status = 'draft'
      }
      if (next.status!=='draft' && (next.rights!=='confirmed'||!next.source)) throw Error('标记为已核验或已发布前，请确认授权并填写公开来源。')
      if (file && next.status==='published' && !next.url) throw Error('发布资料前请提供文件或链接。')
      if (next.url && filePattern.test(next.url) && !files[next.url] && !state.baseline[key].some(i=>i.url===next.url)) throw Error('找不到该上传文件，请重新选择文件。')
      const list = state.db[key].filter(i=>i.id!==next.id)
      const updated = {...state,db:{...state.db,media:mediaDraft.media,[key]:[...list,next]},files}
      state=await saveDraft(updated)
      resetPreview('资料已更新。请重新生成公开版预览。')
      active=next.id
      render()
      tell('已保存到本机。')
    } catch(error) {tell(error.message)}
    finally {save.disabled=false;editor.inert=false}
  }
  pane.append(form)
  return pane
}

function render() {
  const tabs = element('nav')
  tabs.className = 'editor-tabs'
  tabs.setAttribute('aria-label','档案管理模块')
  for (const [id,title] of Object.entries(collections)) {
    const tab = button(title,()=>selectRecord(id))
    tab.setAttribute('aria-pressed',String(key===id))
    tabs.append(tab)
  }
  const grid = element('div')
  grid.className = 'editor-grid'
  const list = element('aside')
  list.className = 'editor-list'
  list.append(button('新增'+collections[key],()=>selectRecord(key)))
  for (const record of state.db[key]) {
    const item = button(record.title+' · '+statuses[record.status],()=>selectRecord(key,record.id))
    item.className = 'record-button'
    if(record.id===active) item.setAttribute('aria-current','true')
    list.append(item)
  }
  if (key==='media') {
    const bulk = field(list,'批量上传图片','','','file')
    bulk.multiple = true
    bulk.accept = Object.keys(imageExt).join(',')
    bulk.onchange = async () => {
      if (!bulk.files.length) return
      if (editor.querySelector('form[data-dirty]')) {
        bulk.value = ''
        return tell('请先保存当前表单。')
      }
      editor.inert = true
      tell('正在处理图片……')
      try {
        const files = {...state.files}
        const media = [...state.db.media]
        for (const file of bulk.files) {
          const prepared = await imageRecord(file)
          Object.assign(files,prepared.files)
          media.push(prepared.item)
        }
        const updated = {...state,db:{...state.db,media},files}
        state = await saveDraft(updated)
        resetPreview('图片已更新。请重新生成公开版预览。')
        render()
        tell('本批图片已保存在本机。请逐张补充说明并核验授权。')
      } catch (error) {tell(error.message)}
      finally {editor.inert=false;bulk.value=''}
    }
  }
  grid.append(list,renderForm())
  editor.replaceChildren(tabs,grid)
}

async function loadPublishedFile(path) {
  const response = await fetch(new URL(path,root),{cache:'no-cache'})
  if (!response.ok) throw Error('无法读取文件')
  return response.blob()
}

async function downloadBackup(draft = state) {
  const blob = await exportDraftBackup(draft,loadPublishedFile)
  const anchor = element('a')
  anchor.href = URL.createObjectURL(blob)
  anchor.download = 'HOPE草稿-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(()=>URL.revokeObjectURL(anchor.href),30000)
}

async function withBackupLock(action) {
  if (editor.inert) return tell('请等当前编辑操作完成。')
  if (editor.querySelector('form[data-dirty]')) return tell('请先保存当前表单。')
  editor.inert = publishing.inert = backups.inert = true
  try {
    const current = await readDraft()
    if ((current?.revision ?? null)!==(state.revision ?? null)) {
      throw Error('另一页面已保存较新的资料，请重新载入后再备份或恢复。')
    }
    await action()
  } catch(error) {tell(error.message)}
  finally {editor.inert = publishing.inert = backups.inert = false}
}

exportDraft.onclick = () => withBackupLock(async ()=>{
  await downloadBackup()
  tell('已发起本机草稿备份下载。')
})

document.querySelector('#export-legacy-draft').onclick = () => withBackupLock(async ()=>{
  const legacy = await readLegacyDraft()
  if (!legacy) return tell('此浏览器没有旧版未隔离草稿。')
  await downloadBackup(legacy)
  tell('已发起旧版草稿备份下载。原草稿已保留。')
})

restoreDraft.onchange = async () => {
  const file = restoreDraft.files[0]
  restoreDraft.value = ''
  if (!file) return
  await withBackupLock(async ()=>{
    const restored = await readDraftBackup(file)
    if (JSON.stringify(state.db)!==JSON.stringify(state.baseline) || Object.keys(state.files).length) {
      await downloadBackup()
      if (!confirm('已发起现有草稿的备份下载。请确认备份已保存，再恢复所选备份并覆盖本机草稿。继续恢复？')) {
        return tell('已取消覆盖，现有草稿已保留。')
      }
    }
    state = await saveDraft({...restored,revision:state.revision})
    key = 'content'
    active = ''
    resetPreview('已恢复草稿。发布前请重新生成公开版预览。')
    render()
    tell('已完整恢复本机草稿。')
  })
}

try {
  state = await readDraft()
  if (!state) {
    const response = await fetch(new URL('data/exhibition.json',root),{cache:'no-cache'})
    if (!response.ok) throw Error('无法读取公开档案')
    const db = publicData(await response.json())
    state = {db,baseline:db,files:{}}
    state = await saveDraft(state)
  }
  render()
  publishing.hidden = false
  backups.hidden = false
} catch(error) {editor.textContent='初始化失败：'+error.message}

prepare.onclick = async () => {
  if (editor.inert) return tell('请等当前编辑操作完成。')
  if (editor.querySelector('form[data-dirty]')) return tell('请先保存当前表单。')
  editor.inert = true
  prepare.disabled = true
  backups.inert = true
  resetPreview()
  try {
    await clearSnapshot(state.revision)
    previewEvents.postMessage('changed')
    const {issues,snapshot:prepared} = await preparePublication(state,loadPublishedFile)
    if (issues.length) {
      const list = element('ul')
      list.append(...issues.map(issue=>element('li',issue)))
      previewPanel.append(element('p','公开版预览未通过核验，请处理下列问题。发布已暂停。'),list)
      return
    }

    await saveSnapshot(prepared)
    snapshot = prepared
    const data = JSON.parse(snapshot.json)
    const records = element('details')
    records.append(element('summary','查看将公开的记录和关联'))
    const list = element('ul')
    for (const key of refs) {
      for (const record of data[key]) {
        const row = element('li')
        const a = element('a',collections[key]+' · '+record.title+' ↗')
        a.href = new URL('materials/detail.html?'+new URLSearchParams({
          id:record.id,kind:key,preview:'public',snapshot:snapshot.id
        }),root)
        a.target = '_blank'
        a.rel = 'noopener'
        row.append(a)
        list.append(row)
      }
    }
    records.append(list)
    const files = element('details')
    files.append(element('summary','查看提交文件清单'))
    const fileList = element('ul')
    fileList.append(...Object.keys(snapshot.files).map(path=>element('li',path)))
    files.append(fileList)
    previewPanel.append(element('p','公开版预览已生成。下方内容和文件将用于本次提交。'),records,files)
    submit.disabled = false
    tell('')
  } catch (error) {tell(error.message)}
  finally {editor.inert=false;backups.inert=false;prepare.disabled=false}
}

publishForm.onsubmit = async event => {
  event.preventDefault()
  if (editor.inert) return tell('请等当前编辑操作完成。')
  const fields = new FormData(publishForm)
  publishForm.elements.token.value = ''
  const approved = snapshot
  const checkCurrent = async () => {
    if (!approved || approved!==snapshot || editor.querySelector('form[data-dirty]')) {
      throw Error('请保存当前表单并重新生成公开版预览。')
    }
    assertCurrent(approved,await readDraft())
    if ((await readSnapshot())?.id!==approved.id) throw Error('公开版预览已更新，请重新生成。')
  }
  try {
    requirePublicationTarget(fields.get('repo'),fields.get('branch'))
    await checkCurrent()
  }
  catch(error) {resetPreview();return tell(error.message)}
  if (!confirm('将当前公开快照提交到 '+deployment.repo+' / '+deployment.branch+'。继续发布？')) return
  submit.disabled = true
  prepare.disabled = true
  editor.inert = true
  backups.inert = true
  tell('正在提交公开档案……')
  let result
  try {
    result = await publish({
      repo:fields.get('repo').trim(),branch:fields.get('branch').trim(),token:fields.get('token'),
      snapshot:approved,checkCurrent
    })
    state = await saveDraft(publishedDraft(state,approved))
    resetPreview()
    render()
    tell('GitHub 已接收提交 '+result.commit.slice(0,8)+'。GitHub Pages 将按仓库配置更新。')
  } catch (error) {
    if (result) {
      resetPreview()
      tell('GitHub 已接收提交 '+result.commit.slice(0,8)+'，但本机基线未更新。请保留草稿并核对：'+error.message)
    } else tell(error.message)
  } finally {
    submit.disabled = !snapshot
    prepare.disabled = false
    editor.inert = false
    backups.inert = false
  }
}
