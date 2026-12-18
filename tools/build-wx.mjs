import {build} from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {Script} from 'node:vm'

const root = fileURLToPath(new URL('../',import.meta.url))
const out = path.join(root,'dist-wx')
const limit = 4096*1024
const subpackages = ['lodge','slope'].map(name=>({name,root:'sounds/'+name+'/'}))
const result = await build({
  absWorkingDir:root,
  entryPoints:['src/main.ts'],
  outfile:'dist-wx/game.js',
  loader:{'.mp3':'file','.webp':'dataurl'},
  outbase:'src/assets',
  assetNames:'[dir]/[name]',
  format:'iife',
  target:'es2017',
  bundle:true,
  write:false,
  charset:'utf8',
  legalComments:'none',
  minify:true,
  define:{'import.meta.env.DEV':'false','import.meta.env.PROD':'true'},
})

// Both imported interface art and the packed animal models contain data URIs.
// Keep the native wx.createImage() receiver intact and ship their binary
// payloads as local image files, eliminating base64 parsing and expansion.
const files = new Map()
const textures = new Map()
function imagePath(url,kind,encoded) {
  if (textures.has(url)) return textures.get(url)
  const data = Buffer.from(encoded,'base64')
  if (!data.length || (kind==='webp' && data.toString('ascii',8,12)!=='WEBP')) {
    throw new Error('Invalid embedded image')
  }
  const file = 'assets/texture'+textures.size+'.'+kind
  files.set(file,data)
  textures.set(url,file)
  return file
}
for (const file of result.outputFiles) {
  const name = path.relative(out,file.path).split(path.sep).join('/')
  if(name==='game.js'){
    const code = file.text.replace(/data:image\/(webp|png|jpeg);base64,([A-Za-z0-9+/]+=*)/g,imagePath)
    if (code.includes('data:image/webp;base64,')) throw new Error('Embedded WebP not packaged')
    new Script(code,{filename:name}) // syntax only
    files.set(name,Buffer.from(code))
  } else {
    files.set(name,Buffer.from(file.contents))
  }
}
const font = fs.readFileSync(path.join(root,'src/assets/Round.woff2'))
if(font.toString('ascii',0,4)!=='wOF2') throw new Error('Invalid rounded font')
files.set('fonts/Round.woff2',font)
files.set('fonts/OFL.txt',fs.readFileSync(path.join(root,'src/assets/OFL.txt')))
files.set('licenses/three.txt',fs.readFileSync(path.join(root,'node_modules/three/LICENSE')))
files.set('game.json',Buffer.from(JSON.stringify({deviceOrientation:'portrait',showStatusBar:false,subpackages},null,2)))
for (const pkg of subpackages) {
  files.set(pkg.root+'game.js',Buffer.from('// Music only.\n'))
}
const missing = []
for(const name of ['game.js','sounds/powder.mp3','sounds/lodge/scoop.mp3','sounds/slope/sprint.mp3','assets/texture0.webp']) {
  if(!files.get(name)?.length) missing.push(name)
}
if (missing.length) throw new Error('Missing files: '+missing.join(', '))

// Preserve local AppID and private developer-tool preferences across rebuilds.
if(fs.existsSync(out) && fs.lstatSync(out).isSymbolicLink()) throw new Error('Unexpected linked output root')
fs.mkdirSync(out,{recursive:true})
// Count each package independently, including any files already on disk.
const sizes = new Map(['main',...subpackages.map(pkg=>pkg.name)].map(key=>[key,0]))
function count(name,bytes) {
  const key = subpackages.find(pkg=>name.startsWith(pkg.root))?.name ?? 'main'
  sizes.set(key,sizes.get(key)+bytes)
}
function countExisting(dir) {
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})) {
    const file = path.join(dir,entry.name)
    if (entry.isSymbolicLink()) throw new Error('Unexpected link in mini-game package: '+file)
    if (dir===out && /^project\.(private\.)?config\.json$/.test(entry.name)) continue
    const name = path.relative(out,file).split(path.sep).join('/')
    if (files.has(name)) continue
    if (entry.isDirectory()) countExisting(file)
    else count(name,fs.statSync(file).size)
  }
}
countExisting(out)
for (const [name,data] of files) count(name,data.length)
for (const [key,bytes] of sizes) {
  if (bytes>=limit) throw new Error(key+' package must be under 4096 KiB, got '+bytes+' bytes')
}
for (const [name,data] of files) {
  if (!data.length || path.isAbsolute(name) || name.split('/').includes('..')) {
    throw new Error('Unexpected package entry: '+name)
  }
  const file = path.join(out,name)
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(file,data)
  if (!fs.readFileSync(file).equals(data)) throw new Error('Write failed: '+file)
}
const project = path.join(out,'project.config.json')
if(!fs.existsSync(project)) fs.writeFileSync(project,JSON.stringify({
  description:'雪湾飞行队 · 微信小游戏',
  compileType:'game',
  appid:'touristappid',
  projectname:'雪湾飞行队',
  setting:{es6:false,enhance:false,minified:true},
},null,2),'utf8')
const sounds = Array.from(files.keys()).filter(name=>name.endsWith('.mp3')).length
console.log('[wx] dist-wx · '+textures.size+' textures · '+sounds+' audio clips')
for (const [key,bytes] of sizes) console.log('[wx] '+key+' · '+(bytes/1024).toFixed(1)+' / 4096 KiB')
