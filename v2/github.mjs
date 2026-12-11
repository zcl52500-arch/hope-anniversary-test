import {publicData} from './model.mjs'
import {mediaPaths} from './publication.mjs'
import {requirePublicationTarget} from './deployment.mjs'

const encode = blob => new Promise((resolve,reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result.split(',')[1])
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(blob)
})

export async function publish({repo,branch,token,snapshot,checkCurrent}) {
  requirePublicationTarget(repo,branch)
  if (!token) throw Error('请填写测试仓库的访问令牌。')
  await checkCurrent()
  const api = 'https://api.github.com/repos/'+repo
  async function request(path,method='GET',body) {
    const result = await fetch(api+path,{
      method,headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',
        ...(body===undefined?{}:{'Content-Type':'application/json'})},
      body:body===undefined?undefined:JSON.stringify(body)
    })
    if (!result.ok) {
      const details = await result.json().catch(()=>({}))
      throw Error('GitHub '+result.status+'：'+(details.message || '请求失败'))
    }
    return result.json()
  }
  const ref = '/git/refs/heads/'+branch.split('/').map(encodeURIComponent).join('/')
  const head = (await request(ref)).object.sha
  const commit = await request('/git/commits/'+head)
  const remote = await request('/contents/data/exhibition.json?ref='+encodeURIComponent(head))
  const previous = JSON.parse(await (await fetch('data:application/json;base64,'+remote.content.replace(/\s/g,''))).text())
  if (JSON.stringify(publicData(previous)) !== JSON.stringify(snapshot.baseline)) {
    throw Error('远程档案已更新。请保留本机草稿，合并远程变更后再发布。')
  }
  const approved = JSON.parse(snapshot.json)
  const activePaths = mediaPaths(approved)
  const expected = [...activePaths,'data/exhibition.json']
  if (Object.keys(snapshot.files).length!==expected.length ||
      expected.some(path=>!(snapshot.files[path] instanceof Blob) || !snapshot.files[path].size) ||
      await snapshot.files['data/exhibition.json'].text()!==snapshot.json) {
    throw Error('公开快照的文件清单不完整，请重新生成预览。')
  }
  const tree = [...mediaPaths(previous)].filter(path=>!activePaths.has(path)).map(path=>({path,mode:'100644',type:'blob',sha:null}))
  await checkCurrent()
  for (const [path,blob] of Object.entries(snapshot.files)) {
    const uploaded = await request('/git/blobs','POST',{content:await encode(blob),encoding:'base64'})
    if (!uploaded.sha) throw Error('GitHub 未返回文件写入结果：'+path)
    tree.push({path,mode:'100644',type:'blob',sha:uploaded.sha})
  }
  const updated = await request('/git/trees','POST',{base_tree:commit.tree.sha,tree})
  if (!updated.sha) throw Error('GitHub 未返回完整的文件树。')
  const next = await request('/git/commits','POST',{message:'更新 HOPE学堂十周年数字档案',tree:updated.sha,parents:[head]})
  if (!next.sha) throw Error('GitHub 未返回提交结果。')
  await checkCurrent()
  if ((await request(ref)).object.sha!==head) throw Error('目标分支已更新，请重新生成公开版预览。')
  await request(ref,'PATCH',{sha:next.sha,force:false})
  return {data:approved,commit:next.sha}
}
