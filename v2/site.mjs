import {previewChannel,versionText} from './deployment.mjs'
import { archiveTypes, collections, linked, publicData, refs, safeUrl, themeIdsFor, themes, types } from './model.mjs'

const root = new URL('../', import.meta.url)
const main = document.querySelector('main')
const [page, category] = document.body.dataset.page.split(':')
const params = new URLSearchParams(location.search)
const url = path => new URL(path, root).href
const home = url('./')
const localPreview = page === 'detail' && params.get('preview') === 'local'
const publicPreview = page === 'detail' && params.get('preview') === 'public'
const previewFiles = {}
const asset = path => previewFiles[path] || safeUrl(path,root)
const themeCopy = {
  why:{desc:'从不同的职校生出发，理解他们的处境，以及我们为何选择一起工作。',topics:['理念与问题意识']},
  action:{desc:'在学校与社区里，一起尝试、表达与创造。',topics:['教育实践','戏剧与表达','学生发展','教师支持','社区与公共行动']},
  'people-future':{desc:'听学生、老师和伙伴讲述自己的经历，也把问题带向未来。',topics:[]}
}

function el(tag, cls='', value) {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (value !== undefined) node.textContent = value
  return node
}
function link(label, href, cls='') {
  const a = el('a', cls, label)
  a.href = href
  return a
}
const browsingRoute = /^(?:(?:history|exhibitions|archive|why|explorations|stories|teachers|partners|after-ten-years|questions)\/)?(?:index\.html)?$/
function browseContext(target = location.href) {
  if (!target) return null
  try {
    const address = new URL(target,root)
    const path = address.pathname.slice(root.pathname.length)
    if (address.origin===root.origin && address.pathname.startsWith(root.pathname) && browsingRoute.test(path)) {
      return path+address.search+address.hash || './'
    }
  } catch {}
  return null
}

function pathFor(key,record,from = browseContext()) {
  const query = new URLSearchParams({id:record.id})
  if (key!=='content') query.set('kind',key)
  if (localPreview) query.set('preview','local')
  else if (publicPreview) {
    query.set('preview','public')
    query.set('snapshot',params.get('snapshot'))
  } else if (from) query.set('from',from)
  return 'materials/detail.html?'+query
}

function updateFilters(values) {
  const address = new URL(location.href)
  for (const [key,value] of Object.entries(values)) {
    if (value) address.searchParams.set(key,value)
    else address.searchParams.delete(key)
  }
  history.replaceState(history.state,'',address)
}
const image = (src, alt, cls='') => Object.assign(el('img', cls), {src, alt, loading:'lazy'})
const categoryUrl = id => url(id+'/')
const empty = text => el('p','empty',text)
const columnLinks = el('div','mobile-column-links')

function shell() {
  const brand = link('',home,'brand')
  brand.append(image(url('images/HOPE学堂logo.png'),'HOPE学堂','logo'),el('span','','十周年数字展'))
  const nav = el('nav','main-nav')
  nav.id = 'exhibition-navigation'
  nav.setAttribute('aria-label','展览导航')
  const toggle = el('button','menu-toggle','菜单')
  toggle.type = 'button'
  toggle.setAttribute('aria-controls',nav.id)
  toggle.setAttribute('aria-expanded','false')
  const closeMenu = () => toggle.setAttribute('aria-expanded','false')
  toggle.onclick = () => toggle.setAttribute('aria-expanded',String(toggle.getAttribute('aria-expanded')==='false'))
  const header = document.querySelector('#header')
  header.addEventListener('keydown',event=>{
    if (event.key==='Escape' && toggle.getAttribute('aria-expanded')==='true') {
      closeMenu()
      toggle.focus()
    }
  })
  matchMedia('(max-width: 780px)').addEventListener('change',closeMenu)
  const primary = el('div','primary-nav-links')
  for (const [id,label,path] of [['home','十周年展','./'],['timeline','十年历程','history/'],['themes','主题展区','exhibitions/'],['archive','十年档案','archive/']]) {
    const a = link(label,url(path))
    if (page === id) a.setAttribute('aria-current','page')
    primary.append(a)
  }
  columnLinks.setAttribute('role','group')
  columnLinks.setAttribute('aria-label','内容栏目')
  nav.append(primary,columnLinks)
  header.append(brand,toggle,nav)
  const foot = document.querySelector('#footer')
  const signature = link('',home,'footer-brand')
  signature.append(image(url('images/HOPE学堂logo.png'),'HOPE学堂','logo'),el('span','','2016—2026'))
  foot.append(signature,link('返回展览首页',home),link('档案管理',url('admin/')),el('small','site-version',versionText()))
}
function columnNavigation() {
  const links = el('div','column-nav-links')
  for (const column of data.categories) {
    const a = link(column.id==='after-ten-years'?'前瞻思考':column.title,categoryUrl(column.id))
    if (page==='category' && category===column.id) a.setAttribute('aria-current','page')
    links.append(a)
  }
  columnLinks.replaceChildren(el('p','column-nav-label','内容栏目'),links)
}
function section(title, kicker, cls='') {
  const s = el('section','section '+cls)
  if (kicker) s.append(el('p','eyebrow',kicker))
  s.append(el('h2','',title))
  return s
}
function intro(title, desc, kicker) {
  document.title = title+'｜HOPE学堂十周年数字展'
  const header = el('header','page-intro')
  header.append(el('p','eyebrow',kicker),el('h1','',title))
  if (desc) header.append(el('p','lead',desc))
  main.append(header)
}
function meta(key,r) {
  if (key === 'content') return types[r.type]
  return r.type || collections[key]
}

function cards(entries, message='资料整理后将在这里展出。') {
  if (!entries.length) return empty(message)
  const grid = el('div','record-grid')
  for (const [key,r] of entries) {
    const context = page==='detail' ? browseContext(params.get('from')) : browseContext()
    const a = link('',url(pathFor(key,r,context)),'record-card')
    const cover = data.media.find(media => media.type === '图片' && media.id === (key === 'media' ? r.id : r.cover))
    const src = cover && asset(cover.display || cover.url)
    if (src) a.append(image(src,cover.title,'card-image'))
    a.append(el('span','eyebrow',[r.year,meta(key,r)].filter(Boolean).join(' · ')),
      el('h3','',r.title))
    if (r.summary) a.append(el('p','',r.summary))
    a.append(el('span','card-arrow','↗'))
    grid.append(a)
  }
  return grid
}
const entries = (key, records) => records.map(record => [key,record])
const newest = (items) => [...items].sort((a,b) => String(b.date || b.year || '').localeCompare(String(a.date || a.year || '')))

const byFirstPublication = (items) => [...items].sort((a,b)=>
  (b.firstPublishedAt || '').localeCompare(a.firstPublishedAt || ''))

function photoById(id) {
  return data.media.find(item=>item.id===id && item.type==='图片' && asset(item.display || item.url))
}

function recordPhoto(key,record) {
  const ids = [key==='media'?record.id:record.cover,...(record.groups || []).flatMap(group=>group.images),...(record.media || [])]
  return ids.map(photoById).find(Boolean)
}

function recordRows(records,from) {
  const list = el('ol','record-rows')
  for (const r of records) {
    const photo = recordPhoto('content',r)
    const item = el('li',photo?'record-row':'record-row text-only')
    const a = link('',url(pathFor('content',r,from)),'record-entry')
    const copy = el('div','record-copy')
    copy.append(el('p','eyebrow',meta('content',r)),el('h3','',r.title))
    if (r.summary) copy.append(el('p','record-summary',r.summary))
    const dates = el('p','record-dates')
    if (r.year) dates.append(el('span','','历史年份 '+r.year))
    const published = el('span','',r.firstPublishedAt?'首次公开 '+r.firstPublishedAt:'首次公开日期未核实')
    dates.append(published)
    copy.append(dates)
    a.append(copy)
    if (photo) {
      item.dataset.type = r.type
      a.classList.add('has-photo')
      a.append(image(asset(photo.display || photo.url),photo.title,'record-image'))
    }
    a.append(el('span','record-arrow','↗'))
    item.append(a)
    list.append(item)
  }
  return list
}

function themeCards(full=false) {
  const grid = el('div',full?'theme-chapters':'theme-grid')
  const featured = new Set()
  themes.forEach((theme,i) => {
    const article = el('article',full?'theme-chapter theme-'+i:'theme-card theme-'+i)
    article.id = 'theme-'+i
    const {desc,topics} = themeCopy[theme.id]
    const seen = new Set()
    const representatives = byFirstPublication(data.content.filter(record=>themeIdsFor(record).includes(theme.id)))
      .filter(record=>{
        if (seen.has(record.id)) return false
        seen.add(record.id)
        return true
      })
    const heading = el('div','theme-heading')
    const letter = el('span','theme-letter','ABC'[i])
    letter.setAttribute('aria-hidden','true')
    heading.append(letter,el(full?'h2':'h3','',theme.title),el('p','',desc))
    article.append(heading)
    if (full) {
      const list = el('div','theme-links')
      for (const id of theme.categories) {
        const cat = data.categories.find(c => c.id === id)
        if (cat) list.append(link(cat.title+' ↗',categoryUrl(id)))
      }
      for (const topic of topics) {
        list.append(link(topic+' ↗',categoryUrl(theme.categories[0])+'?'+new URLSearchParams({topic})))
      }
      heading.append(list)
      if (representatives.length) article.append(recordRows(representatives.slice(0,3),'exhibitions/#'+article.id))
    } else {
      const record = representatives.find(item=>!featured.has(item.id))
      if (record) {
        featured.add(record.id)
        const teaser = link('',url(pathFor('content',record,'./#'+article.id)),'theme-teaser')
        teaser.append(el('span','eyebrow',meta('content',record)),el('strong','',record.title))
        heading.append(teaser)
      }
      heading.append(link('进入展区 ↗',url('exhibitions/#'+article.id),'text-link'))
    }
    grid.append(article)
  })
  return grid
}

const years = Array.from({length:11},(_,i)=>2016+i)
const timelineEvents = () => [...data.events].sort((a,b) => a.year - b.year || (a.date || '').localeCompare(b.date || ''))

function timelineList(visibleYears, compact=false) {
  const list = el('ol','timeline')
  const events = timelineEvents()
  for (const year of visibleYears) {
    const li = el('li','timeline-year')
    li.id = 'year-'+year
    const time = Object.assign(el('time','',year),{dateTime:String(year)})
    li.append(time)
    const records = events.filter(event=>Number(event.year)===year)
    const body = el('div','year-body')
    if (!records.length) body.append(el('p','year-empty','暂无已核验资料。'))
    const from = compact ? 'history/#'+li.id : browseContext(new URL('#'+li.id,location.href))
    for (const item of records) {
      const event = el('article','year-event')
      const a = link('',url(pathFor('events',item,from)))
      a.append(el('h3','',item.title+' ↗'))
      if (item.summary) a.append(el('p','',item.summary))
      event.append(a)
      if (!compact) {
        const photos = linked(data,'events',item,'media')
        const photo = recordPhoto('events',item) || photos.find(record=>photoById(record.id))
        if (photo) {
          const photoLink = link('',url(pathFor('media',photo,from)),'timeline-photo')
          photoLink.append(image(asset(photo.display || photo.url),photo.title))
          event.append(photoLink)
        }
        const related = el('ul','timeline-related')
        for (const key of ['content','documents','media','people','projects']) {
          for (const record of linked(data,'events',item,key)) {
            if (key==='media' && record.id===photo?.id) continue
            const entry = el('li')
            entry.append(
              el('span','related-kind',meta(key,record) || collections[key]),
              link(record.title,url(pathFor(key,record,from)))
            )
            related.append(entry)
          }
        }
        if (related.children.length) event.append(related)
      }
      body.append(event)
    }
    li.append(body)
    list.append(li)
  }
  return list
}

function homepage() {
  const hero = el('section','hero')
  const copy = el('div','hero-copy')
  const title = el('h1')
  title.append(document.createTextNode('我们一起'),el('br'),el('span','','走过。'))
  copy.append(el('p','eyebrow','2016—2026 / HOPE学堂十周年'), title,
    el('p','lead','十年间，我们和职校生、老师与伙伴一起追问：教育怎样回应具体的人？'),
    link('沿着时间走进展览 ↗',url('history/'),'button primary'))
  const visual = el('div','hero-visual')
  const photos = [...new Set((document.body.dataset.heroMedia || '').split(/\s+/).filter(Boolean))]
    .slice(0,3).map(photoById).filter(Boolean)
  const mark = el('div','anniversary-mark')
  mark.append(el('strong','','10'),el('span','','周年'))
  mark.setAttribute('aria-label','十周年')
  mark.setAttribute('role','img')
  visual.append(mark)
  if (photos.length) {
    const group = el('div','hero-photos')
    group.dataset.count = photos.length
    for (const photo of photos) {
      const figure = el('figure')
      const img = image(asset(photo.display || photo.url),photo.title)
      img.loading = 'eager'
      figure.append(img)
      if (photo.caption || photo.credit) figure.append(el('figcaption','',[photo.caption,photo.credit].filter(Boolean).join(' · ')))
      group.append(figure)
    }
    visual.append(group)
  }
  hero.append(copy,visual)
  const theme = section('主题展区','','theme-section')
  theme.append(themeCards())
  main.append(hero,theme)
  const featuredYears = years.filter(year=>timelineEvents().some(event=>Number(event.year)===year)).slice(0,3)
  if (featuredYears.length) {
    const timeline = section('十年历程','2016—2026','timeline-section')
    timeline.append(timelineList(featuredYears,true),link('浏览完整历程 ↗',url('history/'),'text-link'))
    main.append(timeline)
  }
  const recent = byFirstPublication(data.content).slice(0,6)
  if (recent.length) {
    const records = section('最近的记录','','recent-records')
    records.id = 'recent'
    records.append(recordRows(recent,'./#recent'))
    main.append(records)
  }
  const archive = section('十年档案','','archive-panel')
  archive.append(el('p','','沿着年份、资料类型、主题或人物，查找这十年留下的记录。'),link('浏览档案 ↗',url('archive/'),'text-link'))
  main.append(archive)
}

function select(label, options, initial='') {
  const wrap = el('label','field',label)
  const input = el('select')
  input.setAttribute('aria-label',label)
  input.append(Object.assign(el('option','','全部'),{value:''}))
  for (const [value,title] of options) input.append(Object.assign(el('option','',title),{value}))
  input.value = initial
  if (!input.value) input.value = ''
  wrap.append(input)
  return [wrap,input]
}

function eventsPage() {
  intro('十年历程','从有据可查的事件出发，重访当时的相遇与实践。','2016—2026')
  const [field,selectYear] = select('年份',years.map(year=>[year,year]),params.get('year') || '')
  const result = el('div','timeline-results')
  const render = () => result.replaceChildren(timelineList(years.filter(year=>!selectYear.value || Number(selectYear.value)===year)))
  selectYear.onchange = () => {
    if (location.hash) history.replaceState(history.state,'',location.pathname+location.search)
    updateFilters({year:selectYear.value})
    render()
  }
  main.append(field,result)
  render()
}

function archivePage() {
  intro('十年档案','沿着不同线索，阅读、观看或收听这十年的资料。','HOPE学堂')
  const records = [...entries('media',data.media),...entries('documents',data.documents),...entries('content',data.content.filter(c=>c.category==='archive'))]
  const values = (key,sort) => [...new Set(records.map(([,rec])=>rec[key]).filter(Boolean))].sort(sort).map(x=>[x,x])
  const filters = [
    select('年份',values('year',(a,b)=>b-a),params.get('year') || ''),
    select('资料类型',[...archiveTypes,'档案资料'].map(x=>[x,x]),params.get('type') || ''),
    select('主题',values('topic'),params.get('topic') || ''),
    select('人物',data.people.map(p=>[p.id,p.title]),params.get('person') || '')
  ]
  const form = el('div','filters')
  form.append(...filters.map(([field])=>field))
  const status = el('p','eyebrow')
  status.setAttribute('role','status')
  const results = el('div')
  const render = () => {
    const [year,type,topic,person] = filters.map(([,input])=>input.value)
    const filtered = records.filter(([key,r])=>(!year || String(r.year)===year) &&
      (!type || meta(key,r)===type) && (!topic || r.topic===topic) &&
      (!person || linked(data,key,r,'people').some(p=>p.id===person)))
    status.textContent = filtered.length+' 份资料'
    results.replaceChildren(cards(filtered,'没有符合条件的资料。'))
  }
  form.onchange = () => {
    const [year,type,topic,person] = filters.map(([,input])=>input.value)
    updateFilters({year,type,topic,person})
    render()
  }
  main.append(form,status,results)
  render()
}

function categoryPage() {
  const cat = data.categories.find(c=>c.id===category)
  if (!cat) return intro('栏目不存在','','HOPE学堂')
  intro(cat.title,cat.desc,'内容栏目')
  const items = newest(data.content.filter(c=>c.category===category))
  const categoryTheme = themes.find(theme=>theme.categories.includes(category))
  const themeTopics = themeCopy[categoryTheme?.id]?.topics || []
  const topics = [...new Set([...cat.topics,...themeTopics,...items.map(i=>i.topic).filter(Boolean)])]
  const [field,input] = select('主题',topics.map(t=>[t,t]),params.get('topic') || '')
  const result = el('div')
  if (topics.length) main.append(field)
  main.append(result)
  const render = () => result.replaceChildren(cards(entries('content',items.filter(i=>!input.value || i.topic===input.value))))
  input.onchange = () => {updateFilters({topic:input.value});render()}
  render()
}

function prose(text) {
  const holder = el('div','prose')
  for (const block of (text || '').split(/\n\s*\n/)) {
    const lines = block.split('\n')
    while (/^#{2,3} /.test(lines[0] || '')) {
      const heading = lines.shift()
      holder.append(el(heading.startsWith('###')?'h3':'h2','',heading.replace(/^#+ /,'')))
    }
    if (lines.join('').trim()) holder.append(el('p','',lines.join('\n')))
  }
  return holder
}

function gallery(group) {
  const wrap = el('div','gallery '+group.layout)
  for (const id of group.images) {
    const media = data.media.find(m=>m.id===id && m.type==='图片')
    const src = media && asset(media.display || media.url)
    if (!src) continue
    const figure = el('figure')
    const button = el('button','image-button')
    button.type = 'button'
    button.setAttribute('aria-label','放大：'+media.title)
    button.append(image(src,media.title))
    button.onclick = () => {
      const dialog = el('dialog','lightbox')
      const close = el('button','button','关闭 ×')
      close.onclick = () => dialog.close()
      dialog.append(close,image(asset(media.url)||src,media.title))
      dialog.addEventListener('close',()=>{dialog.remove();button.focus()})
      document.body.append(dialog)
      dialog.showModal()
    }
    figure.append(button,el('figcaption','gallery-caption',[media.title,media.caption,media.date,media.location,media.credit].filter(Boolean).join(' · ')))
    wrap.append(figure)
  }
  if (group.text) wrap.append(prose(group.text))
  return wrap
}

function detail() {
  const key = params.get('kind') || 'content'
  const record = refs.includes(key) && data[key].find(r=>r.id===params.get('id'))
  if (!record) return intro('找不到这份资料','它可能尚未公开，或地址已变更。','HOPE学堂')
  const cat = data.categories.find(c=>c.id===record.category)
  const back = cat ? cat.id+'/' : key==='events'?'history/':key==='media'||key==='documents'?'archive/':'exhibitions/'
  const context = browseContext(params.get('from'))
  main.append(link('← '+(context ? '返回上一级浏览' : cat?.title || '返回浏览'),url(context || back),'text-link back'))
  intro(record.title,record.summary,[meta(key,record),record.year,record.topic].filter(Boolean).join(' · '))
  const article = el('article','detail detail-'+(record.type || key))
  const date = [record.date,record.location].filter(Boolean).join(' · ')
  if (date) article.append(el('p','detail-meta',date))
  if (record.firstPublishedAt) {
    const proposed = proposedDates.some(([kind,id])=>kind===key && id===record.id)
    const label = proposed ? '拟首次公开' : '首次公开'
    article.append(el('p','detail-meta',label+' · '+record.firstPublishedAt))
  }
  if (record.cover || (key==='media' && record.type==='图片')) article.append(gallery({images:[record.cover||record.id],layout:'single'}))
  if (record.body) article.append(prose(record.body))
  for (const group of record.groups || []) article.append(gallery(group))
  const sourceUrl = asset(record.url)
  if (sourceUrl && !(key==='media' && record.type==='图片')) article.append(link('打开原始资料 ↗',sourceUrl,'button'))
  if (record.source) article.append(el('p','detail-meta','来源 · '+record.source))
  main.append(article)
  for (const ref of refs) {
    const related = linked(data,key,record,ref)
    if (!related.length) continue
    const s = section('关联'+collections[ref],'')
    s.append(cards(entries(ref,related)))
    main.append(s)
  }
}

shell()
let data
let proposedDates = []
try {
  if (localPreview) {
    const {readDraft} = await import('./drafts.mjs')
    const state = await readDraft()
    if (!state) throw Error('本机暂无草稿')
    data = state.db
    for (const [path,file] of Object.entries(state.files)) previewFiles[path]=URL.createObjectURL(file)
    main.replaceChildren(el('p','empty','本机预览 · 包含你在此浏览器中保存的资料'))
  } else if (publicPreview) {
    const {readSnapshot,readDraft} = await import('./drafts.mjs')
    const {assertCurrent} = await import('./publication.mjs')
    const current = async () => {
      const snapshot = await readSnapshot()
      if (snapshot?.id!==params.get('snapshot')) throw Error('预览已失效')
      assertCurrent(snapshot,await readDraft())
      return snapshot
    }
    const snapshot = await current()
    data = JSON.parse(snapshot.json)
    proposedDates = snapshot.newDates
    for (const [path,file] of Object.entries(snapshot.files)) {
      if (path!=='data/exhibition.json') previewFiles[path]=URL.createObjectURL(file)
    }
    const invalidate = () => {
      for (const src of Object.values(previewFiles)) URL.revokeObjectURL(src)
      document.querySelector('.lightbox')?.remove()
      main.replaceChildren(empty('公开版预览已失效，请返回档案管理重新生成。'))
    }
    const recheck = () => current().catch(invalidate)
    const events = new BroadcastChannel(previewChannel)
    events.onmessage = recheck
    document.addEventListener('visibilitychange',recheck)
    window.addEventListener('pageshow',recheck)
    main.replaceChildren(el('p','empty','公开版预览 · 此版本用于 GitHub 提交'))
  } else {
    const response = await fetch(url('data/exhibition.json'),{cache:'no-cache'})
    if (!response.ok) throw Error('数据不可用')
    data = publicData(await response.json())
    main.replaceChildren()
  }
  columnNavigation()
  if (page==='home') homepage()
  if (page==='timeline') eventsPage()
  if (page==='themes') {
    intro('主题展区','从问题、实践与同行的人，读这十年。','HOPE学堂十周年')
    main.append(themeCards(true))
  }
  if (page==='category') categoryPage()
  if (page==='archive') archivePage()
  if (page==='detail') detail()
  document.getElementById(location.hash.slice(1))?.scrollIntoView()
} catch(e) {
  console.error(e)
  main.replaceChildren(empty(publicPreview?'公开版预览已失效，请返回档案管理重新生成。':'暂时无法载入展览，请刷新重试。'))
}
