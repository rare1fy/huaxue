type PointerType = 'down' | 'move' | 'up' | 'cancel'
type Pointer = (type: PointerType, x: number, y: number, id: number) => void
interface MiniTouch {
  identifier: number
  clientX?: number
  clientY?: number
  x?: number
  y?: number
}
type TouchHandler = (e: { changedTouches?: MiniTouch[] }) => void
interface WindowInfo {
  windowWidth: number
  windowHeight: number
  pixelRatio: number
  statusBarHeight?: number
  safeArea?: { top:number, bottom:number }
}
interface MiniGame {
  createCanvas(): HTMLCanvasElement
  createImage(): HTMLImageElement
  getWindowInfo?(): WindowInfo
  getSystemInfoSync(): WindowInfo
  getMenuButtonBoundingClientRect?(): {bottom:number}
  loadFont?(path: string): string | null
  getStorageSync(key:string): unknown
  setStorageSync(key:string, data:string): void
  onTouchStart(fn:TouchHandler): void
  onTouchMove(fn:TouchHandler): void
  onTouchEnd(fn:TouchHandler): void
  onTouchCancel?(fn:TouchHandler): void
  onWindowResize?(fn:()=>void): void
  onShow(fn:()=>void): void
  onHide(fn:()=>void): void
  vibrateShort?(options:{type:'light'}): void
}
declare const wx: MiniGame
declare const GameGlobal: {
  canvas?: HTMLCanvasElement
  self?: unknown
  performance?: {now():number}
  requestAnimationFrame?(fn:FrameRequestCallback): number
}

const api = typeof wx !== 'undefined' && typeof wx.createCanvas === 'function' ? wx : undefined
const host = typeof GameGlobal !== 'undefined' ? GameGlobal : undefined
const storageKey = 'snow_bay_v1'

// WeChat reserves its first canvas for display. Create it before the HUD,
// animal texture decoder or Three.js can ask for a drawing surface.
function screenCanvas() {
  if (!api) return document.querySelector<HTMLCanvasElement>('#game')!
  const c = host?.canvas ?? api.createCanvas()
  if (host) {
    host.canvas = c
    host.self ??= host
    host.performance ??= { now: Date.now }
  }
  // WebGLRenderer registers context listeners even on a non-DOM host.
  c.addEventListener ??= () => {}
  c.removeEventListener ??= () => {}
  if (!c.style) Object.defineProperty(c, 'style', {value: {}})
  return c
}
const canvas = screenCanvas()

export function makeCanvas(w:number,h:number): HTMLCanvasElement {
  const c = api ? api.createCanvas() : document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

export function createImage(): HTMLImageElement {
  return api ? api.createImage() : new Image()
}

function family() {
  if (!api) return 'Latin,Round,sans-serif'
  try {
    return api.loadFont?.('fonts/Round.woff2') || 'sans-serif'
  } catch { return 'sans-serif' }
}

function metrics() {
  if (api) {
    const info = api.getWindowInfo?.() ?? api.getSystemInfoSync()
    const w = info.windowWidth, h = info.windowHeight
    const dpr = Math.max(1, Math.min(info.pixelRatio || 1,2))
    let top = info.safeArea?.top ?? info.statusBarHeight ?? 0
    try {
      const capsule = api.getMenuButtonBoundingClientRect?.()
      if (capsule && capsule.bottom > 0 && capsule.bottom < h*.3) top = Math.max(top, capsule.bottom)
    } catch { /* Some simulators do not expose the menu rectangle. */ }
    const bottom = Math.max(0,h-(info.safeArea?.bottom ?? h))
    return {w,h,dpr,top,bottom}
  }

  const vw = Math.round(window.visualViewport?.width || window.innerWidth)
  const vh = Math.round(window.visualViewport?.height || window.innerHeight)
  const full = vw <= vh * .66
  const h = Math.max(1, full ? vh : Math.min(1040,vh))
  const w = Math.max(1, full ? vw : Math.round(h*9/16))
  const dpr = Math.min(2,Math.max(1,window.devicePixelRatio || 1))
  // WebGLRenderer.setSize(w,h,false) owns the backing buffer.
  canvas.style.width = w+'px'
  canvas.style.height = h+'px'
  let top = 0, bottom = 0
  if (full) {
    const probe = document.createElement('div')
    probe.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)'
    document.body.appendChild(probe)
    const style = getComputedStyle(probe)
    top = parseFloat(style.paddingTop) || 0
    bottom = parseFloat(style.paddingBottom) || 0
    probe.remove()
  }
  return {w,h,dpr,top,bottom}
}

const contacts = new Map<number, {x:number,y:number}>()
let pointer: Pointer | undefined
function dispatch(type:PointerType, x:number, y:number, id:number) {
  if (type!=='down' && !contacts.has(id)) return
  if (type==='up' || type==='cancel') contacts.delete(id)
  else contacts.set(id,{x,y})
  pointer?.(type,x,y,id)
}
function cancelContacts() {
  for (const [id,{x,y}] of contacts) dispatch('cancel',x,y,id)
}

function bindInput() {
  if (api) {
    const touches = (type:PointerType):TouchHandler => e => {
      if (!e.changedTouches?.length && type==='cancel') return cancelContacts()
      for (const p of e.changedTouches ?? []) {
        const id = p.identifier ?? 0, prev = contacts.get(id)
        dispatch(type,p.clientX ?? p.x ?? prev?.x ?? 0,p.clientY ?? p.y ?? prev?.y ?? 0,id)
      }
    }
    api.onTouchStart(touches('down'))
    api.onTouchMove(touches('move'))
    api.onTouchEnd(touches('up'))
    api.onTouchCancel?.(touches('cancel'))
    return
  }
  const handle = (type:PointerType) => (e:PointerEvent) => {
    if (type==='down') {
      if (e.button!==0) return
      try { canvas.setPointerCapture(e.pointerId) } catch { /* Window events still work. */ }
    }
    if (type!=='down' && !contacts.has(e.pointerId)) return
    if (e.cancelable) e.preventDefault()
    const rect = canvas.getBoundingClientRect()
    dispatch(type,(e.clientX-rect.left)*platform.w/rect.width,(e.clientY-rect.top)*platform.h/rect.height,e.pointerId)
  }
  canvas.addEventListener('pointerdown',handle('down'))
  window.addEventListener('pointermove',handle('move'))
  window.addEventListener('pointerup',handle('up'))
  window.addEventListener('pointercancel',handle('cancel'))
  canvas.addEventListener('lostpointercapture',handle('cancel'))
  canvas.addEventListener('contextmenu',e=>e.preventDefault())
  window.addEventListener('blur',cancelContacts)
}

export const platform = {
  canvas, wx: !!api, font: family(), ...metrics(),
  read():string|undefined {
    try {
      const value = api ? api.getStorageSync(storageKey) : localStorage.getItem(storageKey)
      return typeof value==='string' && value.length ? value : undefined
    } catch { return undefined }
  },
  save(value:string):boolean {
    try {
      if (api) api.setStorageSync(storageKey,value)
      else localStorage.setItem(storageKey,value)
      return true
    } catch { return false }
  },
  resize(fn:()=>void):void {
    const sync = () => {
      const m = metrics()
      if(m.w===platform.w && m.h===platform.h && m.dpr===platform.dpr &&
         m.top===platform.top && m.bottom===platform.bottom) return
      cancelContacts()
      Object.assign(platform,m)
      fn()
    }
    if (api) {
      api.onWindowResize?.(sync)
      api.onShow(sync)
    } else {
      window.addEventListener('resize',sync)
      window.visualViewport?.addEventListener('resize',sync)
    }
  },
  frame(fn:FrameRequestCallback):void {
    if (typeof requestAnimationFrame==='function') requestAnimationFrame(fn)
    else if (host?.requestAnimationFrame) host.requestAnimationFrame(fn)
    else setTimeout(()=>fn(Date.now()),16)
  },
  active(fn:(active:boolean)=>void):void {
    let foreground = true
    const set = (active:boolean) => {
      if (active===foreground) return
      foreground = active
      if (!active) cancelContacts()
      fn(active)
    }
    if (api) {
      api.onShow(()=>set(true))
      api.onHide(()=>set(false))
    } else {
      document.addEventListener('visibilitychange',()=>set(!document.hidden))
      window.addEventListener('pagehide',()=>set(false))
      window.addEventListener('pageshow',()=>set(!document.hidden))
    }
  },
  pointer(fn:Pointer):void {
    if (!pointer) bindInput()
    pointer = fn
  },
  vibrate():void {
    try {
      if (api) api.vibrateShort?.({type:'light'})
      else navigator.vibrate?.(14)
    } catch { /* Optional haptics. */ }
  },
}
