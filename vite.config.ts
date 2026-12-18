import {defineConfig} from 'vite'
import {viteSingleFile} from 'vite-plugin-singlefile'
import {readFileSync} from 'node:fs'

export default defineConfig({
  base:'./',
  plugins:[{
    name:'snow-bay-early-paint',
    transformIndexHtml:{
      order:'post',
      handler(html) {
        // Paint the loading mark while the inline music and models are still arriving.
        const entry=/<script type="module"[^>]* src="[^"]+"><\/script>/g
        const scripts=html.match(entry)??[]
        const licenses=['src/assets/OFL.txt','src/assets/FREDOKA-OFL.txt','node_modules/three/LICENSE']
          .map(file=>readFileSync(file,'utf8')).join('\n')
        return html.replace(entry,'').replace('</body>',()=>scripts.join('\n')+'\n<script type="text/plain" id="licenses">\n'+licenses+'\n</script>\n</body>')
      }
    },
  },viteSingleFile()],
  build:{target:'es2020', assetsInlineLimit: 8*1024*1024, reportCompressedSize:false},
})
