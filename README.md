# Refined Now Playing Next

基于 [BetterNCM](https://github.com/MicroCBer/BetterNCM) 的网易云音乐播放界面美化插件。

## 项目说明

BetterNCM 插件商店当前收录的是 [SUlTlUS/refined-now-playing-netease-next](https://github.com/SUlTlUS/refined-now-playing-netease-next) 的 3.0.2 版本。由于原作者已长期未更新维护，且在个人日常使用中存在部分体验缺陷与 Bug，因此 Fork 此项目并在 Antigravity 的协助下进行修复与细节优化。本项目严格遵循开源协议并保留原作者的版权与署名。

> **特别提示**：本项目仅为**个人自用修复与优化版本，后续不会提供长期、持续的维护与更新**。若遇到新版本网易云音乐或 BetterNCM 带来的不兼容问题，建议自行 Fork 进行适配。

> **测试环境**：网易云音乐 3.1.25（64 位，Build: 204883，Patch: b6e0e5e）。其他版本的兼容性未经验证。

## 如何替换

1. 打开网易云音乐设置 -> **BetterNCM** -> 点击**打开插件文件夹** -> 进入 `plugins` 目录。
2. 前往 [Releases](https://github.com/wenhsiangtech) 下载最新的 `.plugin` 文件，放入 `plugins` 目录替换旧文件。
3. 在 BetterNCM 设置中点击**重载插件**即可生效。

## 更新日志

### v3.1.3（Wenhsiang）

- 音质标签支持点击唤出音质切换菜单，可直接在播放页切换音质（无缝续播）
- 音质菜单档位列表与原生弹窗一致：通过 `/api/song/music/detail/get` 读取歌曲实际支持的全部档位（标准至极品/母带/沉浸音效），VIP / SVIP 档位仅标注不过滤
- 修复音质菜单二次打开后只剩「标准 / 较高 / 极高」三档的问题（播放进度事件回调覆盖歌曲 ID 所致，现改为多候选 ID 逐个尝试）
- 音质标签文案改用网易云音乐原生音质名称
- 右键菜单与音质菜单改为 Apple Music 风格（磨砂玻璃质感）
- 修复浅色 / 自动主题下右键菜单误判为深色模式的问题
- 右键 / 音质菜单全面向 macOS 风格打磨：对勾列对齐、禁用项灰显、淡入缩放动画、细滚动条
- 音质标签增加可交互提示：手型光标、悬浮提亮、按压回弹，文本加粗
- 设置面板 macOS 化：标签页药丸选中态、分段按钮、关于页排版，设置入口移至播放页右下角
- 歌词区「译 / 音 / 逐字」按钮改为磨砂药丸，开启态使用主题强调色

### 历史版本（Angelic）

- 修复鼠标悬浮在歌曲与歌手信息上时的文字抖动问题
- 修复音量滑块与真实播放音量不同步的问题
- 优化进度条与音量条悬浮动画，过渡更流畅自然
- 支持右键歌手名字与专辑名字快速复制
- 支持音频可视化和流体音频律动
- 优化右键歌手与专辑时误触发页面跳转的问题
- 修复部分歌曲名称底部文字被裁剪的问题
- 修复歌曲封面加载时的裁剪问题
- 优化设置界面的动画和排版，并清理失效配置项
- ~~还有的我忘记了其实 OVO~~

## 预览

![preview1](preview/1.png)
![preview2](preview/2.png)
![preview3](preview/3.png)

## 鸣谢

- [angelic2231/refined-now-playing-netease-next-fork](https://github.com/angelic2231/refined-now-playing-netease-next-fork)（本项目的直接上游）
- [SUlTlUS/refined-now-playing-netease-next](https://github.com/SUlTlUS/refined-now-playing-netease-next)
- [solstice23/refined-now-playing-netease](https://github.com/solstice23/refined-now-playing-netease)
