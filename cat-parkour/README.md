# 猫跑酷 · Phaser 无尽跑酷

Phaser 4.2.1（MIT，免费开源）2D 网页小游戏：一只橘猫自动向前疾驰，跳、滑铲、爬墙，跳过木箱和深坑，吃小鱼干。跑动按抖音视频（情少《人生天地间 忽如远行客》，两只猫在屋顶跑）里的 5 条真实观察做：疾驰步态腾空伸展、脊柱像弹簧、落地极软即跑、速度全程缓动、尾巴是独立平衡器。

试玩：https://ssjeje998-afk.github.io/starforge-playtest/cat-parkour/

## 玩法

- 猫自动向前跑，世界向左滚动（300px/s，恒定速度）
- 空格 / 上键 / 点屏幕：跳（可二段跳）；起跳前下压蓄力约 45ms
- 下键：滑铲过低矮横杆
- 靠近高墙：自动攀爬过去（双跳够高也能直接跳过）
- 障碍：木箱、深坑、横杆、高墙、悬空平台（上面有小鱼干）
- 小鱼干 +50 分；分数 = 距离米数 + 小鱼干×50
- 撞箱 / 撞杆 / 掉坑结算；点“再来一把”或按 R 重开
- 手机：点屏幕跳，下滑滑铲
- 标题屏选猫：橘猫 / 白猫 / 灰猫（视频里那两只 + 默认灰猫），选择会记住
- 音效：跳、二段跳、吃鱼、滑铲、攀爬、撞箱、掉坑、结算小调 + 轻快背景音乐循环；右下角按钮或按 M 静音，默认开着

## 项目结构

```
cat-parkour/
├── index.html          # 页面入口（加载 vendor/phaser.min.js + src/main.js）
├── src/
│   └── main.js         # 全部游戏代码（一个 Scene 管 menu → playing → over）
├── vendor/
│   └── phaser.min.js   # Phaser 4.2.1，随项目走，部署不用装 npm
├── DESIGN.md           # 设计文档（六章：体验公式 / 循环规则 / 结算与难度 / 美术 / 输入与呈现 / 验收）
├── README.md           # 本文件
├── verify.py           # 本地验收（无头 Chromium 实际试玩 + 截图）
└── screenshots/        # 验收截图（本地用，不上传）
```

## 本地运行

```bash
cd cat-parkour
python3 -m http.server 8932
# 打开 http://127.0.0.1:8932/
```

## 本地验收

```bash
~/workspace/.venv-pw/bin/python verify.py
# 标题屏 → 点开始 → 跑动 → 跳/二段跳 → 吃鱼 → 滑铲 → 攀爬
# → 撞箱结算 → 按 R 重开 → 掉坑结算；要求 0 控制台报错
# 截图写进 screenshots/（cat-title.png / cat-play.png / cat-over.png）
```

验收覆盖：标题屏、皮肤切换、静音开关、开始、跑动距离上涨、跳起落地、二段跳、吃鱼加分、滑铲、自动攀爬、撞箱结算、按 R 重开清零、掉坑结算、背景音乐循环。`window.__game` 挂调试快照（state / score / distance / fishCount / cat / obstacles / pits / fishes / start / jump / slide / setSpawn / 各 spawn* / teleport / skin / setSkin / muted / toggleMute / sfxLog / bgmPlaying），只给验收脚本用。

## 素材规则

画面全部程序化绘制（`this.make.graphics` + `generateTexture`），无外部素材、无联网。猫（三只皮肤）、木箱、横杆、砖墙、平台、深坑、小鱼干、云/山/灌木全部现画；音效和背景音乐全部 WebAudio 程序化合成，无外部音频文件。参考视频只作动作观察，不搬用任何视频帧或素材。

## 验收记录

- 2026-12-07（第二轮）：加了程序化音效（跳/二段跳/吃鱼/滑铲/攀爬/撞箱/掉坑/结算小调 + 背景音乐循环 + 静音开关）和三只猫皮肤（橘猫/白猫/灰猫，标题屏可选、localStorage 记住）。`verify.py` 全过，0 控制台报错，VERDICT: PASS；新功能全部验到（切皮肤、静音开关、跳和吃鱼等音效调用、BGM 循环）。详见 DESIGN.md「Verification」。
- 2026-12-07（第一轮）：`verify.py` 全过，0 控制台报错，VERDICT: PASS。修掉 5 个问题：调试函数返回 Phaser 对象导致裸表达式 evaluate 偶发不生效（改返回纯数据）；掉坑判定 bug（坑滑走后猫“落”回地面，改为 `inPitFall` 锁死 + 掉下地面 60px 判死）；重开断言竞态（改为单次快照 + 小容差）；天空 8 段渐变有条纹（改 `fillGradientStyle`）；攀爬时容器没应用 rotation/scale。详见 DESIGN.md「Verification」。
