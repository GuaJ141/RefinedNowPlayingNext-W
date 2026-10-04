# Refined Now Playing Next

基于 [BetterNCM](https://github.com/MicroCBer/BetterNCM) 的网易云音乐播放页美化插件：重新设计的正在播放界面与歌词页，整体视觉向 Apple Music / macOS 看齐。

## 特性

- **重新设计的播放页**：专辑封面（圆形唱片 / 方形封面可选，切换带平滑过渡）、歌曲信息、歌词、进度与播放控制的完整重排
- **播放页内切换音质**：点击进度条旁的音质标签即可唤出音质菜单，档位列表与网易云原生弹窗一致（标准 / 较高 / 极高 / 无损 / 高解析度无损 / 杜比全景声 / 高清臻音 / 超清母带 / 沉浸环绕声等，按歌曲实际支持显示），VIP / SVIP 档位明确标注，切换无缝续播
- **macOS 风格组件**：磨砂玻璃右键菜单、设置面板、歌词工具按钮（译 / 音 / 逐字），强调色随封面主题自动取色
- **圆形唱片旋转**：播放时转动、暂停定格当前角度，与原生行为一致
- **流畅的拖动体验**：进度条 / 音量条填充走 GPU 合成器渲染，拖动零重绘；进度条悬浮预览歌词逐字效果
- **背景与频谱**：流体背景、音频可视化、封面取色主题（Material You）等

## 测试环境

- 网易云音乐 **3.1.25**（64 位，Build: 204883，Patch: b6e0e5e）
- BetterNCM ≥ 1.0.0

其他版本的兼容性未经验证。

## 安装

1. 打开网易云音乐设置 → **BetterNCM** → **打开插件文件夹**；
2. 将 `RefinedNowPlayingNext.plugin` 放入 `plugins` 目录；
3. 在 BetterNCM 设置中点击**重载插件**即可生效。

## 更新日志

### v3.1.3

- 音质标签支持点击唤出音质切换菜单，可直接在播放页切换音质（无缝续播）
- 音质菜单档位列表与原生弹窗一致：通过 `/api/song/music/detail/get` 读取歌曲实际支持的全部档位，VIP / SVIP 档位仅标注不过滤
- 修复音质菜单二次打开后只剩「标准 / 较高 / 极高」三档的问题（播放进度事件回调覆盖歌曲 ID 所致，现改为多候选 ID 逐个尝试）
- 音质标签文案改用网易云音乐原生音质名称
- 修复圆形唱片封面无法右键唤出菜单的问题
- 补齐圆形唱片旋转动画（原生 v3 页已无此动画），播放转动、暂停定格
- 方圆封面切换平滑化：旋转角最短路径回正、背景层淡入淡出、收藏按钮位置过渡
- 右键 / 音质菜单全面向 macOS 风格打磨：对勾列对齐、禁用项灰显、淡入缩放动画
- 音质标签增加可交互提示：手型光标、悬浮提亮、按压回弹，文本加粗
- 设置面板 macOS 化：标签页药丸选中态、分段按钮、关于页排版；设置入口移至播放页右下角
- 歌词区「译 / 音 / 逐字」按钮改为磨砂药丸，激活态使用深浅层级对比
- 滑块填充改 GPU 合成器渲染，拖动零重绘；修复拖动中旧状态覆盖新值的回跳
- 音量调节的 Redux 全局同步延迟到松手时执行，拖动不再触发网易云全局 UI 刷新
- 进度预览片：出现 / 消失过渡动画，歌词行二分查找与前缀和计数
- 修复浅色 / 自动主题下右键菜单误判为深色模式的问题

### 历史版本

<details>
<summary>展开 3.1.2 及更早（Angelic 维护时期）</summary>

- 修复鼠标悬浮在歌曲与歌手信息上时的文字抖动问题
- 修复音量滑块与真实播放音量不同步的问题
- 优化进度条与音量条悬浮动画，过渡更流畅自然
- 支持右键歌手名字与专辑名字快速复制
- 支持音频可视化和流体音频律动
- 优化右键歌手与专辑时误触发页面跳转的问题
- 修复部分歌曲名称底部文字被裁剪的问题
- 修复歌曲封面加载时的裁剪问题
- 优化设置界面的动画和排版，并清理失效配置项

</details>

## 预览

![preview1](preview/1.png)
![preview2](preview/2.png)
![preview3](preview/3.png)

## 说明

本项目为个人自用的修复与优化版本，**不提供长期、持续的维护与更新**。若遇到新版本网易云音乐或 BetterNCM 带来的不兼容问题，建议自行 Fork 适配。

本项目为 Fork 衍生作品，遵循上游开源协议并保留原作者署名。

## 鸣谢

- [angelic2231/refined-now-playing-netease-next-fork](https://github.com/angelic2231/refined-now-playing-netease-next-fork)（本项目的直接上游）
- [SUlTlUS/refined-now-playing-netease-next](https://github.com/SUlTlUS/refined-now-playing-netease-next)
- [solstice23/refined-now-playing-netease](https://github.com/solstice23/refined-now-playing-netease)
- [MicroCBer/BetterNCM](https://github.com/MicroCBer/BetterNCM)
