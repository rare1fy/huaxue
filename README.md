# 雪湾飞行队

[进入雪湾](https://save.sanplay.asia/huaxue/) · [界面图集](https://save.sanplay.asia/huaxue/#design) · [企鹅三视图](design/penguin.png) · [企鹅 GLB](design/penguin.glb) · [主视觉与界面设计](design/ui.png)

乘雪橇穿过晴雪湾、薄荷林、落日岬和星灯港。沿着金币路线找跳台，绕开树和岩石。遇到障碍时也可以用火箭冲过去。首站终点位于 192 米处。

## 操作

| 操作 | 触屏或鼠标 | 键盘 |
| --- | --- | --- |
| 准备与出发 | 点出发，向下拖动调整拉力和角度，松手发射 | 空格进入准备，再按空格满蓄力出发 |
| 转向 | 左右拖动 | 方向键或 A、D |
| 跳跃与空翻 | 点跳跃，腾空时按住翻转 | 按下或长按空格 |
| 火箭 | 点右下角火箭 | R 或左 Shift |
| 暂停与返回 | 点左上角 | Esc |

只有成功发射才消耗雪票。装备页可以拖动旋转小伙伴，轻点让它挥手。[查看企鹅动作](https://save.sanplay.asia/huaxue/#design/penguin)。进度存于本机的 `snow_bay_v1`。广告、购买、特权和评分只在本地演示，不会产生支付。

## 开发与构建

使用 Node.js 20 和 npm。安装依赖后可以单独运行各项命令。

```sh
npm ci
npm run dev
npm run check
npm run build:server
npm run wx
```

- Web 使用 TypeScript、Three.js r162、CanvasTexture 与 Vite。直接打开 `dist/index.html` 可以离线游玩。首次点击或按键后启用音频。
- `design/index.html` 在 Web 构建后进入图集，也可在开发地址末尾加 `#design`。图集使用单独的示例进度，可以按编号或关键词搜索，点击放大，左右键翻页。
- 自有服务器使用 `dist-server/` 的首页和 `music/` 下的两首 MP3，挂载路径是 `/huaxue/`。只在需要播放时请求相应音乐，服务器应允许同源音频和分段请求。游戏与图集使用同一份页面。
- 微信开发者工具以小游戏形式导入 `dist-wx`。首次构建使用游客 AppID，后续保留本地配置。两首背景音乐分别按需加载，主包和音乐分包单独计量。
- `src/ride.ts` 以 120 Hz 更新滑行与碰撞。`src/game.ts` 管理发射、救援、结算和局外界面。`src/meta.ts` 与 `src/metaEconomy.ts` 负责活动、存档和奖励。
- 企鹅「雪球」和小熊猫「阿栗」均使用混元 3D 多视图网格，每个模型 3,800 个三角面。项目内 `src/assets` 保存量化骨骼、几何与贴图。音乐和音效取自朵拉音频库，各源文件在 `src/audio.ts` 中标注。
- 字体使用源泉圆体和 Fredoka，授权见 `src/assets/OFL.txt` 及 `src/assets/FREDOKA-OFL.txt`。
