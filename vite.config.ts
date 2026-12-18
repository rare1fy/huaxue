import {defineConfig} from 'vite'
import {viteSingleFile} from 'vite-plugin-singlefile'
import {readFileSync} from 'node:fs'

export default defineConfig(({mode})=>({
  base:'./',
  plugins:[mode==='server'&&{
    name:'stream-music',
    enforce:'pre' as const,
    load(id:string){
      // Only the hosted edition streams music. The standalone build is portable.
      const track=id.replaceAll('\\','/').match(/\/sounds\/(?:lodge|slope)\/(scoop|sprint)\.mp3$/)
      if(!track)return
      const fileName='music/'+track[1]+'.mp3'
      this.emitFile({type:'asset',fileName,source:readFileSync(id)})
      return 'export default '+JSON.stringify('/huaxue/'+fileName)
    },
  },{
    name:'snow-bay-early-paint',
    transformIndexHtml:{
      order:'post',
      handler(html) {
        // Paint the loading mark while the inline music and models are still arriving.
        const entry=/<script type="module"[^>]* src="[^"]+"><\/script>/g
        const scripts=html.match(entry)??[]
        const licenses=['src/assets/OFL.txt','src/assets/FREDOKA-OFL.txt','node_modules/three/LICENSE']
          .map(file=>readFileSync(file,'utf8')).join('\n')
        const fonts=html.match(/@font-face\s*\{[^}]+\}/g)??[]
        const early=html.replace(/@font-face\s*\{[^}]+\}/g,'')
        return early.replace(entry,'').replace('</body>',()=>'<style>'+fonts.join('')+'</style>'+scripts.join('\n')+'\n<script type="text/plain" id="licenses">\n'+licenses+'\n</script>\n</body>')
      }
    },
  },viteSingleFile()],
  build:{outDir:mode==='server'?'dist-server':'dist',target:'es2020', assetsInlineLimit: 8*1024*1024, reportCompressedSize:false},
}))
